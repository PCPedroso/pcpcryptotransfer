# Instruções e Prompts para Google Stitch — PCP Crypto Transfer

Guia completo e pronto para copiar e colar no **Google Stitch** (`stitch.withgoogle.com`), mantendo fidelidade total ao sistema visual (temas **Claro** e **Escuro** já estabelecidos), à leveza da interface e às regras reais de negócio do **PCP Crypto Transfer**.

---

## Como usar no Google Stitch

1. Crie um novo projeto no Google Stitch selecionando primeiro o modo **Mobile (`390px`)** (prioridade mobile-first).
2. Cole o **Prompt 1 (Base + Design System + Visão Geral)** para gerar a tela inicial e fixar o sistema visual.
3. No **mesmo projeto**, envie os **Prompts 2 a 5** em sequência para gerar as demais telas e variações (**Enviar**, **Login Google / SIWE**, **Cobranças / Faturas**, **Modo Escuro** e **Desktop `1280px`**) sem perder consistência.
4. Depois de aprovar as telas no Stitch, exporte os prints ou o HTML/código para aplicar nos componentes React preservando a lógica de segurança, testes e rotas atuais.

---

## Referência de Tokens do Projeto (Temas Claro e Escuro)

> Estes são os tokens oficiais definidos em `src/index.css` e `src/lib/theme.ts`.

### Tipografia
- **Display / Títulos:** `Plus Jakarta Sans` (semibold / bold)
- **Corpo / UI:** `DM Sans`
- **Números financeiros, cotações, saldos, endereços `0x...` e timers:** `JetBrains Mono` com `tabular-nums`

### Temas Claros
| Preset | Fundo (`--app-bg`) | Superfície (`--app-surface`) | Superfície Alt (`--app-surface-alt`) | Borda (`--app-border`) | Texto (`--app-text`) | Texto Secundário (`--app-text-muted`) | Destaque (`--app-accent`) | Destaque Suave (`--app-accent-soft`) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Alabastro Neutro** *(padrão)* | `#f8fafc` | `#ffffff` | `#f1f5f9` | `#e2e8f0` | `#0f172a` | `#64748b` | `#0f766e` | `#f0fdfa` |
| **Papel Mineral** | `#f1f5f9` | `#ffffff` | `#e2e8f0` | `#cbd5e1` | `#0f172a` | `#475569` | `#1d4ed8` | `#eff6ff` |
| **Fintech Verde** | `#f4f9f7` | `#ffffff` | `#ebf3f0` | `#d5e5de` | `#0c1f17` | `#4b6358` | `#047857` | `#ecfdf5` |

### Temas Escuros
| Preset | Fundo (`--app-bg`) | Superfície (`--app-surface`) | Superfície Alt (`--app-surface-alt`) | Borda (`--app-border`) | Texto (`--app-text`) | Texto Secundário (`--app-text-muted`) | Destaque (`--app-accent`) | Texto Destaque (`--app-accent-fg`) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Ardósia Noturna** *(padrão)* | `#0b1120` | `#111827` | `#1e293b` | `#1e293b` | `#f1f5f9` | `#94a3b8` | `#0d9488` | `#2dd4bf` |
| **Grafite Puro** | `#09090b` | `#141417` | `#202024` | `#27272a` | `#fafafa` | `#a1a1aa` | `#059669` | `#34d399` |
| **Abissal Marinho** | `#060d1a` | `#0d182b` | `#16243d` | `#1e3152` | `#f0f6ff` | `#93a8c7` | `#0891b2` | `#22d3ee` |

---

## Prompt 1 — Design System + Visão Geral (Mobile-First + Base Desktop)

