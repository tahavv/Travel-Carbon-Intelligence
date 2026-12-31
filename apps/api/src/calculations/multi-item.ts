import { parseItem, type ItemResult } from '@travel-emissions/contracts';
import type { MassUnit } from '../common/units.js';
import type { DispatcherService } from '../methodologies/dispatcher.service.js';

// Items are independent: one bad item never changes another's result and stays visible as
// failed/unsupported in the response (decision A1).
export async function runItems(
  raw: unknown[],
  dispatcher: DispatcherService,
  unit: MassUnit,
): Promise<ItemResult[]> {
  return Promise.all(
    raw.map(async (r, index) => {
      const parsed = parseItem(r);
      if (parsed.ok) return dispatcher.calculateAsync(parsed.item, unit);
      const o =
        typeof r === 'object' && r !== null
          ? (r as Record<string, unknown>)
          : {};
      return {
        id: typeof o.id === 'string' ? o.id : `item-${index}`,
        type: typeof o.type === 'string' ? o.type : 'unknown',
        status:
          parsed.error.code === 'UNKNOWN_ACTIVITY_TYPE'
            ? 'unsupported'
            : 'failed',
        error: { code: parsed.error.code, message: parsed.error.message },
        warnings: [],
        assumptions: [],
      };
    }),
  );
}
