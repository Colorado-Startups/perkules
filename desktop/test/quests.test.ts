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
import { renderDesktopHtml } from '../src/ui.ts';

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