```text
Design a mobile-first responsive web fintech interface (390px mobile primary, scaling cleanly to 1280px desktop) for "PCP Crypto Transfer", a Brazilian 100% non-custodial stablecoin transfer and billing platform (USDC and USDT referenced in BRL / R$).

Language & Copy:
- All UI text, labels, buttons, statuses, and numbers MUST be in Brazilian Portuguese (pt-BR) with Brazilian number formatting (e.g., R$ 1.234,56 / 1 USD = R$ 5,5600).

Visual Style & Trust Principles:
- Institutional fintech aesthetic: ultra-clean, lightweight, calm, high-contrast, trustworthy.
- NO neon gradients, NO glassmorphism blur, NO 3D illustrations, NO decorative fake charts, NO cluttered pill badges.
- Crisp 1px hairline borders, solid flat surfaces, generous whitespace, clear visual hierarchy, and touch targets >= 44px on mobile.

Typography:
- Headings / Display: Plus Jakarta Sans (semibold/bold)
- Body / UI: DM Sans
- Financial values, balances, FX quotes, 0x wallet addresses, and countdowns: JetBrains Mono with tabular-nums.

Color Tokens (MUST support both Light and Dark themes consistently):
- Light Mode Default ("Alabastro Neutro"):
  - Background: #f8fafc
  - Surface / Cards: #ffffff
  - Surface Alt: #f1f5f9
  - Border: #e2e8f0
  - Text Primary: #0f172a
  - Text Muted: #64748b
  - Primary Accent (Teal): #0f766e (hover #115e59, soft bg #f0fdfa)
  - Also compatible with institutional Blue (#1d4ed8) and Emerald (#047857) accents.
- Dark Mode Default ("Ardósia Noturna"):
  - Background: #0b1120
  - Surface / Cards: #111827
  - Surface Alt: #1e293b
  - Border: #1e293b
  - Text Primary: #f1f5f9
  - Text Muted: #94a3b8
  - Primary Accent (Teal): #0d9488 (accent text #2dd4bf, soft bg rgba(20, 184, 166, 0.14))
  - Also compatible with Graphite (#09090b / #059669) and Ocean (#060d1a / #0891b2) variants.

Navigation & Responsive Shell:
- Mobile (390px):
  - Compact top bar: Current section title, live USD/BRL reference chip ("1 USD = R$ 5,5600") with circular countdown/pause indicator (active Seg–Sex 09h–18h BRT, paused outside market hours) and manual refresh icon, quick Light/Dark mode toggle, wallet status chip (e.g. "0x1149…513c · N1"), and notification bell.
  - Fixed bottom navigation bar with 4 core destinations ("Visão Geral", "Enviar", "Cobranças", "Faturas") + "Mais" drawer/sheet containing "Vínculos", "Contatos", "Limites", "Histórico", "Configurações", and "Administração".
- Desktop (1280px+):
  - Left fixed sidebar (256px) with brand "PCP Crypto Transfer" and all navigation sections, footer disclaimer ("Não custodial · Rede pública rastreável · Cotação apenas referência"), and clean top bar.

Screen 1 — "Visão Geral" (Overview):
1. Top Wallet Balances Section ("Saldos atuais da carteira — USDC e USDT") with wallet label ("MetaMask · 0x1149…513c") and "Atualizar saldos" button:
   - Two side-by-side cards (stacked on mobile):
     - Card 1: "Saldo USDC (USD Coin nativo)" showing consolidated total (e.g. "1.250,50 USDC" and "≈ R$ 6.952,78") plus clean per-network rows: Base, Polygon, Arbitrum, Optimism (and BNB Chain marked as "Não suportado — apenas USDT oficial").
     - Card 2: "Saldo USDT (Tether USD oficial)" showing consolidated total (e.g. "420,00 USDT" and "≈ R$ 2.335,20") plus per-network rows: Polygon, Arbitrum, Optimism, BNB Chain (and Base marked as "Não suportado — apenas USDC nativo").
2. Four concise KPI cards (compact grid on mobile, 4-col on desktop):
   - "Cotação USD / BRL" (R$ 5,5600 · 4 fontes · Div. 0,05%)
   - "Fatura de Taxas em Aberto" (R$ 12,40 · US$ 2,23 · link "Quitar fatura")
   - "Disponível em 24h (Envio)" (R$ 2.250,00 · Nível N1)
   - "Cobranças Pendentes" (1 · "Abrir caixa")
3. Quick Actions ("Enviar USDC ou USDT em R$", "Cobrar usuário vinculado", "Novo vínculo", "Novo contato") + Recent Transfers list (card layout on mobile, clean table on desktop).
```

