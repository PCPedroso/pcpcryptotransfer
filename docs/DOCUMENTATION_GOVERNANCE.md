# Governança Documental e Base da Central de Ajuda

Este documento define a regra obrigatória de atualização da documentação funcional e técnica do **PCP Crypto Transfer**. O conteúdo produzido em `docs/help/` serve simultaneamente como especificação viva do produto e como base direta para a futura **Central de Ajuda** aos usuários finais.

---

## 1. Gatilhos Obrigatórios de Atualização

Toda alteração de código que se enquadre em **pelo menos um** dos três cenários abaixo exige atualização documental **antes da entrega**:

1. **Mudanças em fluxos, telas ou botões visíveis ao usuário**
   - Criação, remoção ou renomeação de telas e abas de navegação.
   - Novos formulários, modais, avisos de destaque, botões de ação ou mudanças de comportamento entre **Modo visualização** e **Carteira conectada**.
2. **Alterações em limites, níveis, taxas, prazos ou bloqueios**
   - Mudanças nos níveis `N0` a `N4`, critérios de promoção automática, limites por operação / 24h / 30d ou cotas diárias.
   - Alterações na taxa (bps, piso, teto absoluto de 2,00%), ciclos de fatura, prazos de carência de contatos/vínculos, travas de cotação ou motivos de bloqueio.
3. **Novos endpoints, webhooks ou eventos de sistema**
   - Adição, alteração de contrato ou remoção de rotas HTTP em `/api/v1/*`.
   - Novos eventos do indexador on-chain, notificações in-app, eventos de risco/auditoria ou webhooks de integração.

> **Nota:** Refatorações puramente internas que não alteram fluxo visível, regras de negócio ou contratos de API/eventos não exigem registro no `CHANGELOG.md` nem edição nos guias.

---

## 2. Estrutura da Base Documental

| Artefato | Finalidade |
|---|---|
| `docs/help/*.md` | Guias estruturados por tela, acesso, regras transversais e catálogo de API/eventos. |
| `CHANGELOG.md` | Registro cronológico reverso das entregas relevantes, referenciando os guias afetados. |
| `scripts/validate-docs.ts` | Validador automático integrado ao `npm test` e ao comando `npm run docs:check`. |

---

## 3. Modelo Obrigatório dos Guias (`docs/help/*.md`)

Todo arquivo em `docs/help/` deve iniciar com um cabeçalho YAML válido (frontmatter) e conter as 4 seções padrão na ordem abaixo, escritas em português claro (pt-BR) e alinhadas com o comportamento real do código:

```markdown
---
id: nome-unico-do-guia
title: Título Amigável para o Usuário
sectionId: overview # ID exato da aba em SECTION_LABELS ou null para guias transversais
category: tela # tela | acesso | regra | admin | api
access: publico_logado # publico_logado | carteira_conectada | admin
summary: Frase curta de uma linha explicando o objetivo do guia.
lastUpdated: 2026-11-30
keywords:
  - palavra-chave-1
  - palavra-chave-2
---

# Título Amigável para o Usuário

## O que é e para que serve

Explicação direta do objetivo da tela ou funcionalidade para o usuário final.

## O que é possível fazer aqui

Lista dos fluxos, botões disponíveis e diferenças entre Modo visualização e Carteira conectada.

## Regras, limites, taxas e prazos aplicáveis

Parâmetros exatos vigentes no código (valores, janelas, bloqueios e condições).

## Perguntas frequentes

Dúvidas práticas comuns e orientações objetivas de resolução.
```

---

## 4. Padrão do `CHANGELOG.md`

- Ordem cronológica reversa: entradas mais recentes no topo, usando cabeçalho `## [AAAA-MM-DD] - Título curto da entrega`.
- Subseções permitidas:
  - `### Novidades`
  - `### Fluxos e Interface`
  - `### Regras, Limites e Taxas`
  - `### API, Webhooks e Eventos`
  - `### Correções`
- Cada item relevante deve informar o guia impactado entre colchetes usando seu `id` válido, por exemplo: ``[`overview`]`` ou ``[`limits`]``.

---

## 5. Checklist de Entrega e Validação Automatizada

Antes de concluir qualquer alteração relevante:

1. Atualize o guia correspondente em `docs/help/`.
2. Registre a mudança no topo de `CHANGELOG.md` referenciando o `id` do guia.
3. Execute `npm run docs:check` para validar metadados, seções obrigatórias, cobertura de telas e cobertura de endpoints.
4. Execute `npm test` (que também executa a validação documental na suíte de governança), `npm run lint` e `npm run build`.
