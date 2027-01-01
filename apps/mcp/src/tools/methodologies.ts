import type { MethodologyPort } from '../contract.js';
import { ok, type ToolResult } from './calculate.js';

export function methodologiesTool(
  port: MethodologyPort,
  args: { activity_type?: string },
): ToolResult {
  return ok(port.list(args.activity_type));
}
