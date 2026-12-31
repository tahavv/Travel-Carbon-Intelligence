import { Controller, Get, Inject, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Airport } from '@travel-emissions/contracts';
import { ZodValidationPipe } from '../common/validation.js';
import type { AirportResolver } from './airport-resolver.js';

export const AIRPORTS = Symbol('AIRPORTS');

const SearchQuerySchema = z.object({
  q: z.string().min(2),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

@Controller('v1/airports')
export class AirportsController {
  constructor(@Inject(AIRPORTS) private readonly airports: AirportResolver) {}

  @Get('search')
  search(
    @Query(new ZodValidationPipe(SearchQuerySchema))
    query: z.infer<typeof SearchQuerySchema>,
  ): {
    reference_release: string;
    airports: Airport[];
  } {
    return {
      reference_release: this.airports.release?.release ?? 'none',
      airports: this.airports.search(query.q, query.limit),
    };
  }
}
