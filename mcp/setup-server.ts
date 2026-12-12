#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Open-source local Perkules Setup Stdio MCP server (zero store sidecar).
// Guides AI Desktop clients through pure topic-first blueprint setup, first-party perk validation,
// and 13+ AI Desktop configuration generation.

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DISCLOSURE, SUPPORTED_PROTOCOL_VERSIONS, negotiateProtocolVersion } from './core.ts';
import { AI_SURFACE_IDS, buildAllSurfaceConfigs, buildSurfaceConfig, type AiSurfaceId } from './surfaces.ts';
import { SLUG_RE, validatePerkCatalog } from '../scripts/discover_verify.ts';

export const SETUP_TOOLS = [
  {
    name: 'init_topic_blueprint',
    title: 'Initialize Topic Blueprint',
    description:
      'Generate a pure topic-first blueprints/perkules.yaml payload for any custom community topic without hardcoded starter packs.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      required: ['slug', 'hubName', 'topic'],
      properties: {
        slug: { type: 'string', description: 'Lowercase hub slug.' },
        hubName: { type: 'string', description: 'Community display name.' },
        topic: { type: 'string', description: 'Custom discovery topic entered by the hub builder.' },
        vaultMode: { type: 'string', enum: ['dollar', 'count'] },
        buckets: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'label'],
            properties: { id: { type: 'string' }, label: { type: 'string' } },
          },
        },
        categories: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'label'],
            properties: { id: { type: 'string' }, label: { type: 'string' } },
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'validate_discovered_perks',
    title: 'Validate Discovered Perks',
    description:
      'Validate AI-discovered perk JSON rows against fail-closed https:// URL, checkedAt YYYY-MM-DD, slug, zero-dash, and zero-code rules.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      required: ['perks'],
      properties: {
        perks: { type: 'array', items: { type: 'object' } },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'export_client_bundles',
    title: 'Export AI Desktop Bundles',
    description: 'Generate verified MCP client config files for all 13+ AI Desktop clients targeting a safe https:// /mcp URL.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      required: ['endpointUrl'],
      properties: {
        endpointUrl: { type: 'string' },
        surface: { type: 'string', enum: [...AI_SURFACE_IDS] },
        serverName: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'prepare_d1_sync_plan',
    title: 'Prepare Cardless D1 Sync Plan',
    description: 'Return non-secret commands for cardless Cloudflare Workers + D1 provisioning and HMAC-SHA256 sync.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      required: ['databaseName'],
      properties: {
        databaseName: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
] as const;

export function handleSetupMessage(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const msg = raw as Record<string, unknown>;
  const method = typeof msg.method === 'string' ? msg.method : '';
  if (!method) return { jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
  if (!('id' in msg) || method.startsWith('notifications/')) return null;

  const id = msg.id ?? null;
  const params = (msg.params && typeof msg.params === 'object' && !Array.isArray(msg.params)
    ? msg.params
    : {}) as Record<string, unknown>;

  if (method === 'initialize') {
    const proto = negotiateProtocolVersion(params.protocolVersion);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: proto,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'perkules-setup', title: 'Perkules OSS Setup MCP', version: '0.2.0' },
        instructions: DISCLOSURE,
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: SETUP_TOOLS } };

  if (method === 'tools/call') {
    const name = typeof params.name === 'string' ? params.name : '';
    const args = (params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
      ? params.arguments
      : {}) as Record<string, unknown>;

    if (name === 'init_topic_blueprint') {
      const slug = typeof args.slug === 'string' ? args.slug.trim() : '';
      const hubName = typeof args.hubName === 'string' ? args.hubName.trim() : '';
      const topic = typeof args.topic === 'string' ? args.topic.trim() : '';
      if (!SLUG_RE.test(slug) || !hubName || !topic) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: 'valid lowercase slug, hubName, and topic are required' } };
      }
      const vaultMode = args.vaultMode === 'count' ? 'count' : 'dollar';
      const buckets = Array.isArray(args.buckets) ? args.buckets : [];
      const categories = Array.isArray(args.categories) ? args.categories : [];
      const blueprint = {
        version: 1,
        hub: {
          slug,
          name: hubName,
          topic,
          co_brand_line: 'Powered by Perkules on Cloudflare Free Edge',
          vault_mode: vaultMode,
          stale_after_days: 30,
        },
        buckets,
        categories,
        member_gating: {
          modes: ['open', 'email_domain', 'passcode'],
          default_mode: 'email_domain',
          never_expose_redemption_codes_in_mcp: true,
        },
      };
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(blueprint, null, 2) }],
          structuredContent: blueprint,
        },
      };
    }

    if (name === 'validate_discovered_perks') {
      const errors = validatePerkCatalog(args.perks);
      const payload = { valid: errors.length === 0, errorCount: errors.length, errors };
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
          isError: errors.length > 0,
        },
      };
    }

    if (name === 'export_client_bundles') {
      try {
        const endpointUrl = typeof args.endpointUrl === 'string' ? args.endpointUrl : '';
        const serverName = typeof args.serverName === 'string' ? args.serverName : 'perkules';
        const packages = args.surface
          ? [buildSurfaceConfig(args.surface as AiSurfaceId, { endpointUrl, serverName })]
          : buildAllSurfaceConfigs({ endpointUrl, serverName });
        const payload = { count: packages.length, packages };
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
            structuredContent: payload,
          },
        };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: err instanceof Error ? err.message : String(err) },
        };
      }
    }

    if (name === 'prepare_d1_sync_plan') {
      const dbName = typeof args.databaseName === 'string' && SLUG_RE.test(args.databaseName) ? args.databaseName : 'perkules-db';
      const plan = {
        cardlessFreeTier: true,
        steps: [
          `npx wrangler d1 create ${dbName}`,
          `npx wrangler d1 migrations apply ${dbName} --remote`,
          'npx wrangler deploy',
          'npx wrangler secret put SYNC_WEBHOOK_SECRET',
        ],
      };
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(plan, null, 2) }],
          structuredContent: plan,
        },
      };
    }

    return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${name}` } };
  }

  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
}

export function processSetupLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    let resp: Record<string, unknown> | null;
    try {
      resp = handleSetupMessage(JSON.parse(trimmed));
    } catch (err) {
      resp = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: `Parse error: ${err instanceof Error ? err.message : String(err)}` },
      };
    }
    if (resp !== null) out.push(JSON.stringify(resp));
  }
  return out;
}

export async function runSelfTest(): Promise<void> {
  const init = handleSetupMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18' },
  }) as { result: { protocolVersion: string } };
  assert.equal((SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(init.result.protocolVersion), true);

  const bp = handleSetupMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: {
      name: 'init_topic_blueprint',
      arguments: { slug: 'oss-maintainers', hubName: 'OSS Hub', topic: 'open source CI grants', vaultMode: 'count' },
    },
  }) as { result: { structuredContent: { hub: { topic: string; vault_mode: string }; buckets: unknown[] } } };
  assert.equal(bp.result.structuredContent.hub.topic, 'open source CI grants');
  assert.equal(bp.result.structuredContent.hub.vault_mode, 'count');
  assert.deepEqual(bp.result.structuredContent.buckets, []);

  const bundles = handleSetupMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'export_client_bundles', arguments: { endpointUrl: 'https://perks.example.org/mcp' } },
  }) as { result: { structuredContent: { count: number } } };
  assert.equal(bundles.result.structuredContent.count, 13);

  const blocked = handleSetupMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'export_client_bundles', arguments: { endpointUrl: 'https://mcp.deepseek.com/mcp' } },
  }) as { error: { code: number } };
  assert.equal(blocked.error.code, -32602);
  console.log('setup-server.ts --self-test passed (4 assertions).');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    await runSelfTest();
    return;
  }
  let buf = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    buf += String(chunk);
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const encoded of processSetupLines(lines)) {
      process.stdout.write(`${encoded}\n`);
    }
  }
  if (buf.trim()) {
    for (const encoded of processSetupLines([buf])) {
      process.stdout.write(`${encoded}\n`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  void main();
}
