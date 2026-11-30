# Plano de Governança Documental e Base da Central de Ajuda

Este plano define uma regra obrigatória e verificável para documentar todas as alterações relevantes do **PCP Crypto Transfer**, estruturando guias por tela e um histórico cronológico (`CHANGELOG`) em formato pronto para alimentar uma futura **Central de Ajuda** aos usuários com alta precisão.

---

## Revisão do Usuário e Decisões Críticas

> [!IMPORTANT]
> As diretrizes abaixo consolidam suas escolhas da etapa de alinhamento e orientam toda a estrutura documental e a automação de testes deste plano.

- **Organização escolhida**: Guias dedicados por tela da aplicação combinados com um registro cronológico central (`CHANGELOG`), mantendo os textos orientados ao usuário final e às regras vigentes do sistema.
- **Gatilhos obrigatórios de atualização**: Toda entrega deve atualizar a documentação correspondente sempre que houver:
  1. Mudanças em fluxos, telas ou botões visíveis ao usuário;
  2. Alterações em limites, níveis, taxas, prazos ou bloqueios;
  3. Novos endpoints, webhooks ou eventos de sistema.
- **Nível de controle**: Regra formal registrada nas instruções do projeto acompanhada de validação automatizada executada junto à suíte de testes.
- **Escopo desta fase**: Construção completa da base documental, dos modelos, das regras de governança e dos testes de verificação agora — deixando a construção da tela de Central de Ajuda dentro do aplicativo para uma etapa posterior.

---

## 1. Visão Geral e Conceito Central

- **O que o plano entrega**: Um sistema vivo de documentação funcional composto por um guia estruturado para cada tela e módulo transversal do aplicativo, um `CHANGELOG` cronológico padronizado, uma política clara de atualização obrigatória ("Definição de Pronto") e um validador automático que impede desvios entre o comportamento real do sistema e o conteúdo documentado.
- **Público-alvo**:
  - *Curto prazo*: Equipe de produto e desenvolvimento responsável por evoluir o sistema sem perder o rastreamento de regras de negócio e mudanças de interface.
  - *Médio prazo*: Usuários finais (remetentes, recebedores e administradores) que consumirão exatamente esses guias dentro da futura Central de Ajuda do aplicativo.
- **Valor principal**: Elimina a defasagem entre o código e a explicação funcional. Quando a interface de Ajuda for construída, o conteúdo já estará redigido em linguagem clara, organizado por tela, versionado por data e validado automaticamente contra as telas e rotas reais do sistema.

---

## 2. Experiência de Leitura, Padrão Editorial e Estrutura Futura de Help

Mesmo sem criar uma tela de Help no aplicativo neste momento, toda a documentação nasce com estrutura visual e editorial pensada para leitura humana direta e futura renderização automática na interface:

- **Estrutura uniforme por tela**: Cada guia segue sempre o mesmo esqueleto de seções para gerar previsibilidade na futura Central de Ajuda:
  1. **Metadados estruturados (cabeçalho)**: Identificador único da tela, título amigável, grupo de navegação, perfil de acesso (usuário comum, carteira conectada ou administrador), resumo em uma frase e data da última revisão.
  2. **O que é e para que serve**: Explicação objetiva do propósito da tela em português claro, sem jargões técnicos desnecessários.
  3. **O que é possível fazer aqui (fluxos e ações)**: Passo a passo das principais ações, botões visíveis e diferença entre o **Modo visualização (sem carteira)** e o **Modo conectado (com carteira Web3)**.
  4. **Regras, limites, taxas e prazos aplicáveis**: Tabela ou lista precisa dos critérios vigentes (ex.: trava de cotação, carência de contatos, tetos de taxa, critérios de progressão de nível e motivos de bloqueio).
  5. **Perguntas frequentes e solução de dúvidas**: Respostas curtas para cenários reais que costumam gerar dúvidas (ex.: por que uma operação foi bloqueada ou por que o saldo não aparece sem carteira).

