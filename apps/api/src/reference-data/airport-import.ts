import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { AirportSchema, type Airport } from '@travel-emissions/contracts';

export interface ImportResult {
  airports: Airport[];
  problems: string[];
  checksum: string;
}

type Row = Record<string, string>;

// Only rows with an IATA or ICAO code are imported. Rows are never repaired: anything malformed
// is reported as a problem and the caller decides (the CLI refuses to load).
export function parseAirportsCsv(csv: Buffer | string): ImportResult {
  const checksum = createHash('sha256').update(csv).digest('hex');
  const rows = parse(csv, {
    columns: true,
    skip_empty_lines: true,
    bom: true,
  }) as Row[];
  const airports: Airport[] = [];
  const problems: string[] = [];
  const seen = {
    iata: new Map<string, string>(),
    icao: new Map<string, string>(),
  };

  for (const row of rows) {
    const iata = row.iata_code?.trim() || null;
    const icao = row.icao_code?.trim() || null;
    if (!iata && !icao) continue;
    const where = `row ${row.id ?? '?'} (${row.ident ?? '?'})`;
    const candidate = {
      iata,
      icao,
      name: row.name?.trim() ?? '',
      latitude: row.latitude_deg === '' ? NaN : Number(row.latitude_deg),
      longitude: row.longitude_deg === '' ? NaN : Number(row.longitude_deg),
      country: row.iso_country?.trim() || null,
      region: row.iso_region?.trim() || null,
      status: row.type === 'closed' ? 'closed' : 'active',
    };
    const parsed = AirportSchema.safeParse(candidate);
    if (!parsed.success) {
      problems.push(
        `${where}: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`,
      );
      continue;
    }
    for (const kind of ['iata', 'icao'] as const) {
      const code = parsed.data[kind];
      if (!code) continue;
      const first = seen[kind].get(code);
      if (first)
        problems.push(
          `${where}: duplicate ${kind.toUpperCase()} ${code} (also ${first})`,
        );
      else seen[kind].set(code, where);
    }
    airports.push(parsed.data);
  }
  return { airports, problems, checksum };
}
