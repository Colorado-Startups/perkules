import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_SURFACE_IDS,
  type AiSurfaceId,
  buildAllSurfaceConfigs,
  buildSurfaceConfig,
  isBlockedPrcOrDisallowedHost,
  isDisallowedAiClientName,
  validateSafeMcpEndpoint,
} from '../surfaces.ts';
import { handleSetupMessage } from '../setup-server.ts';

test('13+ AI Desktop packager emits valid ChatGPT/Codex, Grok Build, and stdio/HTTP configs', () => {
  const packages = buildAllSurfaceConfigs({
    endpointUrl: 'https://perks.example.org/mcp',
    serverName: 'perkules',
    title: 'Example Perks',
  });
  assert.equal(packages.length, 13);
  assert.deepEqual(
    packages.map((p) => p.id),
    [...AI_SURFACE_IDS]
  );

  const chatgpt = packages.find((p) => p.id === 'chatgpt')!;
  assert.ok(chatgpt.content.includes('[mcp_servers.perkules]'));
  assert.ok(chatgpt.content.includes('url = "https://perks.example.org/mcp"'));

  const grok = packages.find((p) => p.id === 'grok-build')!;
  const grokJson = JSON.parse(grok.content) as { mcpServers: { perkules: { transport: string; url: string } } };
  assert.equal(grokJson.mcpServers.perkules.transport, 'streamable-http');

  const claude = packages.find((p) => p.id === 'claude')!;
  const claudeJson = JSON.parse(claude.content) as { mcpServers: { perkules: { args: string[] } } };
  assert.deepEqual(claudeJson.mcpServers.perkules.args, ['mcp/setup-server.ts']);

  for (const pkg of packages) {
    if (pkg.format === 'json') {
      assert.doesNotThrow(() => JSON.parse(pkg.content));
    }
  }
});

test('endpoint guard blocks PRC-hosted domains, Bard, Meta AI, and private hosts', () => {
  for (const host of ['deepseek.com', 'qwen.aliyun.com', 'foo.cn', 'bard.google.com', 'meta.ai', '127.0.0.1']) {
    assert.equal(isBlockedPrcOrDisallowedHost(host), true, `expected blocked: ${host}`);
    assert.throws(() => validateSafeMcpEndpoint(`https://${host}/mcp`));
  }
  assert.equal(isDisallowedAiClientName('Bard'), true);
  assert.equal(isDisallowedAiClientName('Meta AI'), true);
  assert.equal(isDisallowedAiClientName('DeepSeek Chat'), true);
  assert.equal(isDisallowedAiClientName('ChatGPT / Codex'), false);
  assert.equal(isDisallowedAiClientName('Grok Build'), false);
});

test('OSS setup-server validates discovered perks fail-closed without store sidecar', () => {
  const bad = handleSetupMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'validate_discovered_perks',
      arguments: {
        perks: [
          {
            id: 'leaked-code',
            provider: 'Host',
            program: 'Credits',
            bucket: 'sponsor_exclusive',
            category: 'hosting',
            summary: 'Free hosting.',
            applyUrl: 'http://insecure.example.org/apply',
            sourceUrl: 'https://example.org/terms',
            redemptionCode: 'SECRET-123',
            checkedAt: '2026-12-12',
          },
        ],
      },
    },
  }) as { result: { isError: boolean; structuredContent: { valid: boolean; errors: string[] } } };

  assert.equal(bad.result.isError, true);
  assert.equal(bad.result.structuredContent.valid, false);
  assert.ok(bad.result.structuredContent.errors.some((e) => e.includes('applyUrl')));
  assert.ok(bad.result.structuredContent.errors.some((e) => e.includes('forbidden')));

  assert.throws(() => buildSurfaceConfig('bard' as AiSurfaceId), /Unsupported AI desktop surface/);

  const badSurface = handleSetupMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'export_client_bundles', arguments: { endpointUrl: 'https://perks.example.org/mcp', surface: 'bard' } },
  }) as { error: { code: number } };
  assert.equal(badSurface.error.code, -32602);

  const emptySurface = handleSetupMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'export_client_bundles', arguments: { endpointUrl: 'https://perks.example.org/mcp', surface: '' } },
  }) as { error: { code: number } };
  assert.equal(emptySurface.error.code, -32602);

  const goodBlueprint = handleSetupMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: {
      name: 'init_topic_blueprint',
      arguments: {
        slug: 'oss-hub',
        hubName: 'OSS Hub',
        topic: 'CI runners',
        buckets: [{ id: 'oss', label: 'Open Source', requires_membership: false }],
      },
    },
  }) as { result: { structuredContent: { savings_vault_tiers: Array<{ id: string }> } } };
  assert.equal(goodBlueprint.result.structuredContent.savings_vault_tiers.length, 4);

  const badBucket = handleSetupMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: {
      name: 'init_topic_blueprint',
      arguments: {
        slug: 'oss-hub',
        hubName: 'OSS Hub',
        topic: 'CI runners',
        buckets: [{ id: 'oss', label: 'Open Source' }],
      },
    },
  }) as { error: { code: number } };
  assert.equal(badBucket.error.code, -32602);

  const badDb = handleSetupMessage({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'prepare_d1_sync_plan', arguments: { databaseName: 'Invalid DB' } },
  }) as { error: { code: number } };
  assert.equal(badDb.error.code, -32602);
});