- **Padrão editorial do Changelog**:
  - Organizado em ordem cronológica reversa (mais recente no topo), agrupado por marco/versão e data.
  - Categorias fixas: **Novidades**, **Fluxos e Interface**, **Regras, Limites e Taxas**, **API, Webhooks e Eventos** e **Correções**.
  - Cada item relevante no registro cronológico referencia explicitamente os identificadores das telas afetadas, criando trilha de auditoria entre "o que mudou" e "qual guia foi atualizado".

- **Fluxo do mantenedor ao fazer uma alteração relevante**:

```
┌─────────────────────────┐
│ Alteração no código     │
│ (UI, regra ou endpoint) │
└───────────┬─────────────┘
            ▼
┌─────────────────────────┐     Não    ┌──────────────────────────┐
│ Atinge algum dos 3      ├───────────►│ Segue fluxo normal       │
│ gatilhos obrigatórios?  │            │ (apenas testes unitários)│
└───────────┬─────────────┘            └──────────────────────────┘
            │ Sim
            ▼
┌─────────────────────────┐
│ Atualiza guia da tela + │
│ registra no CHANGELOG   │
└───────────┬─────────────┘
            ▼
┌─────────────────────────┐
│ Executa suíte de testes │
│ (inclui validador docs) │
└───────────┬─────────────┘
            ▼
┌─────────────────────────┐
│ Entrega aprovada e      │
│ base pronta para o Help │
└─────────────────────────┘
```

---

## 3. Principais Decisões de Produto e Trade-offs

- **Decisão 1 — Guias por tela com metadados estruturados (frontmatter) vs. documento único monolítico**
  - *Abordagem escolhida*: Um guia independente por tela de navegação, somado a guias transversais (Cotações/Horário de Mercado e API/Webhooks/Eventos) e um `CHANGELOG` central, todos iniciando com cabeçalho estruturado.
  - *Por quê*: Facilita encontrar e atualizar apenas a tela modificada durante o desenvolvimento e permite que a futura Central de Ajuda leia cada guia diretamente como um artigo indexável, com filtros por perfil e busca por palavra-chave.
  - *Alternativas descartadas*: Um único arquivo longo de manual fica difícil de manter, gera conflitos frequentes e exige refatoração pesada para virar artigos individuais de Help depois.

- **Decisão 2 — Documentação de referência de API/Eventos separada dos guias de uso do cliente**
  - *Abordagem escolhida*: Manter um guia técnico específico para endpoints públicos/privados, webhooks e eventos de sistema, distinto dos guias de tela voltados ao usuário final.
  - *Por quê*: Garante cobertura do terceiro gatilho obrigatório (endpoints, webhooks e eventos) sem poluir os textos que serão exibidos ao usuário leigo na futura Central de Ajuda.
  - *Alternativas descartadas*: Misturar detalhes de rotas HTTP dentro dos guias de tela prejudicaria a clareza da futura experiência de ajuda para usuários finais.

- **Decisão 3 — Validação automatizada integrada à suíte de testes vs. checagem puramente manual**
  - *Abordagem escolhida*: Além de formalizar a regra junto à política existente de testes unitários, incluir um verificador automatizado que roda dentro do comando padrão de testes do projeto.
  - *Por quê*: Evita esquecimentos no dia a dia: se uma nova tela de navegação ou um novo endpoint for criado no código sem o correspondente registro documental e metadado válido, os testes falham de forma clara indicando o que precisa ser documentado.
  - *Alternativas descartadas*: Revisão apenas manual tende a falhar sob pressão de entregas rápidas, tornando a futura Central de Ajuda imprecisa.

- **Decisão 4 — Retroalimentação inicial completa do estado atual do sistema**
  - *Abordagem escolhida*: Já entregar os guias iniciais preenchidos com as regras reais atuais do aplicativo (incluindo o comportamento recente de Modo Visualização, botão de conexão centralizado no topo e critérios reais dos níveis N0–N4).
  - *Por quê*: Uma regra documental só funciona bem quando parte de uma linha de base fiel ao estado presente da aplicação.

---

## 4. Arquitetura Documental e Estratégia de Validação *(Referência Técnica)*

- **Mapa da arquitetura de documentação e verificação automática**:

