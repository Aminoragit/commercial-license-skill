import readline from 'node:readline';
import path from 'node:path';
import fs from 'node:fs';
import { validateAllowedLicenses } from './license-policy.mjs';
import { scanProject, CLI_VERSION } from './scan.mjs';
import { recommendAlternatives } from './registry.mjs';
import { isWithinDirectory } from './utils.mjs';

const CLI_VERSION_FALLBACK = CLI_VERSION;
const SERVER_INFO = { name: 'commercial-license-skill', version: CLI_VERSION_FALLBACK };

const ALLOW_ROOTS = [path.resolve(process.cwd())];
for (let i = 0; i < process.argv.length; i++) {
  if (process.argv[i] === '--allow-root' && process.argv[i + 1]) {
    ALLOW_ROOTS.push(path.resolve(process.argv[i + 1]));
  }
}

function isPathAllowed(targetPath) {
  const resolvedTarget = fs.realpathSync(path.resolve(targetPath));

  return ALLOW_ROOTS.some(allowedRoot => isWithinDirectory(fs.realpathSync(allowedRoot), resolvedTarget));
}

const TOOLS = [
  {
    name: 'scan_project_licenses',
    description: 'Scan a local software project and return conservative commercial-safe license triage with notices and curated replacement candidates.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Local project directory. Defaults to current working directory.' },
        sbom: { type: 'string', description: 'Optional CycloneDX JSON inventory within the project directory.' },
        exceptionEvidence: { type: 'string', description: 'Optional exception evidence manifest within the project directory.' },
        includeDev: { type: 'boolean', description: 'Include development-only dependencies.' },
        noSnippets: { type: 'boolean', description: 'Redact source snippets from the report.' },
        allowedLicenses: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'Explicit accepted license identifiers.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'recommend_permissive_alternatives',
    description: 'Return curated and optionally npm-registry-discovered permissive-license replacement candidates. Candidates still require repository-license and API-fit verification.',
    inputSchema: {
      type: 'object',
      required: ['packageName'],
      properties: {
        packageName: { type: 'string' },
        query: { type: 'string', description: 'Capability keywords for npm discovery.' },
        allowedLicenses: { type: 'array', minItems: 1, items: { type: 'string' } },
        online: { type: 'boolean', description: 'Discover replacements on npm and enrich candidates with public registry and GitHub metadata.' },
        size: { type: 'integer', minimum: 1, maximum: 30 }
      },
      additionalProperties: false
    }
  }
];

function result(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

function validateArguments(tool, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'Tool arguments must be an object';
  for (const key of tool.inputSchema.required ?? []) if (args[key] === undefined) return `Missing required argument: ${key}`;
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(tool.inputSchema.properties, key)) return `Unknown argument: ${key}`;
    const spec = tool.inputSchema.properties[key];
    if (spec.type === 'integer') {
      if (!Number.isInteger(value) || value < spec.minimum || value > spec.maximum) return `Invalid integer: ${key}`;
    } else if (spec.type === 'array') {
      try { validateAllowedLicenses(value); } catch (error) { return error.message; }
    } else if (typeof value !== spec.type || (spec.type === 'string' && !value.trim())) return `Invalid ${spec.type}: ${key}`;
  }
  return null;
}

export async function handleMcpRequest(message) {
  const { id, method, params = {} } = message;
  if (method === 'initialize') {
    return { jsonrpc: '2.0', id, result: { protocolVersion: params.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: SERVER_INFO } };
  }
  if (method === 'notifications/initialized') return null;
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    const name = params.name;
    const args = params.arguments ?? {};
    const tool = TOOLS.find(tool => tool.name === name);
    if (tool) {
      const invalid = validateArguments(tool, args);
      if (invalid) return { jsonrpc: '2.0', id, error: { code: -32602, message: invalid } };
    }
    if (name === 'scan_project_licenses') {
      const targetPath = args.path ?? '.';
      if (!isPathAllowed(targetPath)) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: `Access denied. Target path '${targetPath}' is outside allowed roots.` } };
      }

      try {
        const report = scanProject(targetPath, { sbom: args.sbom, exceptionEvidence: args.exceptionEvidence, includeDev: args.includeDev, noSnippets: args.noSnippets, allowedLicenses: args.allowedLicenses });

        return { jsonrpc: '2.0', id, result: result(report) };
      } catch (error) {
        return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: error.message }] } };
      }
    }
    if (name === 'recommend_permissive_alternatives') {
      const alternatives = await recommendAlternatives(args.packageName, args);
      return { jsonrpc: '2.0', id, result: result({ packageName: args.packageName, ...alternatives }) };
    }
    return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${name}` } };
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
}

export async function runMcpServer() {
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    let message;
    try { message = JSON.parse(line); }
    catch (error) {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: `Parse error: ${error?.message ?? error}` } })}\n`);
      continue;
    }
    try {
      const response = await handleMcpRequest(message);
      if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
    } catch (error) {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id ?? null, error: { code: -32603, message: error?.message ?? String(error) } })}\n`);
    }
  }
}

