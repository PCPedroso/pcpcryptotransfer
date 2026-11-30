import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  extractAppSections,
  extractServerApiRoutes,
  parseFrontmatter,
  validateDocumentation,
} from '../scripts/validate-docs.ts';

const tempDirs: string[] = [];

function createFixtureProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcp-docs-test-'));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, 'docs', 'help'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'shared'), { recursive: true });

  fs.writeFileSync(
    path.join(dir, 'README.md'),
    '# App\n\n## Regra Obrigatória de Documentação de Alterações Relevantes\nRegra ativa.\n',
    'utf8'
  );
  fs.writeFileSync(path.join(dir, 'docs', 'DOCUMENTATION_GOVERNANCE.md'), '# Governança\n', 'utf8');
  fs.writeFileSync(
    path.join(dir, 'src', 'App.tsx'),
    `const SECTION_LABELS: Record<string, string> = {\n  overview: 'Visão Geral',\n};\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'server.ts'),
    `app.get('/api/v1/health', (_req, res) => res.json({ ok: true }));\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'shared', 'types.ts'),
    `export const HARD_MAX_FEE_BPS = 200;\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'docs', 'help', 'overview.md'),
    `---
id: overview
title: Visão Geral
sectionId: overview
category: tela
access: publico_logado
summary: Painel principal com indicadores e saldos da carteira.
lastUpdated: 2026-11-30
keywords:
  - painel
---

# Visão Geral

## O que é e para que serve

Resumo completo da tela de visão geral para o usuário final.

## O que é possível fazer aqui

Consultar saldos, cotação e navegar pelas ações rápidas.

## Regras, limites, taxas e prazos aplicáveis

Respeita o teto máximo HARD_MAX_FEE_BPS = 200 no código do sistema.

## Perguntas frequentes

Posso acessar sem conectar carteira? Sim, no Modo visualização.
`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'docs', 'help', 'api-webhooks-e-eventos.md'),
    `---
id: api-webhooks-e-eventos
title: Catálogo de API
sectionId: null
category: api
access: admin
summary: Catálogo técnico dos endpoints e eventos internos do servidor.
lastUpdated: 2026-11-30
keywords:
  - api
---

# Catálogo de API

## O que é e para que serve

Documenta as rotas HTTP e eventos gerados pelo sistema.

## O que é possível fazer aqui

Auditar endpoints disponíveis no backend Express.

## Regras, limites, taxas e prazos aplicáveis

Autenticação via token de sessão e rate limiting nas rotas sensíveis.
- \`GET /api/v1/health\` — Saúde do serviço.

## Perguntas frequentes

Há webhooks externos? Não nesta versão do aplicativo.
`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'CHANGELOG.md'),
    `# Registro de Alterações

## [2026-11-30] - Base inicial

### Novidades
- Documentada a tela inicial e catálogo técnico. [\`overview\`] [\`api-webhooks-e-eventos\`]
`,
    'utf8'
  );

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Governança documental e validação automática', () => {
  it('valida 100% da documentação real do repositório atual', () => {
    const result = validateDocumentation(process.cwd());
    assert.deepEqual(result.errors, []);
    assert.equal(result.ok, true);
    assert.ok(result.stats.guidesCount >= 13);
    assert.ok(result.stats.coveredScreensCount >= 10);
    assert.ok(result.stats.coveredRoutesCount >= 50);
    assert.ok(result.stats.changelogEntriesCount >= 2);
  });

  it('extrai corretamente seções do App e rotas de API', () => {
    const sections = extractAppSections(`
      const SECTION_LABELS: Record<FullSection, string> = {
        overview: 'Visão Geral',
        send: 'Enviar',
        admin: 'Administração',
      };
    `);
    assert.deepEqual(sections, ['overview', 'send', 'admin']);

    const routes = extractServerApiRoutes(`
      app.get('/api/v1/health', h);
      app.post('/api/v1/transfers/intent', requireAuth, h);
    `);
    assert.deepEqual(routes, [
      { method: 'GET', path: '/api/v1/health' },
      { method: 'POST', path: '/api/v1/transfers/intent' },
    ]);
  });

  it('faz parsing correto de frontmatter YAML com null e lista de keywords', () => {
    const parsed = parseFrontmatter(`---
id: teste
sectionId: null
keywords:
  - um
  - dois
---

# Corpo
`);
    assert.ok(parsed);
    assert.equal(parsed.data.id, 'teste');
    assert.equal(parsed.data.sectionId, null);
    assert.deepEqual(parsed.data.keywords, ['um', 'dois']);
  });

  it('falha quando uma nova tela é adicionada no App sem guia em docs/help', () => {
    const dir = createFixtureProject();
    fs.writeFileSync(
      path.join(dir, 'src', 'App.tsx'),
      `const SECTION_LABELS: Record<string, string> = {\n  overview: 'Visão Geral',\n  help: 'Ajuda',\n};\n`,
      'utf8'
    );
    const result = validateDocumentation(dir);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('Tela "help"')));
  });

  it('falha quando um novo endpoint é adicionado sem registro no catálogo de API', () => {
    const dir = createFixtureProject();
    fs.writeFileSync(
      path.join(dir, 'server.ts'),
      `app.get('/api/v1/health', h);\napp.post('/api/v1/webhooks/custom', h);\n`,
      'utf8'
    );
    const result = validateDocumentation(dir);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('POST /api/v1/webhooks/custom')));
  });

  it('falha quando falta uma seção obrigatória do modelo ou há referência quebrada no CHANGELOG', () => {
    const dir = createFixtureProject();
    fs.writeFileSync(
      path.join(dir, 'CHANGELOG.md'),
      `# Registro\n\n## [2026-11-30] - Ajuste\n\n### Novidades\n- Item com guia inexistente. [\`nao-existe\`]\n`,
      'utf8'
    );
    const result = validateDocumentation(dir);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('nao-existe')));
  });

  it('falha quando uma constante de regra muda sem atualização na documentação', () => {
    const dir = createFixtureProject();
    fs.writeFileSync(
      path.join(dir, 'shared', 'types.ts'),
      `export const HARD_MAX_FEE_BPS = 250;\n`,
      'utf8'
    );
    const result = validateDocumentation(dir);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('HARD_MAX_FEE_BPS = 250')));
  });
});
