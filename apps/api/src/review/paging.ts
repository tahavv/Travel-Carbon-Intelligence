import { z } from 'zod';
import { ApiError } from '../common/errors.js';

export const uuidParam = (id: string) => {
  if (!z.uuid().safeParse(id).success)
    throw new ApiError(400, 'INVALID_INPUT', 'id must be a uuid');
  return id;
};

export interface Cursor {
  t: string;
  id: string;
}

// limit 1..200 (default 50) and an opaque cursor (base64url of { t, id }).
export function paging(q: Record<string, string | undefined>) {
  const limit = q.limit === undefined ? 50 : Number(q.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200)
    throw new ApiError(400, 'INVALID_INPUT', 'limit must be 1 to 200');
  let cursor: Cursor | undefined;
  if (q.cursor) {
    try {
      cursor = JSON.parse(Buffer.from(q.cursor, 'base64url').toString());
      if (
        !cursor ||
        typeof cursor.t !== 'string' ||
        !(z.uuid().safeParse(cursor.id).success || /^\d+$/.test(cursor.id))
      )
        throw new Error();
    } catch {
      throw new ApiError(400, 'INVALID_INPUT', 'cursor is not valid');
    }
  }
  return { limit, cursor };
}

// Rows fetched with limit + 1: the extra row only signals a next page. Each row carries `_t`, the sort
// timestamp as text (full microsecond precision, which a JS Date would lose); it is stripped from items.
export function pageOf<T extends { id: string; _t: string }>(
  rows: T[],
  limit: number,
) {
  const last = rows.length > limit ? rows[limit - 1] : undefined;
  return {
    items: rows.slice(0, limit).map(({ _t: _drop, ...r }) => r),
    next_cursor: last
      ? Buffer.from(JSON.stringify({ t: last._t, id: last.id })).toString(
          'base64url',
        )
      : null,
  };
}
