import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CALCULATE_DESCRIPTION,
  METHODOLOGIES_DESCRIPTION,
  TOOL_NAMES,
  calculateInput,
  methodologiesInput,
  type CalculationPort,
  type MethodologyPort,
} from './contract.js';
import { calculateTool } from './tools/calculate.js';
import { methodologiesTool } from './tools/methodologies.js';

export function buildMcpServer(
  calc: CalculationPort,
  methodologies: MethodologyPort,
): McpServer {
  const server = new McpServer({ name: 'travel-emissions', version: '0.0.0' });
  server.registerTool(
    TOOL_NAMES.calculate,
    { description: CALCULATE_DESCRIPTION, inputSchema: calculateInput },
    (args) => calculateTool(calc, args),
  );
  server.registerTool(
    TOOL_NAMES.methodologies,
    { description: METHODOLOGIES_DESCRIPTION, inputSchema: methodologiesInput },
    (args) => methodologiesTool(methodologies, args),
  );
  return server;
}
