// Pure helpers of the calculation test form (spec 004). The form is driven by input descriptors
// from GET /internal/console/methodologies; nothing here knows a methodology by name.
export interface InputField {
  name: string;
  scope: 'item' | 'leg';
  type: 'airport' | 'integer' | 'string' | 'enum' | 'date';
  label: string;
  required: boolean;
  options?: string[];
  min?: number;
  max?: number;
}
export interface ReleaseInfo {
  version: string;
  status: string;
  input_fields?: InputField[];
}
export interface MethodologyInfo {
  id: string;
  name: string;
  kind: 'internal' | 'external_provider';
  publisher: string;
  releases: ReleaseInfo[];
  input_fields?: InputField[];
}
export interface ItemForm {
  key: number;
  id: string;
  values: Record<string, string>;
  legs: Record<string, string>[];
}

// '' means "latest approved": the form then shows the newest approved release's inputs.
export function fieldsFor(m: MethodologyInfo, version: string): InputField[] {
  if (m.input_fields) return m.input_fields;
  const approved = m.releases.filter((r) => r.status === 'approved');
  const rel =
    m.releases.find((r) => r.version === version) ??
    approved[approved.length - 1];
  return rel?.input_fields ?? [];
}

const put = (out: Record<string, unknown>, f: InputField, raw: string) => {
  const v = raw.trim();
  if (!v) return;
  out[f.name] =
    f.type === 'integer'
      ? Number(v)
      : f.type === 'airport'
        ? v.toUpperCase()
        : v;
};

export function buildRequest(
  m: MethodologyInfo,
  version: string,
  items: ItemForm[],
  fields: InputField[],
  options: { carbon_unit: string; include_audit: boolean },
) {
  return {
    options,
    items: items.map((it) => {
      const out: Record<string, unknown> = {
        id: it.id || `item-${it.key}`,
        type: 'flight',
        methodology: version ? { id: m.id, version } : { id: m.id },
      };
      for (const f of fields.filter((x) => x.scope === 'item'))
        put(out, f, it.values[f.name] ?? '');
      out.legs = it.legs.map((leg) => {
        const o: Record<string, unknown> = {};
        for (const f of fields.filter((x) => x.scope === 'leg'))
          put(o, f, leg[f.name] ?? '');
        return o;
      });
      return out;
    }),
  };
}

// Client-side hints only; the API stays the judge and its errors are shown as returned.
export function missingRequired(
  items: ItemForm[],
  fields: InputField[],
): string[] {
  const out: string[] = [];
  items.forEach((it, i) => {
    for (const f of fields.filter((x) => x.required)) {
      if (f.scope === 'item' && !(it.values[f.name] ?? '').trim())
        out.push(`Item ${i + 1}: ${f.label} is required`);
      if (f.scope === 'leg')
        it.legs.forEach((l, j) => {
          if (!(l[f.name] ?? '').trim())
            out.push(`Item ${i + 1}, leg ${j + 1}: ${f.label} is required`);
        });
    }
  });
  return out;
}

export const toCurl = (origin: string, body: unknown) =>
  `curl -X POST ${origin}/v1/calculations \\\n  -H "Authorization: Bearer $API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(body).replace(/'/g, `'\\''`)}'`;
