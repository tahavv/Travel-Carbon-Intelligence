/* global process, console, fetch */
// Compares one route across every methodology variant in a single API call and prints a table.
// usage: API_KEY=tci_... node scripts/compare.mjs CDG JFK [passengers] [--json]
// env:   API_URL (default http://localhost:3000). API_KEY not needed when the API runs with API_AUTH=off.
const [origin, destination, pax = '1'] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith('--'));
if (!origin || !destination) {
  console.error(
    'usage: node scripts/compare.mjs <ORIGIN> <DEST> [passengers] [--json]',
  );
  process.exit(1);
}
const passengers = Number(pax);
const legs = (extra = {}) => [{ origin, destination, ...extra }];
const variants = [
  ...['economy', 'premium_economy', 'business', 'first'].map((c) => ({
    label: `defra 2026 / ${c}`,
    item: { methodology: { id: 'defra' }, legs: legs(), cabin_class: c },
  })),
  ...['20-50', '51-100', '101-220', 'over-220'].map((b) => ({
    label: `ademe V23.6 / seats ${b}`,
    item: { methodology: { id: 'ademe' }, legs: legs({ seat_band: b }) },
  })),
];

const res = await fetch(
  `${process.env.API_URL ?? 'http://localhost:3000'}/v1/calculations`,
  {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(process.env.API_KEY
        ? { authorization: `Bearer ${process.env.API_KEY}` }
        : {}),
    },
    body: JSON.stringify({
      options: { carbon_unit: 'kg' },
      items: variants.map((v, i) => ({
        id: String(i),
        type: 'flight',
        passengers,
        ...v.item,
      })),
    }),
  },
);
const body = await res.json();
if (!res.ok) {
  console.error(res.status, JSON.stringify(body));
  process.exit(1);
}
const rows = body.items.map((it) => {
  const v = variants[Number(it.id)];
  const e = it.emissions;
  return {
    variant: v.label,
    status: it.status,
    kg: e ? +e.value.toFixed(2) : null,
    kg_per_passenger: e ? +(e.value / passengers).toFixed(2) : null,
    km: it.distance ? +it.distance.value.toFixed(1) : null,
    boundary: e
      ? `${e.gas_basis}/${e.lifecycle_scope}/non-CO2:${e.non_co2_included}`
      : it.error?.message,
  };
});
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 2));
else {
  console.log(`${origin} -> ${destination}, ${passengers} passenger(s)\n`);
  console.table(rows);
  console.log(
    'Boundaries differ between methodologies: compare as a range, never add them together.',
  );
}
