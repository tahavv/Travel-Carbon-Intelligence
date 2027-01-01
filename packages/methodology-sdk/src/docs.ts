import { scanRegistry } from './registry-files.js';

type Obj = Record<string, unknown>;
const str = (v: unknown): string => String(v ?? 'unknown');
const cell = (v: unknown): string =>
  str(typeof v === 'object' ? JSON.stringify(v) : v)
    .replaceAll('|', '\\|')
    .replaceAll('\n', ' ');
const evidence = (e: unknown): string =>
  ((e as Obj[]) ?? [])
    .map(
      (x) =>
        `${str(x.source_id)} ${['sheet', 'table', 'row', 'page']
          .filter((k) => k in x)
          .map((k) => `${k}=${str(x[k])}`)
          .join(' ')}`,
    )
    .join('; ');

// Only approved/deprecated/withdrawn releases are documented, like the public API. Every value is
// copied from the release file; nothing is computed or added, so the page cannot disagree with it.
function releasePage(d: Obj): string {
  const b = d.boundaries as Obj;
  const lic = d.license as Obj;
  const factors = (d.factors as Obj[]) ?? [];
  const rules = (d.rules as Obj[]) ?? [];
  const out = [
    `## Release ${str(d.release)} (${str(d.status)})`,
    '',
    `- Publisher: ${str(d.publisher)}`,
    `- Publication date: ${str(d.publication_date)}`,
    `- Effective: ${str(d.effective_from)} to ${str(d.effective_to)}`,
    `- License: ${str(lic.identifier)}, redistribution allowed: ${str(lic.redistribution_allowed)}`,
    `- Implementation: \`${str((d.implementation as Obj).key)}\``,
    `- Boundaries: gas basis ${str(b.gas_basis)}, lifecycle ${str(b.lifecycle_scope)}, non-CO2 included ${str(b.non_co2_included)}`,
    `- Required inputs: ${((d.inputs as Obj).required as string[]).join(', ')}`,
    `- Optional inputs: ${(((d.inputs as Obj).optional as string[]) ?? []).join(', ') || 'none'}`,
    '',
    '### Limitations',
    '',
    ...((d.limitations as string[]) ?? []).map((l) => `- ${l}`),
    '',
    '### Rules',
    '',
    ...rules.map(
      (r) => `- \`${str(r.id)}\` (${str(r.kind)}): ${evidence(r.evidence)}`,
    ),
    '',
    `### Factors (${factors.length})`,
    '',
    '| Factor | Value | Unit | Conditions | Evidence |',
    '| --- | --- | --- | --- | --- |',
    ...factors.map(
      (f) =>
        `| ${cell(f.id)} | ${cell(f.value)} | ${cell(f.unit)} | ${cell(f.conditions)} | ${cell(evidence(f.evidence))} |`,
    ),
    '',
  ];
  return out.join('\n');
}

export function renderMethodologyDocs(root: string): Record<string, string> {
  const by = new Map<string, Obj[]>();
  for (const f of scanRegistry(root)) {
    const d = f.data;
    if (!d || !['approved', 'deprecated', 'withdrawn'].includes(str(d.status)))
      continue;
    by.set(`${str(d.activity_type)}-${str(d.methodology_id)}`, [
      ...(by.get(`${str(d.activity_type)}-${str(d.methodology_id)}`) ?? []),
      d,
    ]);
  }
  const pages: Record<string, string> = {};
  for (const [key, releases] of [...by].sort(([a], [b]) => a.localeCompare(b)))
    pages[`${key}.md`] = [
      `# ${str(releases[0].name)} (\`${str(releases[0].methodology_id)}\`)`,
      '',
      '<!-- GENERATED from registry/ by `pnpm docs:methodologies`. Do not edit. -->',
      '',
      ...releases.map(releasePage),
    ].join('\n');
  pages['README.md'] = [
    '# Methodologies',
    '',
    '<!-- GENERATED from registry/ by `pnpm docs:methodologies`. Do not edit. -->',
    '',
    ...Object.keys(pages).map((p) => `- [${p.replace('.md', '')}](./${p})`),
    '',
  ].join('\n');
  return pages;
}
