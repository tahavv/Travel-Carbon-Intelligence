import type { ActivityCalculator } from '../calculator.interface.js';
import { ademeCalculator } from './flight/ademe/calculator.js';
import { defraCalculator } from './flight/defra/calculator.js';

export const CALCULATORS: ActivityCalculator[] = [
  defraCalculator,
  ademeCalculator,
];
