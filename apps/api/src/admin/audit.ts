import type pg from 'pg';

export type AuditAction =
  | 'source.upload'
  | 'run.start'
  | 'run.cancel'
  | 'run.retry'
  | 'run.rerun'
  | 'value.decide'
  | 'release.decide'
  | 'release.publish'
  | 'setting.change'
  | 'admin.login';

// Takes the caller's client so the audit row commits or rolls back with the change it records.
export async function writeAudit(
  client: Pick<pg.Pool, 'query'>,
  actor: string,
  action: AuditAction,
  objectType: string,
  objectId: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  await client.query(
    'INSERT INTO admin_audit_log (actor, action, object_type, object_id, details) VALUES ($1,$2,$3,$4,$5)',
    [actor, action, objectType, objectId, JSON.stringify(details)],
  );
}
