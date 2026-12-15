#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Single-build packager generating verified config bundles for 13+ AI Desktop clients into dist/directories/.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafePublicUrl, buildZip } from '@colorado-startups/character-kit/pack';
import {
  AI_SURFACE_IDS,
  DEFAULT_MCP_URL,
  buildAllSurfaceConfigs,
  validateSafeMcpEndpoint,
  type SurfacePackage,
} from '../mcp/surfaces.ts';

const ROOT = path.dirname(path.dirname(path.resolve(fileURLToPath(import.meta.url))));
export const DEFAULT_OUT_DIR = path.join(ROOT, 'dist', 'directories');

export interface BundleBuildResult {
  readonly endpointUrl: string;
  readonly outDir: string;
  readonly packages: readonly SurfacePackage[];
}

export function writeClientBundles(options: {
  endpointUrl?: string;
  serverName?: string;
  title?: string;
  outDir?: string;
} = {}): BundleBuildResult {
  const outDir = path.resolve(options.outDir ?? DEFAULT_OUT_DIR);
  const endpointUrl = validateSafeMcpEndpoint(options.endpointUrl ?? DEFAULT_MCP_URL).href;
  assertSafePublicUrl(endpointUrl);
  const packages = buildAllSurfaceConfigs({
    endpointUrl,
    serverName: options.serverName,
    title: options.title,
  });
  fs.mkdirSync(outDir, { recursive: true });
  for (const pkg of packages) {
    fs.writeFileSync(path.join(outDir, pkg.filename), pkg.content, 'utf8');
  }
  const manifest = {
    schemaVersion: 1,
    endpointUrl,
    count: packages.length,
    clients: packages.map((p) => ({
      id: p.id,
      label: p.label,
      transport: p.transport,
      configPath: p.configPath,
      format: p.format,
      filename: p.filename,
    })),
  };
  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  fs.writeFileSync(path.join(outDir, 'manifest.json'), manifestJson, 'utf8');
  const zipBytes = buildZip([
    ...packages.map((p) => ({ path: p.filename, content: p.content })),
    { path: 'manifest.json', content: manifestJson },
  ]);
  fs.writeFileSync(path.join(outDir, 'perkules-mcp-clients.zip'), zipBytes);
  return { endpointUrl, outDir, packages };
}

export function runSelfTest(): void {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perkules-bundles-'));
  try {
    const res = writeClientBundles({
      endpointUrl: 'https://hub.example.org/mcp',
      serverName: 'perkules',
      title: 'Example Topic Perks',
      outDir: tmp,
    });
    assert.equal(res.packages.length, AI_SURFACE_IDS.length);
    assert.ok(res.packages.length >= 13);
    for (const pkg of res.packages) {
      const disk = fs.readFileSync(path.join(tmp, pkg.filename), 'utf8');
      assert.equal(disk, pkg.content);
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(tmp, 'manifest.json'), 'utf8')) as {
      count: number;
      endpointUrl: string;
    };
    assert.equal(manifest.count, AI_SURFACE_IDS.length);
    assert.equal(manifest.endpointUrl, 'https://hub.example.org/mcp');

    const zipBytes = fs.readFileSync(path.join(tmp, 'perkules-mcp-clients.zip'));
    assert.ok(zipBytes.length > 100);
    assert.equal(zipBytes.subarray(0, 4).toString('binary'), 'PK\x03\x04');
    assert.ok(zipBytes.includes('manifest.json'));

    const upperRes = writeClientBundles({ endpointUrl: 'HTTPS://hub.example.org/mcp', outDir: tmp });
    assert.equal(upperRes.endpointUrl, 'https://hub.example.org/mcp');

    assert.throws(() => writeClientBundles({ endpointUrl: 'https://bad.cn/mcp', outDir: tmp }), /Blocked/);
    assert.throws(() => writeClientBundles({ endpointUrl: 'https://bard.google.com/mcp', outDir: tmp }), /Blocked/);
    assert.throws(() => writeClientBundles({ endpointUrl: 'https://meta.ai/mcp', outDir: tmp }), /Blocked/);
    console.log('build-mcp-bundles.ts --self-test passed (8 assertions).');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    runSelfTest();
    return;
  }
  let endpointUrl: string | undefined;
  let outDir: string | undefined;
  let serverName: string | undefined;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--url' && args[i + 1]) {
      endpointUrl = args[i + 1];
      i += 1;
    } else if (args[i] === '--out-dir' && args[i + 1]) {
      outDir = args[i + 1];
      i += 1;
    } else if (args[i] === '--name' && args[i + 1]) {
      serverName = args[i + 1];
      i += 1;
    }
  }
  const res = writeClientBundles({ endpointUrl, outDir, serverName });
  console.log(`Wrote ${res.packages.length} AI Desktop config bundles to ${res.outDir}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
