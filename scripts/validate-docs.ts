import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export interface GuideFrontmatter {
  id: string;
  title: string;
  sectionId: string | null;
  category: 'tela' | 'acesso' | 'regra' | 'admin' | 'api';
  access: 'publico_logado' | 'carteira_conectada' | 'admin';
  summary: string;
  lastUpdated: string;
  keywords: string[];
}

export interface ParsedGuide {
  fileName: string;
  frontmatter: GuideFrontmatter;
  body: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  stats: {
    guidesCount: number;
    coveredScreensCount: number;
    coveredRoutesCount: number;
    changelogEntriesCount: number;
  };
}

const REQUIRED_SECTIONS = [
  '## O que é e para que serve',
  '## O que é possível fazer aqui',
  '## Regras, limites, taxas e prazos aplicáveis',
  '## Perguntas frequentes',
] as const;

const ALLOWED_CATEGORIES = new Set(['tela', 'acesso', 'regra', 'admin', 'api']);
const ALLOWED_ACCESS = new Set(['publico_logado', 'carteira_conectada', 'admin']);
const ALLOWED_CHANGELOG_SUBSECTIONS = new Set([
  '### Novidades',
  '### Fluxos e Interface',
  '### Regras, Limites e Taxas',
  '### API, Webhooks e Eventos',
  '### Correções',
]);

