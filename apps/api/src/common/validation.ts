import { PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { ApiError } from './errors.js';

export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new ApiError(
      400,
      'INVALID_INPUT',
      'Request validation failed',
      result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    );
  }
}
