import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AirportInput } from '../components/AirportInput';
import {
  buildRequest,
  fieldsFor,
  missingRequired,
  toCurl,
  type MethodologyInfo,
} from '../calc';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ademe: MethodologyInfo = {
  id: 'ademe',
  name: 'ADEME',
  kind: 'internal',
  publisher: 'ADEME',
  releases: [
    {
      version: 'V23.6',
      status: 'approved',
      input_fields: [
        {
          name: 'origin',
          scope: 'leg',
          type: 'airport',
          label: 'Origin',
          required: true,
        },
        {
          name: 'seat_band',
          scope: 'leg',
          type: 'enum',
          label: 'Seat band',
          required: true,
          options: ['101-220'],
        },
        {
          name: 'passengers',
          scope: 'item',
          type: 'integer',
          label: 'Passengers',
          required: true,
          min: 1,
        },
        {
          name: 'travel_date',
          scope: 'item',
          type: 'date',
          label: 'Travel date',
          required: false,
        },
      ],
    },
  ],
};

describe('request building', () => {
  const fields = fieldsFor(ademe, '');
  it('uses the newest approved release fields and sends only declared inputs', () => {
    expect(fields.map((f) => f.name)).toContain('seat_band');
    const body = buildRequest(
      ademe,
      '',
      [
        {
          key: 1,
          id: '',
          values: { passengers: '2', junk: 'x' },
          legs: [{ origin: 'cdg', seat_band: '101-220', nope: '1' }],
        },
      ],
      fields,
      { carbon_unit: 'kg', include_audit: true },
    );
    expect(body.items[0]).toEqual({
      id: 'item-1',
      type: 'flight',
      methodology: { id: 'ademe' },
      passengers: 2,
      legs: [{ origin: 'CDG', seat_band: '101-220' }],
    });
  });
  it('pins the version when chosen and reports missing required inputs', () => {
    const it = [{ key: 1, id: 'a', values: {}, legs: [{}] }];
    expect(
      buildRequest(ademe, 'V23.6', it, fields, {
        carbon_unit: 'g',
        include_audit: false,
      }).items[0].methodology,
    ).toEqual({ id: 'ademe', version: 'V23.6' });
    expect(missingRequired(it, fields)).toEqual([
      'Item 1, leg 1: Origin is required',
      'Item 1, leg 1: Seat band is required',
      'Item 1: Passengers is required',
    ]);
  });
  it('builds a curl that echoes the request', () => {
    expect(toCurl('http://x', { a: "it's" })).toContain(`'{"a":"it'\\''s"}'`);
  });
});

describe('AirportInput', () => {
  it('debounces the search, lists IATA/name/country and selects with the keyboard', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          airports: [
            {
              iata: 'CDG',
              icao: 'LFPG',
              name: 'Charles de Gaulle',
              country: 'FR',
              region: 'Île-de-France',
            },
            {
              iata: 'ORY',
              icao: 'LFPO',
              name: 'Orly',
              country: 'FR',
              region: 'Île-de-France',
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const onChange = vi.fn();
    render(
      <AirportInput
        label="Origin"
        value=""
        onChange={onChange}
        debounceMs={10}
      />,
    );
    const box = screen.getByRole('combobox', { name: /Origin/ });
    box.focus();
    fireEvent.change(box, { target: { value: 'par' } });
    fireEvent.change(box, { target: { value: 'pari' } });
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Charles de Gaulle')).toBeTruthy();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('ORY');
    expect((box as HTMLInputElement).value).toBe('ORY');
  });
});
