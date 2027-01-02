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

test('AI Desktop packager emits valid registry-backed configs, stdio/M365/Gemini/AnythingLLM shapes, and query URLs', () => {
  const packages = buildAllSurfaceConfigs({
    endpointUrl: 'https://perks.example.org/mcp',
    serverName: 'perkules',
    title: 'Example Perks',
  });
  assert.equal(packages.length, AI_SURFACE_IDS.length);
  assert.ok(packages.length >= 13);
  assert.deepEqual(
    packages.map((p) => p.id),
    [...AI_SURFACE_IDS]
  );

  const openai = packages.find((p) => p.id === 'openai')!;
  assert.ok(openai.content.includes('[mcp_servers.perkules]'));
  assert.ok(openai.content.includes('url = "https://perks.example.org/mcp"'));
  assert.equal(buildSurfaceConfig('chatgpt', { endpointUrl: 'https://perks.example.org/mcp' }).id, 'openai');

  const grok = packages.find((p) => p.id === 'grok')!;
  assert.equal(grok.format, 'toml');
  assert.ok(grok.content.includes('[mcp_servers.perkules]'));
  assert.ok(grok.content.includes('url = "https://perks.example.org/mcp"'));
  assert.equal(buildSurfaceConfig('grok-build', { endpointUrl: 'https://perks.example.org/mcp' }).id, 'grok');

  const claude = packages.find((p) => p.id === 'claude')!;
  assert.equal(claude.transport, 'stdio');
  assert.equal(claude.configPath, '~/Library/Application Support/Claude/claude_desktop_config.json');
  const claudeJson = JSON.parse(claude.content) as {
    mcpServers: { perkules: { command: string; args: string[] } };
  };
  assert.equal(claudeJson.mcpServers.perkules.command, 'npx');
  assert.deepEqual(claudeJson.mcpServers.perkules.args, ['-y', 'mcp-remote', 'https://perks.example.org/mcp']);

  const claudePkg = buildSurfaceConfig('claude', {
    endpointUrl: 'https://perks.example.org/mcp',
    stdioPackage: '@colorado-startups/perkules',
  });
  assert.equal(claudePkg.transport, 'stdio');
  const claudePkgJson = JSON.parse(claudePkg.content) as {
    mcpServers: { perkules: { command: string; args: string[] } };
  };
  assert.equal(claudePkgJson.mcpServers.perkules.command, 'npx');
  assert.deepEqual(claudePkgJson.mcpServers.perkules.args, ['-y', '@colorado-startups/perkules']);

  const m365 = packages.find((p) => p.id === 'm365-copilot')!;
  assert.equal(m365.configPath, 'appPackage/ai-plugin.json');
  assert.equal(m365.format, 'json');
  const m365Json = JSON.parse(m365.content) as {
    schema_version: string;
    runtimes: Array<{ type: string; auth: { type: string; reference_id?: string; client_secret?: string }; spec: { url: string } }>;
  };
  assert.equal(m365Json.schema_version, 'v2.4');
  assert.equal(m365Json.runtimes[0]?.type, 'RemoteMCPServer');
  assert.equal(m365Json.runtimes[0]?.auth.type, 'None');
  assert.equal(m365Json.runtimes[0]?.spec.url, 'https://perks.example.org/mcp');

  const m365Default = buildSurfaceConfig('m365-copilot');
  const m365DefaultJson = JSON.parse(m365Default.content) as {
    runtimes: Array<{ auth: { type: string; reference_id?: string; client_secret?: string }; spec: { url: string } }>;
  };
  assert.equal(m365DefaultJson.runtimes[0]?.spec.url, 'https://coloradostartups.org/mcp/perkules');
  assert.equal(m365DefaultJson.runtimes[0]?.auth.type, 'OAuthPluginVault');
  assert.equal(m365DefaultJson.runtimes[0]?.auth.reference_id, 'colorado-startups-oauth');
  assert.equal(m365DefaultJson.runtimes[0]?.auth.client_secret, undefined);

  const m365CustomRef = buildSurfaceConfig('m365-copilot', {
    endpointUrl: 'https://perks.example.org/mcp',
    m365AuthType: 'OAuthPluginVault',
    m365OAuthReferenceId: 'vault-ref-custom',
  });
  const m365CustomRefJson = JSON.parse(m365CustomRef.content) as {
    runtimes: Array<{ auth: { type: string; reference_id?: string; client_secret?: string } }>;
  };
  assert.equal(m365CustomRefJson.runtimes[0]?.auth.type, 'OAuthPluginVault');
  assert.equal(m365CustomRefJson.runtimes[0]?.auth.reference_id, 'vault-ref-custom');
  assert.equal(m365CustomRefJson.runtimes[0]?.auth.client_secret, undefined);

  const m365OverrideNone = buildSurfaceConfig('m365-copilot', {
    endpointUrl: 'https://coloradostartups.org/mcp/perkules',
    m365AuthType: 'None',
  });
  const m365OverrideNoneJson = JSON.parse(m365OverrideNone.content) as {
    runtimes: Array<{ auth: { type: string } }>;
  };
  assert.equal(m365OverrideNoneJson.runtimes[0]?.auth.type, 'None');

  const gemini = packages.find((p) => p.id === 'gemini')!;
  assert.equal(gemini.configPath, '~/.gemini/settings.json');
  const geminiJson = JSON.parse(gemini.content) as { mcpServers: { perkules: { httpUrl: string } } };
  assert.equal(geminiJson.mcpServers.perkules.httpUrl, 'https://perks.example.org/mcp');

  const anythingllm = packages.find((p) => p.id === 'anythingllm')!;
  assert.equal(anythingllm.configPath, 'plugins/anythingllm_mcp_servers.json');
  const anythingJson = JSON.parse(anythingllm.content) as {
    mcpServers: { perkules: { type: string; url: string } };
  };
  assert.equal(anythingJson.mcpServers.perkules.type, 'streamable');
  assert.equal(anythingJson.mcpServers.perkules.url, 'https://perks.example.org/mcp');

  const queryPackages = buildAllSurfaceConfigs({
    endpointUrl: 'https://perks.example.org/mcp?a=1&b=2',
    serverName: 'perkules',
  });
  for (const pkg of queryPackages) {
    assert.ok(pkg.content.includes('https://perks.example.org/mcp?a=1&b=2'));
    if (pkg.id === 'continue') {
      assert.match(pkg.content, /^mcpServers:\n  - name: "perkules"\n    type: streamable-http\n/);
    } else if (pkg.format === 'json' || pkg.format === 'portal') {
      assert.doesNotThrow(() => JSON.parse(pkg.content));
    }
  }

  for (const pkg of packages) {
    if (pkg.id === 'continue') {
      assert.match(pkg.content, /^mcpServers:\n  - name: "perkules"\n    type: streamable-http\n/);
    } else if (pkg.format === 'json' || pkg.format === 'portal') {
      assert.doesNotThrow(() => JSON.parse(pkg.content));
    }
  }
});

test('endpoint guard blocks PRC-hosted domains, Bard, Meta AI, and private hosts', () => {
  for (const host of [
    'deepseek.com',
    'qwen.aliyun.com',
    'foo.cn',
    'bcebos.com',
    'qcloud.com',
    'huaweicloud.com',
    'zhipuai.com',
    'gitee.com',
    'glm.example.org',
    'bard.google.com',
    'meta.ai',
    '127.0.0.1',
  ]) {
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
