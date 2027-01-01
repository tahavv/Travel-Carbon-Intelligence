import type { FlightItem } from '@travel-emissions/contracts';

export type ProviderOutcome =
  | {
      ok: true;
      emissionsGrams: number;
      providerVersion: string;
      boundaries: {
        gas_basis: 'CO2e';
        lifecycle_scope: 'WTW';
        non_co2_included: boolean;
      };
      attribution: string;
      warnings: string[];
      raw: Record<string, unknown>;
    }
  // invalid: our input is wrong. unsupported: provider has no estimate. unavailable: provider down.
  | {
      ok: false;
      kind: 'invalid' | 'unsupported' | 'unavailable';
      message: string;
    };

// An external methodology provider. It computes the number itself; we never mix it with registry data.
export interface ProviderAdapter {
  readonly methodologyId: string;
  readonly providerKey: string;
  readonly name: string;
  readonly publisher: string;
  // Inputs this provider needs/accepts and the allowed values it narrows, for form descriptors.
  readonly inputs: { required: string[]; optional: string[] };
  readonly inputOptions?: Record<string, readonly string[]>;
  calculate(item: FlightItem): Promise<ProviderOutcome>;
}

export const PROVIDERS = Symbol('PROVIDERS');