```
┌────────────────────────────────────────────────────────────────────┐
│                    FONTE DE VERDADE DO SISTEMA                     │
│   Telas & Navegação  ·  Constantes de Regras  ·  Rotas & Eventos   │
└──────────────┬──────────────────┬───────────────────┬──────────────┘
               │                  │                   │
               ▼                  ▼                   ▼
┌────────────────────────────────────────────────────────────────────┐
│                  BASE DOCUMENTAL (FUTURO HELP)                     │
│                                                                    │
│  ┌──────────────────────┐  ┌──────────────────┐  ┌──────────────┐  │
│  │ Guias por Tela (11)  │  │ Guias Transvers. │  │  CHANGELOG   │  │
│  │ · Visão Geral        │  │ · Cotação e FX   │  │ · Cronologia │  │
│  │ · Enviar Stablecoin  │  │ · Regras/Níveis  │  │ · Referência │  │
│  │ · Cobranças          │  │ · API & Eventos  │  │   a Telas    │  │
│  │ · Vínculos Mútuos    │  └──────────────────┘  └──────────────┘  │
│  │ · Contatos           │                                          │
│  │ · Faturas e Taxas    │  Cada guia contém cabeçalho estruturado: │
│  │ · Limites e Nível    │  id · título · acesso · revisão · seções │
│  │ · Histórico          │                                          │
│  │ · Configurações      │                                          │
│  │ · Administração      │                                          │
│  │ · Acesso & Carteira  │                                          │
│  └──────────────────────┘                                          │
└──────────────────────────────────┬─────────────────────────────────┘
                                   │
                                   ▼
┌────────────────────────────────────────────────────────────────────┐
│              GOVERNANÇA E VALIDAÇÃO AUTOMATIZADA                   │
│                                                                    │
│  ┌───────────────────────────┐  ┌───────────────────────────────┐  │
│  │ Regra no Guia Principal   │  │ Verificador nos Testes        │  │
│  │ · Gatilhos obrigatórios   │  │ · Cobertura 100% das telas    │  │
│  │ · Checklist de entrega    │  │ · Cobertura das rotas de API  │  │
│  │ · Modelo padrão de guia   │  │ · Validação de frontmatter    │  │
│  └───────────────────────────┘  │ · Integridade do CHANGELOG    │  │
│                                 └───────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────┘
```

- **Catálogo inicial de guias previstos**:
  - **Telas do Usuário**: Acesso & Conexão de Carteira, Visão Geral, Enviar Stablecoin, Cobranças, Vínculos Mútuos, Contatos, Faturas e Taxas, Limites e Nível, Histórico, Configurações.
  - **Tela Restrita**: Administração (painel de governança, lista de admins, kill-switch, políticas de taxas/limites, congelamento, risco e denúncias).
  - **Guias Transversais**: Sistema de Cotações & Horário de Mercado (snapshot 60s, trava 45s, circuit breaker e banda de paridade) e Catálogo de API, Webhooks e Eventos de Sistema.

- **O que o validador automático verificará em cada execução dos testes**:
  1. **Sincronia de Telas**: Lê dinamicamente todas as seções de navegação registradas no aplicativo e garante que cada uma possua um guia correspondente com cabeçalho estruturado válido e seções obrigatórias preenchidas.
  2. **Sincronia de Rotas e Endpoints**: Extrai dinamicamente os endpoints registrados no servidor e confirma que cada rota existente está documentada no catálogo de API e eventos.
  3. **Integridade de Parâmetros Críticos**: Confere se os valores numéricos fundamentais definidos nas constantes compartilhadas (como teto máximo de taxa, janelas de cotação e prazos de carência) não foram alterados sem reflexo na documentação de regras.
  4. **Consistência do CHANGELOG**: Verifica a existência de entradas válidas no formato cronológico padrão e valida que todos os identificadores de guia citados realmente existem.
  5. **Script dedicado + integração**: Disponibiliza um comando próprio de validação documental além da execução automática junto à suíte de testes unitários existente.

- **Preparação limpa para a etapa futura de Central de Ajuda**:
  - Como cada guia usa metadados padronizados no topo e seções fixas, a próxima fase (construir a página de Help no aplicativo) precisará apenas ler e indexar esses documentos para oferecer busca instantânea, filtros por categoria/nível de acesso e atalhos contextuais por tela, sem retrabalho de redação.
