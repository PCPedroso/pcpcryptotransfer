import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import defaultFirebaseConfig from '../../firebase-applet-config.json';
import { NETWORK_LIST, type NetworkKey, type TokenSymbol } from '../../shared/networks.ts';
import { normalizeTransferStatus } from '../../shared/types.ts';
import { resolveClientFirebaseConfig, type ClientFirebaseEnv } from './firebaseConfig.ts';
import type { WalletProviderKind } from './wallet.ts';

const firebaseConfig = resolveClientFirebaseConfig(
  (import.meta.env ?? {}) as ClientFirebaseEnv,
  defaultFirebaseConfig
);
const app = initializeApp(firebaseConfig);
export const db =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
if (typeof window !== 'undefined') {
  void testConnection();
}

export async function signInWithGooglePopup(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  if (!result.user.emailVerified) {
    await signOut(auth);
    throw new Error('Sua conta Google precisa estar com o e-mail verificado para acessar o PCP Crypto Transfer.');
  }
  return result.user;
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_EVM_RE = /^0x[a-fA-F0-9]{40}$/;
const VALID_NETWORKS = new Set<string>(NETWORK_LIST.map((n) => n.key));
const VALID_READ_NETWORKS = new Set<string>([...VALID_NETWORKS, 'bsc']);
const VALID_PROVIDER_KINDS = new Set<WalletProviderKind>([
  'google-embedded',
  'metamask',
  'rabby',
  'coinbase',
  'other',
  'sandbox-a',
  'sandbox-b',
]);

function normalizeUid(uid: string): string | null {
  const trimmed = uid.trim().slice(0, 128);
  return VALID_ID_RE.test(trimmed) ? trimmed : null;
}

export async function syncGoogleUserProfile(user: User): Promise<void> {
  if (!user.uid || !user.email || !user.emailVerified) return;

  const uid = normalizeUid(user.uid);
  if (!uid) return;

  const email = user.email.trim().slice(0, 254);
  const displayName = (user.displayName?.trim() || email.split('@')[0] || 'Usuário Google').slice(0, 120);
  const photoURL = (user.photoURL?.trim() || '').slice(0, 512);

  const profilePath = `users/${uid}/private/profile`;
  const profileRef = doc(db, 'users', uid, 'private', 'profile');

  try {
    const existing = await getDoc(profileRef);
    if (!existing.exists()) {
      await setDoc(profileRef, {
        uid,
        email,
        displayName,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(profileRef, {
        displayName,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

export interface LinkedWalletRecord {
  ownerUid: string;
  address: `0x${string}`;
  providerKind: WalletProviderKind;
  providerLabel: string;
  chainId: number;
}

export async function loadLinkedWallet(rawUid: string): Promise<LinkedWalletRecord | null> {
  const uid = normalizeUid(rawUid);
  if (!uid) return null;

  const walletPath = `users/${uid}/private/wallet`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'wallet'));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (
      typeof data.address !== 'string' ||
      !VALID_EVM_RE.test(data.address) ||
      typeof data.providerKind !== 'string' ||
      !VALID_PROVIDER_KINDS.has(data.providerKind as WalletProviderKind)
    ) {
      return null;
    }
    return {
      ownerUid: uid,
      address: data.address as `0x${string}`,
      providerKind: data.providerKind as WalletProviderKind,
      providerLabel: typeof data.providerLabel === 'string' && data.providerLabel ? data.providerLabel : 'Carteira EVM',
      chainId: typeof data.chainId === 'number' && data.chainId > 0 ? Math.trunc(data.chainId) : 8453,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, walletPath);
  }
}

export async function saveLinkedWallet(
  rawUid: string,
  wallet: {
    address: string;
    providerKind: WalletProviderKind;
    providerLabel: string;
    chainId: number;
  }
): Promise<LinkedWalletRecord | null> {
  const uid = normalizeUid(rawUid);
  if (!uid || !VALID_EVM_RE.test(wallet.address) || !VALID_PROVIDER_KINDS.has(wallet.providerKind)) {
    return null;
  }

  const providerLabel = (wallet.providerLabel.trim() || 'Carteira EVM').slice(0, 64);
  const chainId = Number.isFinite(wallet.chainId) && wallet.chainId > 0 ? Math.trunc(wallet.chainId) : 8453;
  const walletPath = `users/${uid}/private/wallet`;
  const walletRef = doc(db, 'users', uid, 'private', 'wallet');

  try {
    const existing = await getDoc(walletRef);
    if (!existing.exists()) {
      await setDoc(walletRef, {
        ownerUid: uid,
        address: wallet.address,
        providerKind: wallet.providerKind,
        providerLabel,
        chainId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(walletRef, {
        address: wallet.address,
        providerKind: wallet.providerKind,
        providerLabel,
        chainId,
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ownerUid: uid,
      address: wallet.address as `0x${string}`,
      providerKind: wallet.providerKind,
      providerLabel,
      chainId,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, walletPath);
  }
}

export async function unlinkLinkedWallet(rawUid: string): Promise<void> {
  const uid = normalizeUid(rawUid);
  if (!uid) return;
  const walletPath = `users/${uid}/private/wallet`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'private', 'wallet'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, walletPath);
  }
}

export interface SavedContactRecord {
  id: string;
  ownerUid: string;
  walletAddress: string;
  nickname: string;
  address: string;
  network: NetworkKey;
  status: 'em_carencia' | 'ativo' | 'bloqueado';
  graceUntil: string;
  linkId: string;
  createdAt: string;
  updatedAt: string;
}

export async function loadSavedContacts(
  rawUid: string,
  walletAddress?: string
): Promise<SavedContactRecord[]> {
  const uid = normalizeUid(rawUid);
  if (!uid) return [];
  const contactsPath = `users/${uid}/contacts`;

  try {
    const q = query(collection(db, 'users', uid, 'contacts'), where('ownerUid', '==', uid));
    const snap = await getDocs(q);
    const filterAddr = walletAddress?.toLowerCase();
    const out: SavedContactRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      if (
        typeof d.id !== 'string' ||
        !VALID_ID_RE.test(d.id) ||
        typeof d.walletAddress !== 'string' ||
        !VALID_EVM_RE.test(d.walletAddress) ||
        typeof d.address !== 'string' ||
        !VALID_EVM_RE.test(d.address) ||
        typeof d.network !== 'string' ||
        !VALID_READ_NETWORKS.has(d.network) ||
        typeof d.nickname !== 'string' ||
        d.nickname.trim().length < 2
      ) {
        return;
      }
      if (filterAddr && d.walletAddress.toLowerCase() !== filterAddr) {
        return;
      }
      out.push({
        id: d.id,
        ownerUid: uid,
        walletAddress: d.walletAddress,
        nickname: d.nickname.slice(0, 50),
        address: d.address,
        network: d.network as NetworkKey,
        status:
          d.status === 'ativo' || d.status === 'bloqueado' || d.status === 'em_carencia'
            ? d.status
            : 'em_carencia',
        graceUntil: typeof d.graceUntil === 'string' && d.graceUntil ? d.graceUntil.slice(0, 40) : new Date().toISOString(),
        linkId: typeof d.linkId === 'string' ? d.linkId.slice(0, 128) : '',
        createdAt: typeof d.createdAt === 'string' && d.createdAt ? d.createdAt.slice(0, 40) : new Date().toISOString(),
        updatedAt: typeof d.updatedAt === 'string' && d.updatedAt ? d.updatedAt.slice(0, 40) : new Date().toISOString(),
      });
    });
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, contactsPath);
  }
}

export async function saveContactToFirestore(
  rawUid: string,
  walletAddress: string,
  contact: {
    id: string;
    nickname: string;
    address: string;
    network: NetworkKey;
    status: 'em_carencia' | 'ativo' | 'bloqueado';
    graceUntil: string;
    linkId?: string | null;
    createdAt: string;
    updatedAt?: string;
  }
): Promise<void> {
  const uid = normalizeUid(rawUid);
  const id = contact.id.trim().slice(0, 128);
  const nickname = contact.nickname.trim().slice(0, 50);
  if (
    !uid ||
    !VALID_ID_RE.test(id) ||
    !VALID_EVM_RE.test(walletAddress) ||
    !VALID_EVM_RE.test(contact.address) ||
    !VALID_NETWORKS.has(contact.network) ||
    nickname.length < 2
  ) {
    return;
  }

  const graceUntil = (contact.graceUntil || new Date().toISOString()).slice(0, 40);
  const linkId = (contact.linkId ?? '').slice(0, 128);
  const createdAt = (contact.createdAt || new Date().toISOString()).slice(0, 40);
  const updatedAt = (contact.updatedAt || contact.createdAt || new Date().toISOString()).slice(0, 40);

  const contactPath = `users/${uid}/contacts/${id}`;
  const contactRef = doc(db, 'users', uid, 'contacts', id);

  try {
    const existing = await getDoc(contactRef);
    if (!existing.exists()) {
      await setDoc(contactRef, {
        id,
        ownerUid: uid,
        walletAddress,
        nickname,
        address: contact.address,
        network: contact.network,
        status: contact.status,
        graceUntil,
        linkId,
        createdAt,
        updatedAt,
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      });
    } else {
      const prev = existing.data();
      if (
        prev.nickname === nickname &&
        prev.address === contact.address &&
        prev.status === contact.status &&
        prev.graceUntil === graceUntil &&
        prev.linkId === linkId
      ) {
        return;
      }
      await updateDoc(contactRef, {
        nickname,
        address: contact.address,
        status: contact.status,
        graceUntil,
        linkId,
        updatedAt,
        serverUpdatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, contactPath);
  }
}

export async function deleteContactFromFirestore(rawUid: string, rawContactId: string): Promise<void> {
  const uid = normalizeUid(rawUid);
  const contactId = rawContactId.trim().slice(0, 128);
  if (!uid || !VALID_ID_RE.test(contactId)) return;

  const contactPath = `users/${uid}/contacts/${contactId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'contacts', contactId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, contactPath);
  }
}

export interface SavedTransferRecord {
  id: string;
  ownerUid: string;
  walletAddress: string;
  contactId: string;
  recipientAddress: string;
  recipientNickname: string;
  token: TokenSymbol;
  network: NetworkKey;
  amountSmallest: string;
  tokenDecimals: number;
  brlCents: number;
  feeBps: number;
  feeUsdMicros: number;
  feeBrlCents: number;
  txHash: string;
  status: 'pendente' | 'confirmada' | 'falhou';
  createdAt: string;
  confirmedAt: string;
}

export async function loadSavedTransfers(
  rawUid: string,
  walletAddress?: string
): Promise<SavedTransferRecord[]> {
  const uid = normalizeUid(rawUid);
  if (!uid) return [];
  const transfersPath = `users/${uid}/transfers`;

  try {
    const q = query(collection(db, 'users', uid, 'transfers'), where('ownerUid', '==', uid));
    const snap = await getDocs(q);
    const filterAddr = walletAddress?.toLowerCase();
    const out: SavedTransferRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      if (
        typeof d.id !== 'string' ||
        !VALID_ID_RE.test(d.id) ||
        typeof d.walletAddress !== 'string' ||
        !VALID_EVM_RE.test(d.walletAddress) ||
        typeof d.recipientAddress !== 'string' ||
        !VALID_EVM_RE.test(d.recipientAddress) ||
        typeof d.network !== 'string' ||
        !VALID_READ_NETWORKS.has(d.network) ||
        (d.token !== 'USDC' && d.token !== 'USDT') ||
        typeof d.amountSmallest !== 'string' ||
        !/^[0-9]+$/.test(d.amountSmallest)
      ) {
        return;
      }
      if (filterAddr && d.walletAddress.toLowerCase() !== filterAddr) {
        return;
      }
      out.push({
        id: d.id,
        ownerUid: uid,
        walletAddress: d.walletAddress,
        contactId: typeof d.contactId === 'string' ? d.contactId.slice(0, 128) : '',
        recipientAddress: d.recipientAddress,
        recipientNickname:
          typeof d.recipientNickname === 'string' && d.recipientNickname.trim()
            ? d.recipientNickname.slice(0, 60)
            : 'Contato',
        token: d.token,
        network: d.network as NetworkKey,
        amountSmallest: d.amountSmallest,
        tokenDecimals: typeof d.tokenDecimals === 'number' ? Math.trunc(d.tokenDecimals) : 6,
        brlCents: typeof d.brlCents === 'number' ? Math.trunc(d.brlCents) : 1,
        feeBps: typeof d.feeBps === 'number' ? Math.trunc(d.feeBps) : 50,
        feeUsdMicros: typeof d.feeUsdMicros === 'number' ? Math.trunc(d.feeUsdMicros) : 0,
        feeBrlCents: typeof d.feeBrlCents === 'number' ? Math.trunc(d.feeBrlCents) : 0,
        txHash: typeof d.txHash === 'string' ? d.txHash.slice(0, 128) : '',
        status: normalizeTransferStatus(d.status),
        createdAt: typeof d.createdAt === 'string' && d.createdAt ? d.createdAt.slice(0, 40) : new Date().toISOString(),
        confirmedAt: typeof d.confirmedAt === 'string' ? d.confirmedAt.slice(0, 40) : '',
      });
    });
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, transfersPath);
  }
}

export { normalizeTransferStatus };

export async function saveTransferToFirestore(
  rawUid: string,
  walletAddress: string,
  transfer: {
    id: string;
    contactId: string;
    recipientAddress: string;
    recipientNickname: string;
    token: TokenSymbol;
    network: NetworkKey;
    amountSmallest: string;
    tokenDecimals: number;
    brlCents: number;
    feeBps: number;
    feeUsdMicros: number;
    feeBrlCents: number;
    txHash?: string | null;
    status: 'pendente' | 'confirmada' | 'confirmado' | 'falhou';
    createdAt: string;
    confirmedAt?: string | null;
  }
): Promise<void> {
  const uid = normalizeUid(rawUid);
  const id = transfer.id.trim().slice(0, 128);
  const contactId = transfer.contactId.trim().slice(0, 128);
  const recipientNickname = (transfer.recipientNickname.trim() || 'Contato').slice(0, 60);
  if (
    !uid ||
    !VALID_ID_RE.test(id) ||
    !contactId ||
    !VALID_EVM_RE.test(walletAddress) ||
    !VALID_EVM_RE.test(transfer.recipientAddress) ||
    !VALID_NETWORKS.has(transfer.network) ||
    (transfer.token !== 'USDC' && transfer.token !== 'USDT') ||
    !/^[0-9]+$/.test(transfer.amountSmallest) ||
    transfer.brlCents <= 0
  ) {
    return;
  }

  const txHash = (transfer.txHash ?? '').slice(0, 128);
  const confirmedAt = (transfer.confirmedAt ?? '').slice(0, 40);
  const createdAt = (transfer.createdAt || new Date().toISOString()).slice(0, 40);
  const feeBps = Math.max(0, Math.min(200, Math.trunc(transfer.feeBps)));
  const tokenDecimals = Math.max(0, Math.min(18, Math.trunc(transfer.tokenDecimals)));
  const normalizedStatus = normalizeTransferStatus(transfer.status);

  const transferPath = `users/${uid}/transfers/${id}`;
  const transferRef = doc(db, 'users', uid, 'transfers', id);

  try {
    const existing = await getDoc(transferRef);
    if (!existing.exists()) {
      await setDoc(transferRef, {
        id,
        ownerUid: uid,
        walletAddress,
        contactId,
        recipientAddress: transfer.recipientAddress,
        recipientNickname,
        token: transfer.token,
        network: transfer.network,
        amountSmallest: transfer.amountSmallest,
        tokenDecimals,
        brlCents: Math.trunc(transfer.brlCents),
        feeBps,
        feeUsdMicros: Math.max(0, Math.trunc(transfer.feeUsdMicros)),
        feeBrlCents: Math.max(0, Math.trunc(transfer.feeBrlCents)),
        txHash,
        status: normalizedStatus,
        createdAt,
        confirmedAt,
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      });
    } else {
      const prev = existing.data();
      if (prev.txHash === txHash && prev.status === normalizedStatus && prev.confirmedAt === confirmedAt) {
        return;
      }
      await updateDoc(transferRef, {
        txHash,
        status: normalizedStatus,
        confirmedAt,
        serverUpdatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, transferPath);
  }
}
