import { describe, expect, it } from 'vitest';
import { createPool } from './db.js';

describe('createPool', () => {
  it('fails clearly when DATABASE_URL is missing', () => {
    expect(() => createPool('')).toThrow('DATABASE_URL is not set');
  });
});