---

## Prompt 2 — Aba `Enviar` (Mobile e Desktop)

```text
Generate the "Enviar" (Send Stablecoin) screen using the exact same Design System, Light/Dark tokens, typography, and mobile bottom-bar / desktop sidebar shell.
Layout:
- Clean 2-step or split layout (single stacked flow on mobile, 7/5 two-column split on desktop).
- Top card inside the form: "Saldo atual na rede" (e.g. Polygon PoS / Base) showing two selectable balance tiles side by side:
  - USDC tile (showing balance + ≈ R$, highlighted with accent border when selected)
  - USDT tile (showing balance + ≈ R$, or cleanly disabled with clear reason e.g. "Indisponível na Base — apenas USDC nativo" or "Indisponível na BNB Chain — apenas USDT").
  - Compact footer showing native gas balance (e.g. "0,015 ETH · Gás estimado ~R$ 0,08") and "Atualizar".
- Contact selector dropdown (showing 24h grace warning if contact is new), auto-locked Network field, Token selector, synchronized dual currency inputs ("Valor em Reais R$" and "Quantidade em USDC/USDT" in JetBrains Mono).
- Primary CTA button: "Revisar envio e travar cotação".
- Review / Confirmation panel ("Confirmação transparente"): shows 45-second server quote lock countdown, sender wallet address, recipient full address, exact token amount, BRL reference, platform fee accumulated on invoice (0,50%), estimated gas, irreversibility notice, and primary sign button ("Assinar e enviar na carteira").
```

---

## Prompt 3 — Login Google + Conexão / Reconexão SIWE (Mobile e Desktop)

```text
Generate the "GoogleLoginGate" and "Wallet Connection Required" screens using the exact same Design System and Light/Dark tokens.
- Centered trustworthy card (max-w-lg), Light/Dark toggle in top-right corner, brand "PCP Crypto Transfer", clear explanation of 3 pillars ("Autenticação Google", "100% não custodial", "Privacidade"), primary button "Entrar com Google", and subtle security footer.
- Also show the post-Google state when a linked wallet is detected ("Carteira vinculada aguardando assinatura SIWE") with a single clear primary CTA "Reconectar carteira vinculada", secondary "Trocar carteira", and subtle "Desvincular da conta".
```

---

## Prompt 4 — Cobranças e Faturas/Taxas (Mobile e Desktop)

```text
Generate the "Cobranças" (Charges via mutual link / QR) and "Faturas e Taxas" (Periodic fee invoices) screens using the exact same Design System and Light/Dark tokens.
- On "Cobranças": clean segmented control ("Recebidas" / "Criadas" / "Nova cobrança"), clear BRL or fixed token mode selector, fee note ("Taxa 1,00% do cobrador acumulada na fatura"), and mobile-friendly charge cards with QR/link copy and instant pay action.
- On "Faturas e Taxas": open invoice summary card (total in R$ and micro-USD, closing date, status), one-tap settlement summary, and clean itemized fee ledger list (mobile cards -> desktop table).
```

---

## Prompt 5 — Variação Modo Escuro (`Ardósia Noturna`) + Desktop (`1280px`)

```text
Now generate the Dark Mode ("Ardósia Noturna": bg #0b1120, surface #111827, surface-alt #1e293b, border #1e293b, text #f1f5f9, muted #94a3b8, accent #0d9488, accent text #2dd4bf) and Desktop (1280px with fixed 256px left sidebar) variants of the "Visão Geral" and "Enviar" screens, keeping the exact same spacing, typography, and low visual weight.
```
