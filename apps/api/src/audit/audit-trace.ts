import type { ItemResult } from '@travel-emissions/contracts';
import type { RegistryRelease } from '@travel-emissions/methodology-sdk';

type Audit = NonNullable<ItemResult['audit']>;
type Factor = RegistryRelease['factors'][number];

// Collects factor references, their source evidence and the calculation steps of one item.
export class AuditTrace {
  private readonly factors = new Map<string, Record<string, unknown>>();
  private readonly sources: Record<string, unknown>[] = [];
  readonly steps: Record<string, unknown>[] = [];
  raw?: Record<string, unknown>;

  useFactor(f: Factor): void {
    if (this.factors.has(f.id)) return;
    this.factors.set(f.id, {
      id: f.id,
      value: f.value,
      unit: f.unit,
      conditions: f.conditions,
    });
    for (const e of f.evidence) this.sources.push({ factor_id: f.id, ...e });
  }

  step(s: Record<string, unknown>): void {
    this.steps.push(s);
  }

  build(): Audit {
    return {
      factor_references: [...this.factors.values()],
      source_references: this.sources,
      calculation_steps: this.steps,
      ...(this.raw ? { raw_distance: this.raw } : {}),
    };
  }
}
