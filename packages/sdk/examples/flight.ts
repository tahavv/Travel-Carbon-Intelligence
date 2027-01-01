// Run: API_URL=http://localhost:3000 API_KEY=<key> pnpm --filter @travel-emissions/sdk exec tsx examples/flight.ts
import { ApiClientError, EmissionsClient } from '../src/index.js';

const client = new EmissionsClient({
  baseUrl: process.env.API_URL ?? 'http://localhost:3000',
  apiKey: process.env.API_KEY ?? '',
});

try {
  // The methodology is always explicit; there is no default and no fallback.
  const res = await client.createCalculation({
    items: [
      {
        id: 'trip-1',
        type: 'flight',
        methodology: { id: 'defra', version: '2026' },
        legs: [{ origin: 'CDG', destination: 'JFK' }],
        passengers: 1,
        cabin_class: 'economy',
      },
    ],
    options: { include_audit: true },
  });
  for (const item of res.items)
    console.log(item.id, item.status, item.emissions, item.error);
} catch (e) {
  // Request-level errors (bad envelope, bad key, rate limit) arrive as ApiClientError.
  if (e instanceof ApiClientError)
    console.error(e.status, e.error.code, e.error.message);
  else throw e;
}
