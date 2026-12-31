import { describe, expect, it } from 'vitest';
import { parseAirportsCsv } from './airport-import.js';

// SYNTHETIC rows in the OurAirports column layout; not real airports.
const header =
  'id,ident,type,name,latitude_deg,longitude_deg,iso_country,iso_region,icao_code,iata_code';
const csv = (...rows: string[]) => [header, ...rows].join('\n');

describe('parseAirportsCsv', () => {
  it('imports rows with a code, marks closed ones, and skips rows without codes', () => {
    const r = parseAirportsCsv(
      csv(
        '1,AAAA,large_airport,Alpha Field,10.5,-20.25,XX,XX-A,AAAA,AAA',
        '2,BBBB,closed,Beta Strip,-5,5,XX,XX-B,BBBB,',
        '3,CCCC,heliport,No Code Pad,1,1,XX,XX-C,,',
      ),
    );
    expect(r.problems).toEqual([]);
    expect(r.airports).toEqual([
      {
        iata: 'AAA',
        icao: 'AAAA',
        name: 'Alpha Field',
        latitude: 10.5,
        longitude: -20.25,
        country: 'XX',
        region: 'XX-A',
        status: 'active',
      },
      {
        iata: null,
        icao: 'BBBB',
        name: 'Beta Strip',
        latitude: -5,
        longitude: 5,
        country: 'XX',
        region: 'XX-B',
        status: 'closed',
      },
    ]);
  });

  it.each([
    [
      'latitude out of range',
      '1,A,large_airport,N,91,0,XX,XX-A,AAAA,AAA',
      /latitude/,
    ],
    [
      'longitude out of range',
      '1,A,large_airport,N,0,181,XX,XX-A,AAAA,AAA',
      /longitude/,
    ],
    [
      'missing coordinates',
      '1,A,large_airport,N,,,XX,XX-A,AAAA,AAA',
      /latitude/,
    ],
    ['malformed IATA', '1,A,large_airport,N,0,0,XX,XX-A,AAAA,A1', /iata/],
    ['malformed ICAO', '1,A,large_airport,N,0,0,XX,XX-A,AB,AAA', /icao/],
    ['missing name', '1,A,large_airport,,0,0,XX,XX-A,AAAA,AAA', /name/],
  ])('reports %s and does not import the row', (_n, row, pattern) => {
    const r = parseAirportsCsv(csv(row));
    expect(r.airports).toEqual([]);
    expect(r.problems.join('\n')).toMatch(pattern);
  });

  it('reports duplicate codes', () => {
    const r = parseAirportsCsv(
      csv(
        '1,A,large_airport,One,0,0,XX,XX-A,AAAA,AAA',
        '2,B,large_airport,Two,1,1,XX,XX-A,BBBB,AAA',
      ),
    );
    expect(r.problems.join('\n')).toMatch(/duplicate IATA AAA/);
  });

  it('gives a stable checksum of the file content', () => {
    const text = csv('1,A,large_airport,One,0,0,XX,XX-A,AAAA,AAA');
    expect(parseAirportsCsv(text).checksum).toBe(
      parseAirportsCsv(Buffer.from(text)).checksum,
    );
    expect(parseAirportsCsv(text + '\n').checksum).not.toBe(
      parseAirportsCsv(text).checksum,
    );
  });
});
