import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AppModule } from '../../api/src/app.module.js';
import { CalculationsService } from '../../api/src/calculations/calculations.service.js';
import { MethodologiesController } from '../../api/src/methodologies/methodologies.controller.js';
import { buildMcpServer } from './server.js';

// Boots the same Nest application services as the REST API (no HTTP listener) and serves MCP on stdio.
const ctx = await NestFactory.createApplicationContext(AppModule, {
  logger: ['error'],
});
const calc = ctx.get(CalculationsService, { strict: false });
const methodologies = ctx.get(MethodologiesController, { strict: false });
await buildMcpServer(
  { calculate: (req) => calc.calculate(req) },
  methodologies,
).connect(new StdioServerTransport());