export function parseFrontmatter(raw: string): { data: Record<string, string | null | string[]>; body: string } | null {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return null;
  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) return null;

  const headerBlock = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5);
  const data: Record<string, string | null | string[]> = {};
  let currentListKey: string | null = null;

  for (const rawLine of headerBlock.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (line.startsWith('- ')) {
      if (!currentListKey) return null;
      const existing = data[currentListKey];
      if (!Array.isArray(existing)) return null;
      existing.push(line.slice(2).trim().replace(/^['"]|['"]$/g, ''));
      continue;
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) return null;

    const key = line.slice(0, colonIdx).trim();
    const rawVal = line.slice(colonIdx + 1).split('#')[0].trim();

    if (rawVal === '') {
      data[key] = [];
      currentListKey = key;
    } else if (rawVal === 'null') {
      data[key] = null;
      currentListKey = null;
    } else {
      data[key] = rawVal.replace(/^['"]|['"]$/g, '');
      currentListKey = null;
    }
  }

  return { data, body };
}

export function extractAppSections(appTsxContent: string): string[] {
  const match = appTsxContent.match(/const\s+SECTION_LABELS[\s\S]*?=\s*\{([\s\S]*?)\};/);
  if (!match) return [];
  const block = match[1];
  const keys: string[] = [];
  for (const line of block.split('\n')) {
    const keyMatch = line.match(/^\s*([a-zA-Z0-9_]+)\s*:\s*['"`]/);
    if (keyMatch) keys.push(keyMatch[1]);
  }
  return keys;
}

export function extractServerApiRoutes(serverTsContent: string): Array<{ method: string; path: string }> {
  const routes: Array<{ method: string; path: string }> = [];
  const seen = new Set<string>();
  const regex = /app\.(get|post|put|patch|delete)\(\s*['"`](\/api\/v1\/[^'"`]+)['"`]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(serverTsContent)) !== null) {
    const method = m[1].toUpperCase();
    const routePath = m[2];
    const sig = `${method} ${routePath}`;
    if (!seen.has(sig)) {
      seen.add(sig);
      routes.push({ method, path: routePath });
    }
  }
  return routes;
}

function extractNumericConstant(tsContent: string, name: string): string | null {
  const match = tsContent.match(new RegExp(`export\\s+const\\s+${name}\\s*=\\s*([0-9.]+)`));
  return match ? match[1] : null;
}

export function validateDocumentation(rootDir: string = process.cwd()): ValidationResult {
  const errors: string[] = [];

  const readmePath = path.join(rootDir, 'README.md');
  const governancePath = path.join(rootDir, 'docs', 'DOCUMENTATION_GOVERNANCE.md');
  const changelogPath = path.join(rootDir, 'CHANGELOG.md');
  const helpDir = path.join(rootDir, 'docs', 'help');
  const appTsxPath = path.join(rootDir, 'src', 'App.tsx');
  const serverTsPath = path.join(rootDir, 'server.ts');
  const sharedTypesPath = path.join(rootDir, 'shared', 'types.ts');

  if (!fs.existsSync(readmePath)) {
    errors.push('Arquivo README.md não encontrado na raiz do projeto.');
  } else {
    const readmeText = fs.readFileSync(readmePath, 'utf8');
    if (!readmeText.includes('Regra Obrigatória de Documentação')) {
      errors.push('README.md deve conter a seção "Regra Obrigatória de Documentação".');
    }
  }

  if (!fs.existsSync(governancePath)) {
    errors.push('Arquivo docs/DOCUMENTATION_GOVERNANCE.md não encontrado.');
  }

  if (!fs.existsSync(helpDir)) {
    errors.push('Diretório docs/help não encontrado.');
    return {
      ok: false,
      errors,
      stats: { guidesCount: 0, coveredScreensCount: 0, coveredRoutesCount: 0, changelogEntriesCount: 0 },
    };
  }

  const guideFiles = fs
    .readdirSync(helpDir)
    .filter((f) => f.endsWith('.md'))
    .sort();

  if (guideFiles.length === 0) {
    errors.push('Nenhum guia encontrado em docs/help/*.md.');
  }

  const guidesById = new Map<string, ParsedGuide>();
  const guidesBySectionId = new Map<string, ParsedGuide>();

  for (const fileName of guideFiles) {
    const fullPath = path.join(helpDir, fileName);
    const raw = fs.readFileSync(fullPath, 'utf8');
    const parsed = parseFrontmatter(raw);
    if (!parsed) {
      errors.push(`Guia docs/help/${fileName} não possui frontmatter YAML válido delimitado por ---.`);
      continue;
    }

    const { data, body } = parsed;
    const id = typeof data.id === 'string' ? data.id.trim() : '';
    const title = typeof data.title === 'string' ? data.title.trim() : '';
    const sectionId = typeof data.sectionId === 'string' ? data.sectionId.trim() : null;
    const category = typeof data.category === 'string' ? data.category.trim() : '';
    const access = typeof data.access === 'string' ? data.access.trim() : '';
    const summary = typeof data.summary === 'string' ? data.summary.trim() : '';
    const lastUpdated = typeof data.lastUpdated === 'string' ? data.lastUpdated.trim() : '';
    const keywords = Array.isArray(data.keywords) ? data.keywords.filter(Boolean) : [];

    if (!id || !/^[a-z0-9-]+$/.test(id)) {
      errors.push(`Guia docs/help/${fileName}: campo "id" inválido ou ausente.`);
    } else if (guidesById.has(id)) {
      errors.push(`Guia docs/help/${fileName}: id "${id}" duplicado.`);
    }

    if (!title) errors.push(`Guia docs/help/${fileName}: campo "title" é obrigatório.`);
    if (!ALLOWED_CATEGORIES.has(category)) {
      errors.push(`Guia docs/help/${fileName}: "category" deve ser tela | acesso | regra | admin | api.`);
    }
    if (!ALLOWED_ACCESS.has(access)) {
      errors.push(`Guia docs/help/${fileName}: "access" deve ser publico_logado | carteira_conectada | admin.`);
    }
    if (!summary || summary.length < 15) {
      errors.push(`Guia docs/help/${fileName}: campo "summary" deve ter uma descrição clara (>= 15 caracteres).`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(lastUpdated)) {
      errors.push(`Guia docs/help/${fileName}: campo "lastUpdated" deve usar formato YYYY-MM-DD.`);
    }
    if (keywords.length === 0) {
      errors.push(`Guia docs/help/${fileName}: campo "keywords" deve listar ao menos 1 palavra-chave.`);
    }

    // Valida presença e conteúdo mínimo das 4 seções padrão
    for (let i = 0; i < REQUIRED_SECTIONS.length; i++) {
      const heading = REQUIRED_SECTIONS[i];
      const idx = body.indexOf(heading);
      if (idx === -1) {
        errors.push(`Guia docs/help/${fileName}: seção obrigatória ausente "${heading}".`);
      } else {
        const afterHeading = body.slice(idx + heading.length);
        const nextHeadingOffset = afterHeading.search(/\n##\s+/);
        const sectionBody = (nextHeadingOffset === -1 ? afterHeading : afterHeading.slice(0, nextHeadingOffset)).trim();
        if (sectionBody.length < 20) {
          errors.push(`Guia docs/help/${fileName}: seção "${heading}" está vazia ou curta demais.`);
        }
      }
    }

    const guide: ParsedGuide = {
      fileName,
      frontmatter: {
        id,
        title,
        sectionId,
        category: category as GuideFrontmatter['category'],
        access: access as GuideFrontmatter['access'],
        summary,
        lastUpdated,
        keywords,
      },
      body,
    };

    if (id) guidesById.set(id, guide);
    if (sectionId) {
      if (guidesBySectionId.has(sectionId)) {
        errors.push(`Guia docs/help/${fileName}: sectionId "${sectionId}" já está mapeado em outro guia.`);
      } else {
        guidesBySectionId.set(sectionId, guide);
      }
    }
  }

  // 1. Cobertura de 100% das telas em src/App.tsx
  let coveredScreensCount = 0;
  if (fs.existsSync(appTsxPath)) {
    const appSections = extractAppSections(fs.readFileSync(appTsxPath, 'utf8'));
    if (appSections.length === 0) {
      errors.push('Não foi possível extrair SECTION_LABELS de src/App.tsx.');
    }
    for (const sec of appSections) {
      if (!guidesBySectionId.has(sec)) {
        errors.push(`Tela "${sec}" definida em src/App.tsx não possui guia correspondente em docs/help/ com sectionId: ${sec}.`);
      } else {
        coveredScreensCount++;
      }
    }
  } else {
    errors.push('Arquivo src/App.tsx não encontrado para verificar cobertura de telas.');
  }

  // 2. Cobertura de 100% dos endpoints em server.ts
  let coveredRoutesCount = 0;
  const apiGuide = guidesById.get('api-webhooks-e-eventos');
  if (!apiGuide) {
    errors.push('Guia obrigatório docs/help/api-webhooks-e-eventos.md (id: api-webhooks-e-eventos) não encontrado.');
  } else if (fs.existsSync(serverTsPath)) {
    const serverRoutes = extractServerApiRoutes(fs.readFileSync(serverTsPath, 'utf8'));
    for (const route of serverRoutes) {
      const signature = `${route.method} ${route.path}`;
      if (!apiGuide.body.includes(signature)) {
        errors.push(`Endpoint "${signature}" encontrado em server.ts não está documentado em docs/help/api-webhooks-e-eventos.md.`);
      } else {
        coveredRoutesCount++;
      }
    }
  } else {
    errors.push('Arquivo server.ts não encontrado para verificar cobertura de endpoints.');
  }

  // 3. Sincronia de constantes críticas de negócio em shared/types.ts
  if (fs.existsSync(sharedTypesPath)) {
    const sharedText = fs.readFileSync(sharedTypesPath, 'utf8');
    const allDocsText = Array.from(guidesById.values())
      .map((g) => g.body)
      .join('\n');

    const criticalConstants = [
      'HARD_MAX_FEE_BPS',
      'QUOTE_REFRESH_SECONDS',
      'QUOTE_LOCK_SECONDS',
      'QUOTE_STALE_SECONDS',
      'QUOTE_MAX_DIVERGENCE_PCT',
      'CONTACT_GRACE_HOURS',
      'LINK_NEW_HOURS',
      'MIN_CHARGE_BRL_CENTS',
    ];

    for (const constName of criticalConstants) {
      const value = extractNumericConstant(sharedText, constName);
      if (value && !allDocsText.includes(`${constName} = ${value}`)) {
        errors.push(
          `Constante de regra "${constName} = ${value}" definida em shared/types.ts não está documentada explicitamente nos guias em docs/help/.`
        );
      }
    }
  }

  // 4. Validação do CHANGELOG.md e referências cruzadas [`id`]
  let changelogEntriesCount = 0;
  if (!fs.existsSync(changelogPath)) {
    errors.push('Arquivo CHANGELOG.md não encontrado na raiz do projeto.');
  } else {
    const changelogRaw = fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n');
    const lines = changelogRaw.split('\n');
    for (const line of lines) {
      const entryMatch = line.match(/^##\s+\[(\d{4}-\d{2}-\d{2})\]\s+-\s+(.+)$/);
      if (entryMatch) {
        changelogEntriesCount++;
      } else if (line.startsWith('## ')) {
        errors.push(`CHANGELOG.md: cabeçalho de versão fora do padrão "## [YYYY-MM-DD] - Título": "${line}"`);
      } else if (line.startsWith('### ') && !ALLOWED_CHANGELOG_SUBSECTIONS.has(line.trim())) {
        errors.push(`CHANGELOG.md: subseção não padronizada "${line.trim()}".`);
      }
    }

    if (changelogEntriesCount === 0) {
      errors.push('CHANGELOG.md deve possuir ao menos uma entrada cronológica no formato "## [YYYY-MM-DD] - Título".');
    }

    const refRegex = /\[`([a-z0-9-]+)`\]/g;
    let refMatch: RegExpExecArray | null;
    while ((refMatch = refRegex.exec(changelogRaw)) !== null) {
      const refId = refMatch[1];
      if (!guidesById.has(refId)) {
        errors.push(`CHANGELOG.md referencia o guia [\`${refId}\`], mas não existe guia com id "${refId}" em docs/help/.`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      guidesCount: guidesById.size,
      coveredScreensCount,
      coveredRoutesCount,
      changelogEntriesCount,
    },
  };
}

const isCliRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCliRun) {
  const result = validateDocumentation(process.cwd());
  if (result.ok) {
    console.log(
      `OK: documentação válida (${result.stats.guidesCount} guias, ${result.stats.coveredScreensCount} telas, ${result.stats.coveredRoutesCount} endpoints, ${result.stats.changelogEntriesCount} marcos no CHANGELOG).`
    );
    process.exit(0);
  } else {
    console.error('FALHA na validação documental:');
    for (const err of result.errors) {
      console.error(`- ${err}`);
    }
    process.exit(1);
  }
}
