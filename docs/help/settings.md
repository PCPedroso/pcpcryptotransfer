---
id: settings
title: Configurações
sectionId: settings
category: tela
access: publico_logado
summary: Personalize o tema claro/escuro padrão ao abrir o aplicativo e alterne rapidamente entre seus estilos preferidos.
lastUpdated: 2026-11-30
keywords:
  - configuracoes
  - tema claro
  - tema escuro
  - aparencia
  - preferencias
---

# Configurações

## O que é e para que serve

A tela **Configurações** reúne os controles de **segurança da Carteira Google Integrada** (PIN criptográfico opcional, exportação segura de chave privada e substituição em caso de perda de PIN) e as preferências visuais de **tema Claro/Escuro** do **PCP Crypto Transfer**.

## O que é possível fazer aqui

- **Gerenciar proteção por PIN opcional da Carteira Google**: Visualizar o comparativo de prós e contras entre **Apenas Login Google** e **Login Google + PIN Criptográfico**, ativar um PIN (`6+` caracteres), alterar ou remover o PIN atual.
- **Exportar chave privada (`0x`) em 2 etapas**: Revelar temporariamente (por `30s`, oculta por padrão) a chave privada hexadecimal da Carteira Google e seguir o guia passo a passo para importar no MetaMask.
- **Substituir carteira após perda irreversível de PIN**: Caso tenha ativado PIN e o tenha esquecido, confirmar explicitamente a perda do endereço antigo para gerar uma nova Carteira Google vazia.
- **Definir padrão inicial e presets de tema Claro/Escuro**: Escolher modelos preferidos e alternar rapidamente pela barra superior.

## Regras, limites, taxas e prazos aplicáveis

- **Carteira de passagem (não somos banco e não geramos rendimentos)**: A interface orienta manter apenas saldo operacional na Carteira Google e transferir reservas para carteiras externas de autocustódia.
- **Irreversibilidade real do PIN**: Quando ativado, o PIN cifra criptograficamente a chave no cofre do servidor; não há recuperação via Google ou suporte. Em `5` tentativas erradas há bloqueio temporário de `5 minutos` e em `8` tentativas de `15 minutos`.
- **Exibição efêmera na exportação (`30s`)**: A chave exportada nunca é salva em `localStorage`/`sessionStorage` ou Firestore e é apagada automaticamente da memória da interface após `30` segundos ou ao fechar o modal.

## Perguntas frequentes

**Se eu ativar o PIN e esquecer depois, consigo recuperar fazendo login no Google de novo?**
Não. A chave é criptografada com derivação do próprio PIN. O login Google sozinho não consegue descriptografar os ativos daquele endereço; se esquecer o PIN, só é possível descartar a carteira antiga e criar uma nova vazia.

**Exportar a chave privada transfere meu saldo automaticamente para o MetaMask?**
Não. Exportar permite importar o mesmo endereço blockchain no MetaMask (ou outra carteira EVM) para assumir o controle direto sem depender do login Google. Para maior segurança a longo prazo, recomendamos depois transferir os ativos para uma conta criada diretamente com sua seed phrase na carteira externa.
