import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../../api/src/app.js';
import { AppModule } from '../../api/src/app.module.js';
import { CalculationsService } from '../../api/src/calculations/calculations.service.js';
import { MethodologiesController } from '../../api/src/methodologies/methodologies.controller.js';
import { AirportResolver } from '../../api/src/reference-data/airport-resolver.js';
import { AIRPORTS } from '../../api/src/reference-data/airports.controller.js';
import { golden } from '../../api/test/helpers.js';
import { TOOL_NAMES } from '../src/contract.js';
import { buildMcpServer } from '../src/server.js';

const g = golden('defra');
const flight = (id: string, extra = {}) => ({
  id,
  type: 'flight',
  methodology: { id: 'defra', version: '2026' },
  legs: [{ origin: 'AAA', destination: 'BBB' }],
  passengers: 1,
  cabin_class: 'economy',
  ...extra,
});

describe('MCP adapter vs REST (S13)', () => {
  let app: INestApplication;
  let client: Client;
  const rest = (body: object) =>
    request(app.getHttpServer()).post('/v1/calculations').send(body);
  const mcp = async (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args });
  // calculation_id is a fresh uuid per call; everything else must be identical.
  const strip = (r: { calculation_id?: string }) => {
    const { calculation_id: _id, ...rest } = r;
    return rest;
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AIRPORTS)
      .useValue(
        new AirportResolver(g.airports, {
          id: 'f',
          release: 'f',
          checksum: 'f',
        }),
      )
      .compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    const calc = app.get(CalculationsService);
    const server = buildMcpServer(
      { calculate: (r) => calc.calculate(r) },
      app.get(MethodologiesController),
    );
    const [a, b] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'test', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
  });
  afterAll(async () => {
    await client.close();
    await app.close();
  });

  it('discovers both tools', async () => {
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(
      [TOOL_NAMES.calculate, TOOL_NAMES.methodologies].sort(),
    );
  });

  it('calculation result is identical to REST, including audit', async () => {
    const body = {
      items: [flight('a'), flight('b', { passengers: 2 })],
      options: { include_audit: true },
    };
    const r = await rest(body);
    const m = await mcp(TOOL_NAMES.calculate, body);
    expect(m.isError).toBeFalsy();
    expect(strip(m.structuredContent as never)).toEqual(strip(r.body));
    expect(r.body.items[0].status).toBe('success');
  });

  it('missing methodology is a per-item INVALID_INPUT, like REST; other items still calculate', async () => {
    const { methodology: _m, ...noMethod } = flight('x');
    const body = { items: [noMethod, flight('ok')] };
    const r = await rest(body);
    const m = (await mcp(TOOL_NAMES.calculate, body)).structuredContent as {
      items: { status: string; error?: { code: string } }[];
    };
    expect(m.items[0].status).toBe('failed');
    expect(m.items[0].error?.code).toBe('INVALID_INPUT');
    expect(m.items[1].status).toBe('success');
    expect(strip(m as never)).toEqual(strip(r.body));
  });

  it('unknown methodology returns no number, same as REST', async () => {
    const body = { items: [flight('u', { methodology: { id: 'nope' } })] };
    const r = await rest(body);
    const m = (await mcp(TOOL_NAMES.calculate, body)).structuredContent as {
      items: { emissions?: unknown; error?: { code: string } }[];
    };
    expect(m.items[0].emissions).toBeUndefined();
    expect(m.items[0].error?.code).toBe('UNKNOWN_METHODOLOGY');
    expect(strip(m as never)).toEqual(strip(r.body));
  });

  it('invalid envelope (no items) is rejected, as REST answers 400', async () => {
    expect((await rest({})).status).toBe(400);
    const m = await mcp(TOOL_NAMES.calculate, {});
    expect(m.isError).toBe(true);
  });

  it('methodology discovery equals GET /v1/methodologies', async () => {
    const r = await request(app.getHttpServer()).get('/v1/methodologies');
    const m = await mcp(TOOL_NAMES.methodologies, {});
    expect(m.structuredContent).toEqual(r.body);
    expect(r.body.methodologies.map((x: { id: string }) => x.id)).toContain(
      'defra',
    );
  });
});
