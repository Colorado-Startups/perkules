#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Zero-dependency desktop webview builder: strips TypeScript from desktop/src/*.ts
// and emits runnable ESM desktop/ui/{index.html,styles.css,quests.js,ui.js} for Tauri.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(path.resolve(fileURLToPath(import.meta.url))));
export const DEFAULT_SRC_DIR = path.join(ROOT, 'desktop', 'src');
export const DEFAULT_OUT_DIR = path.join(ROOT, 'desktop', 'ui');

export interface DesktopBuildResult {
  readonly srcDir: string;
  readonly outDir: string;
  readonly files: readonly string[];
}

function transpileDesktopModule(tsSource: string): string {
  const js = stripTypeScriptTypes(tsSource, { mode: 'strip' });
  return js.replace(/(from\s+['"][^'"]+)\.ts(['"])/g, '$1.js$2');
}

export function buildDesktopUi(options: { srcDir?: string; outDir?: string } = {}): DesktopBuildResult {
  const srcDir = path.resolve(options.srcDir ?? DEFAULT_SRC_DIR);
  const outDir = path.resolve(options.outDir ?? DEFAULT_OUT_DIR);
  fs.mkdirSync(outDir, { recursive: true });

  const emitted: string[] = [];
  for (const name of ['index.html', 'styles.css']) {
    fs.copyFileSync(path.join(srcDir, name), path.join(outDir, name));
    emitted.push(name);
  }
  for (const tsName of ['quests.ts', 'ui.ts']) {
    const raw = fs.readFileSync(path.join(srcDir, tsName), 'utf8');
    const jsName = tsName.replace(/\.ts$/, '.js');
    fs.writeFileSync(path.join(outDir, jsName), transpileDesktopModule(raw), 'utf8');
    emitted.push(jsName);
  }
  return { srcDir, outDir, files: emitted };
}

export async function runSelfTest(): Promise<void> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perkules-desktop-ui-'));
  try {
    const res = buildDesktopUi({ outDir: tmp });
    assert.deepEqual(res.files, ['index.html', 'styles.css', 'quests.js', 'ui.js']);
    const html = fs.readFileSync(path.join(tmp, 'index.html'), 'utf8');
    assert.ok(html.includes('./ui.js'));
    const uiJs = fs.readFileSync(path.join(tmp, 'ui.js'), 'utf8');
    assert.ok(uiJs.includes("'./quests.js'"));
    const mod = (await import(pathToFileURL(path.join(tmp, 'ui.js')).href)) as {
      renderDesktopHtml: (state: unknown) => string;
    };
    const qMod = (await import(pathToFileURL(path.join(tmp, 'quests.js')).href)) as {
      createInitialQuestState: () => unknown;
    };
    const rendered = mod.renderDesktopHtml(qMod.createInitialQuestState());
    assert.ok(rendered.includes('100 / 850 XP'));
    assert.ok(!rendered.includes('style="'));
    console.log('build-desktop.ts --self-test passed (5 assertions).');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  if (args.has('--self-test')) {
    await runSelfTest();
    return;
  }
  const res = buildDesktopUi();
  console.log(`Built Perkules Desktop UI (${res.files.join(', ')}) into ${res.outDir}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  void main();
}
