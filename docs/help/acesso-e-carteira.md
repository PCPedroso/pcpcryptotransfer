---
id: acesso-e-carteira
title: Acesso Google e Conexão de Carteira Web3
sectionId: null
category: acesso
access: publico_logado
summary: Como entrar com sua conta Google, navegar no Modo visualização e conectar sua carteira Web3 com segurança pelo topo da tela.
lastUpdated: 2026-11-30
keywords:
  - login google
  - conectar carteira
  - siwe
  - modo visualizacao
  - sandbox
  - metamask
  - rabby
  - coinbase wallet
---

# Acesso Google e Conexão de Carteira Web3

## O que é e para que serve

O **PCP Crypto Transfer** oferece duas modalidades de operação após o login com **conta Google**:
1. **Carteira Google Integrada (padrão no primeiro acesso)**: uma carteira EVM operacional criada automaticamente para usuários sem carteira vinculada, permitindo começar sem instalar extensões de navegador.
2. **Carteiras Web3 externas via SIWE (EIP-4361)**: MetaMask, Rabby Wallet, Coinbase Wallet ou qualquer provedor EIP-1193/EIP-6963 com autocustódia 100% externa.

Em ambos os casos, o aplicativo atua como plataforma operacional de transferências e cobranças — **não somos banco, não remuneramos saldo e não oferecemos rendimentos**.

## O que é possível fazer aqui

- **Entrar com Google e começar pronto**: Quem entra pela primeira vez sem carteira vinculada recebe automaticamente uma **Carteira Google Integrada** pronta para visualizar a Visão Geral e receber `USDC`/`USDT`.
- **Escolher proteção por PIN opcional**: Por padrão, a Carteira Google usa desbloqueio automático via login Google; em **Configurações**, o usuário pode ativar um **PIN criptográfico opcional** (com aviso transparente de benefícios e riscos) ou exportar sua chave privada (`0x`).
- **Conectar ou trocar para MetaMask / Rabby / Coinbase**: Pelo botão da carteira na barra superior, é possível alternar para uma carteira de navegador com assinatura `SIWE (EIP-4361)` ou desvincular a carteira atual.
- **Modo Sandbox Testnet (restrito a administradores)**: Sessões administrativas autenticadas podem testar fluxos simulados (`Sandbox A` e `Sandbox B`) sem movimentar fundos reais.

## Regras, limites, taxas e prazos aplicáveis

- **Carteira operacional de passagem (Não somos banco)**: Como o aplicativo não gera rendimentos, evite guardar patrimônio ou reservas de longo prazo na Carteira Google; mantenha apenas o valor operacional e transfira reservas para sua carteira de autocustódia (MetaMask, Rabby ou hardware wallet).
- **PIN opcional e responsabilidade real ("com grandes poderes, vêm grandes responsabilidades")**: Ao ativar o PIN criptográfico, a chave privada passa a exigir o PIN para descriptografia real. **Não existe recuperação de PIN por e-mail, suporte ou login Google**: quem esquecer o PIN perde o acesso aos ativos daquele endereço e só poderá substituí-lo por uma nova carteira vazia.
- **Gás nativo on-chain**: Assinaturas `SIWE` e `EIP-712` são gratuitas; envios reais de `USDC`/`USDT` exigem pequeno saldo do ativo nativo da rede (`ETH` ou `POL`) para taxa de rede, visível na **Visão Geral** e antes de confirmar operações.
- **Restrição Sandbox**: Endereços Sandbox (`sandbox-a` / `sandbox-b`) ficam bloqueados para contas não administrativas.

## Perguntas frequentes

**Preciso instalar MetaMask antes de criar conta?**
Não. No primeiro login com Google sem carteira prévia, uma Carteira Google Integrada é provisionada automaticamente. Quando quiser usar MetaMask ou Rabby, você pode exportar a chave (`0x`) ou conectar sua carteira externa pelo topo da tela.

**Sou obrigado a cadastrar um PIN na Carteira Google?**
Não. O PIN é totalmente opcional. Sem PIN, você prioriza conveniência e recuperação via conta Google; com PIN, você adiciona proteção criptográfica forte contra acesso indevido à conta Google, assumindo o risco de perda definitiva caso esqueça o PIN.

**Conectar a carteira externa custa alguma taxa na blockchain?**
Não. A autenticação SIWE e as autorizações EIP-712 são assinaturas off-chain gratuitas. Só há taxa de rede (gás) quando você envia uma transação real on-chain.
