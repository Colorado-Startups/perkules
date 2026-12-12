import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LABORS,
  TOTAL_XP,
  completeLabor,
  computeEarnedXp,
  computeProgressPct,
  createInitialQuestState,
  resetFromLabor,
  setSetupMode,
  severHydraHead,
  updateBlueprintDraft,
} from '../src/quests.ts';
import { formatClientBundleOutput, invokeTauri, renderDesktopHtml } from '../src/ui.ts';

test('Endowed L0 starts at 100/850 XP (12%) with zero licence-key prompts and supports SDT toggle', () => {
  let state = createInitialQuestState();
  assert.equal(TOTAL_XP, 850);
  assert.equal(LABORS.length, 6);
  assert.equal(computeEarnedXp(state), 100);
  assert.equal(computeProgressPct(state), 12);

  state = setSetupMode(state, 'expert');
  assert.equal(state.mode, 'expert');
  state = setSetupMode(state, 'guided');
  assert.equal(state.mode, 'guided');

  const html = renderDesktopHtml(state);
  assert.ok(html.includes('100 / 850 XP'));
  assert.ok(html.includes('Guided Campaign'));
  assert.ok(html.includes('Expert Forge'));
});

test('Hydra Boss fails closed until all 3 audit heads are severed, then crowns Treasury Titan at 850 XP', () => {
  let state = createInitialQuestState({ communityName: 'OSS Maintainers', topic: 'open source CI grants' });
  state = completeLabor(state, 'L1');
  state = completeLabor(state, 'L2');
  state = completeLabor(state, 'L3');
  assert.equal(computeEarnedXp(state), 550);

  // Attempting L4 before severing all 3 Hydra heads stays locked.
  state = completeLabor(state, 'L4');
  assert.equal(state.aegisSealUnlocked, false);

  state = severHydraHead(state, 'cardTrapSevered', true);
  state = severHydraHead(state, 'httpsFreshnessSevered', true);
  assert.equal(state.aegisSealUnlocked, false);

  // Attempting L5 before Aegis Seal fails closed.
  state = completeLabor(state, 'L5');
  assert.equal(state.treasuryTitanCrowned, false);

  state = severHydraHead(state, 'zeroLeakProbeSevered', true);
  assert.equal(state.aegisSealUnlocked, true);
  assert.equal(computeEarnedXp(state), 700);

  state = completeLabor(state, 'L5');
  assert.equal(state.treasuryTitanCrowned, true);
  assert.equal(computeEarnedXp(state), 850);
  assert.equal(computeProgressPct(state), 100);
});

test('Reversible reset clears downstream labors while preserving Endowed L0, and slug normalization stays lowercase', () => {
  let state = createInitialQuestState({ communityName: 'Test Hub', topic: 'climate hardware' });
  state = updateBlueprintDraft(state, { slug: 'Climate Hardware! 2026' });
  assert.equal(state.draft.slug, 'climate-hardware-2026');

  state = completeLabor(state, 'L1');
  state = completeLabor(state, 'L2');
  state = resetFromLabor(state, 'L2');
  assert.equal(state.completed.L0, true);
  assert.equal(state.completed.L1, true);
  assert.equal(state.completed.L2, false);
  assert.equal(computeEarnedXp(state), 200);
});

test('Prerequisite enforcement, Hydra audit revocation, invalid reset guard, and XSS/CSP safety', () => {
  let state = createInitialQuestState({
    communityName: 'Evil <script>alert(1)</script> Hub',
    topic: '" onerror="alert(2)',
  });

  // L2, L3, L5 cannot bypass L1..L4 prerequisites.
  state = completeLabor(state, 'L2');
  assert.equal(state.completed.L2, false);
  state = severHydraHead(state, 'cardTrapSevered', true);
  state = severHydraHead(state, 'httpsFreshnessSevered', true);
  state = severHydraHead(state, 'zeroLeakProbeSevered', true);
  assert.equal(state.completed.L4, false);
  assert.equal(state.aegisSealUnlocked, false);

  // Advance legitimately L1 -> L5.
  state = completeLabor(state, 'L1');
  state = completeLabor(state, 'L2');
  state = completeLabor(state, 'L3');
  state = severHydraHead(state, 'cardTrapSevered', true);
  state = completeLabor(state, 'L5');
  assert.equal(state.aegisSealUnlocked, true);
  assert.equal(state.treasuryTitanCrowned, true);

  // Failing/untoggling one Hydra head revokes L4, L5, Aegis Seal, and Treasury Titan.
  state = severHydraHead(state, 'zeroLeakProbeSevered', false);
  assert.equal(state.completed.L4, false);
  assert.equal(state.completed.L5, false);
  assert.equal(state.aegisSealUnlocked, false);
  assert.equal(state.treasuryTitanCrowned, false);

  // Invalid reset target does not mutate state.
  const beforeInvalidReset = state;
  assert.equal(resetFromLabor(beforeInvalidReset, 'L0' as unknown as 'L1'), beforeInvalidReset);

  // XSS escaping and CSP style-src 'self' compliance (zero inline style attributes or script tags).
  const html = renderDesktopHtml(state);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('style="'));
  assert.ok(html.includes('data-action="native-deploy"'));
  assert.ok(html.includes('data-action="native-bundle"'));
});

test('Native Tauri invoke wrapper forwards commands when bridge is present and formats 13-AI bundle contents', async () => {
  await assert.rejects(() => invokeTauri('preview_blueprint_command', {}), /Native Tauri runtime unavailable/);

  const formatted = formatClientBundleOutput([
    {
      id: 'chatgpt',
      name: 'ChatGPT / Codex',
      filename: 'chatgpt-codex.toml',
      content: '[mcp_servers.perkules]\nurl = "https://perks.example.org/mcp"\nenabled = true\n',
    },
  ]);
  assert.ok(formatted.includes('chatgpt-codex.toml'));
  assert.ok(formatted.includes('[mcp_servers.perkules]'));

  const calls: Array<{ cmd: string; payload: Record<string, unknown> }> = [];
  const host = globalThis as { __TAURI__?: unknown };
  host.__TAURI__ = {
    core: {
      async invoke(cmd: string, payload: Record<string, unknown>) {
        calls.push({ cmd, payload });
        return 'ok-result';
      },
    },
  };
  try {
    const out = await invokeTauri<string>('deploy_perkules_worker', {
      scriptName: 'perkules',
      d1DatabaseName: null,
    });
    assert.equal(out, 'ok-result');
    assert.deepEqual(calls, [
      { cmd: 'deploy_perkules_worker', payload: { scriptName: 'perkules', d1DatabaseName: null } },
    ]);
  } finally {
    delete host.__TAURI__;
  }
});
