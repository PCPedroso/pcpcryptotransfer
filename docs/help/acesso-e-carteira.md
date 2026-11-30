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

O **PCP Crypto Transfer** combina autenticação via **conta Google** (para identificar sua sessão e sincronizar preferências com segurança) com assinatura criptográfica **SIWE (EIP-4361)** da sua carteira Web3 pessoal. Você nunca entrega chaves privadas nem custódia dos seus fundos à plataforma.

## O que é possível fazer aqui

- **Entrar com Google**: Na tela inicial, clique em entrar com sua conta Google para acessar o painel da aplicação.
- **Explorar em Modo visualização**: Mesmo sem conectar uma carteira cripto, você pode navegar por todas as abas (`Visão Geral`, `Enviar Stablecoin`, `Cobranças`, `Vínculos Mútuos`, `Contatos`, `Faturas e Taxas`, `Limites e Nível`, `Histórico` e `Configurações`) para consultar cotações, redes suportadas, regras de níveis e taxas.
- **Conectar pelo botão único do topo**: O botão **Conectar** (ou o endereço compacto da carteira quando vinculada) fica centralizado na barra superior. Ao clicar nele, abre-se o modal para escolher MetaMask, Rabby, Coinbase Wallet ou carteira compatível EIP-1193/EIP-6963.
- **Reconexão e desvinculação**: Quando você já vinculou uma carteira anteriormente, a barra superior facilita a reconexão ou permite desvincular a carteira salva da conta Google.
- **Modo Sandbox Testnet (restrito a administradores)**: Sessões administrativas autenticadas podem testar fluxos simulados (`Sandbox A` e `Sandbox B`) sem movimentar fundos reais.

## Regras, limites, taxas e prazos aplicáveis

- **Não custodial por princípio**: O sistema nunca solicita frase-semente (*seed phrase*) e nunca movimenta tokens sem sua assinatura direta na carteira.
- **Assinatura SIWE (EIP-4361)**: Toda conexão de carteira gera um desafio temporário (`nonce` único) para provar a posse do endereço sem custo de gás.
- **Ações bloqueadas sem carteira conectada**: Simulações finais com trava de cotação (`45s`), envio de tokens, emissão/pagamento de cobranças, assinatura EIP-712 de vínculos ou contatos, quitação de faturas e exportação de CSV exigem carteira conectada e autenticada.
- **Uso em iframe/preview**: Em alguns navegadores incorporados, extensões de carteira podem exigir abertura em nova aba caso o provedor bloqueie janelas embutidas.
- **Restrição Sandbox**: Endereços Sandbox (`sandbox-a` / `sandbox-b`) ficam bloqueados para contas não administrativas.

## Perguntas frequentes

**Posso olhar o aplicativo antes de conectar minha MetaMask ou Rabby?**
Sim. Após o login com Google, o Modo visualização libera a navegação completa por todas as telas e exibe um aviso de destaque no topo lembrando quando uma ação depende da carteira conectada.

**Por que o botão "Conectar" aparece apenas na barra superior?**
Para manter a interface limpa e previsível: em vez de repetir botões de conexão em cada cartão, toda gestão de conexão, reconexão ou desvinculação fica concentrada no topo da tela.

**Conectar a carteira custa alguma taxa na blockchain?**
Não. A autenticação SIWE e as autorizações EIP-712 são assinaturas off-chain gratuitas. Só há taxa de rede (gás) quando você envia uma transação real on-chain.
