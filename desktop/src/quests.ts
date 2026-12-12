// SPDX-License-Identifier: Apache-2.0
// Pure Endowed L0 + 5-Labor Perkules Setup State Machine (850 XP) and 3-Head Hydra Boss Gate.
// Zero Node builtins so Webview UI, Tauri runtime, and Node unit tests share one strict TS model.

export type SetupMode = 'guided' | 'expert';
export type LaborId = 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
export type VaultMode = 'dollar' | 'count';
export type MemberGateMode = 'open' | 'email_domain' | 'passcode';

export interface HydraHeads {
  readonly cardTrapSevered: boolean;
  readonly httpsFreshnessSevered: boolean;
  readonly zeroLeakProbeSevered: boolean;
}

export interface LaborDefinition {
  readonly id: LaborId;
  readonly title: string;
  readonly xp: number;
  readonly estimatedMinutes: number;
  readonly summary: string;
  readonly unlockReward: string;
  readonly isBoss?: boolean;
}

export interface HubBlueprintDraft {
  readonly slug: string;
  readonly communityName: string;
  readonly topic: string;
  readonly vaultMode: VaultMode;
  readonly memberGateMode: MemberGateMode;
  readonly workerUrl: string;
  readonly repoUrl: string;
}

export interface QuestState {
  readonly mode: SetupMode;
  readonly completed: Readonly<Record<LaborId, boolean>>;
  readonly hydra: HydraHeads;
  readonly aegisSealUnlocked: boolean;
  readonly treasuryTitanCrowned: boolean;
  readonly draft: HubBlueprintDraft;
  readonly lastAuditMessage: string;
}

export const TOTAL_XP = 850 as const;

export const LABORS: readonly LaborDefinition[] = [
  {
    id: 'L0',
    title: 'Vault Key Forged',
    xp: 100,
    estimatedMinutes: 0,
    summary: 'Endowed launch milestone: workspace ready immediately with zero key prompts.',
    unlockReward: 'Endowed 100 / 850 XP & mode selector',
  },
  {
    id: 'L1',
    title: 'Forge Topic & Repo',
    xp: 100,
    estimatedMinutes: 2,
    summary: 'Name your hub, enter any custom topic, choose Dollar Vault or Perk Mastery, and initialize GitHub.',
    unlockReward: 'blueprints/perkules.yaml & GitHub repo ready',
  },
  {
    id: 'L2',
    title: 'Pair 13+ AI & Discover PR',
    xp: 150,
    estimatedMinutes: 2,
    summary: 'Export verified 13-client configs and let your AI Desktop submit a first-party perks PR.',
    unlockReward: 'Validated perks PR from first-party https:// sources',
  },
  {
    id: 'L3',
    title: 'Raise $0 Cloudflare Edge',
    xp: 200,
    estimatedMinutes: 3,
    summary: 'Connect cardless Cloudflare Free Tier (Workers + D1 only), run 0003 migration, and deploy.',
    unlockReward: 'Live D1 hub & dual-spec /mcp endpoint',
  },
  {
    id: 'L4',
    title: 'Sever 3-Head Hydra Boss',
    xp: 150,
    estimatedMinutes: 2,
    summary: 'Configure member gate and sever all 3 audit heads: Card Trap, HTTPS Freshness, and /mcp Zero-Leak.',
    unlockReward: 'Aegis Seal (all 3 boss heads verified clean)',
    isBoss: true,
  },
  {
    id: 'L5',
    title: 'Crown Treasury Titan',
    xp: 150,
    estimatedMinutes: 1,
    summary: 'Confirm HTTP 200 + live /mcp round-trip and publish your shareable Savings Vault HUD.',
    unlockReward: 'Treasury Titan status & 13-AI Connect Kit',
  },
] as const;

export function createInitialQuestState(overrides: Partial<HubBlueprintDraft> = {}): QuestState {
  return {
    mode: 'guided',
    completed: {
      L0: true, // Endowed Progress: users start at 100 / 850 XP (12%).
      L1: false,
      L2: false,
      L3: false,
      L4: false,
      L5: false,
    },
    hydra: {
      cardTrapSevered: false,
      httpsFreshnessSevered: false,
      zeroLeakProbeSevered: false,
    },
    aegisSealUnlocked: false,
    treasuryTitanCrowned: false,
    draft: {
      slug: overrides.slug ?? 'community-perks',
      communityName: overrides.communityName ?? 'Community Perks Hub',
      topic: overrides.topic ?? '',
      vaultMode: overrides.vaultMode ?? 'dollar',
      memberGateMode: overrides.memberGateMode ?? 'email_domain',
      workerUrl: overrides.workerUrl ?? '',
      repoUrl: overrides.repoUrl ?? '',
    },
    lastAuditMessage: 'Vault Key Forged (Endowed L0). Pick Guided Campaign or Expert Forge to begin Labor 1.',
  };
}

export function computeEarnedXp(state: QuestState): number {
  let xp = 0;
  for (const labor of LABORS) {
    if (state.completed[labor.id]) xp += labor.xp;
  }
  return xp;
}

export function computeProgressPct(state: QuestState): number {
  return Math.round((computeEarnedXp(state) / TOTAL_XP) * 100);
}

export function isHydraDefeated(heads: HydraHeads): boolean {
  return heads.cardTrapSevered && heads.httpsFreshnessSevered && heads.zeroLeakProbeSevered;
}

export function setSetupMode(state: QuestState, mode: SetupMode): QuestState {
  return {
    ...state,
    mode,
    lastAuditMessage: mode === 'expert' ? 'Switched to Expert Forge view.' : 'Switched to Guided Campaign view.',
  };
}

export function updateBlueprintDraft(state: QuestState, patch: Partial<HubBlueprintDraft>): QuestState {
  const cleanSlug =
    patch.slug !== undefined
      ? patch.slug
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '') || state.draft.slug
      : state.draft.slug;
  return {
    ...state,
    draft: {
      ...state.draft,
      ...patch,
      slug: cleanSlug,
    },
  };
}

const LABOR_ORDER: readonly LaborId[] = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5'];

export function completeLabor(state: QuestState, laborId: LaborId): QuestState {
  const def = LABORS.find((l) => l.id === laborId);
  if (!def) return state;

  const orderIdx = LABOR_ORDER.indexOf(laborId);
  if (orderIdx > 0) {
    const prevId = LABOR_ORDER[orderIdx - 1]!;
    if (!state.completed[prevId]) {
      return {
        ...state,
        lastAuditMessage: `Complete ${prevId} before marking ${laborId} complete.`,
      };
    }
  }

  if (laborId === 'L1') {
    if (!state.draft.topic.trim() || !state.draft.communityName.trim()) {
      return {
        ...state,
        lastAuditMessage: 'Labor 1 requires a non-empty community name and custom topic.',
      };
    }
  }
  if (laborId === 'L4' && !isHydraDefeated(state.hydra)) {
    return {
      ...state,
      lastAuditMessage: 'Cannot unlock Aegis Seal yet: sever all 3 Hydra Boss heads first.',
    };
  }
  if (laborId === 'L5' && (!state.completed.L4 || !isHydraDefeated(state.hydra) || !state.aegisSealUnlocked)) {
    return {
      ...state,
      lastAuditMessage: 'Complete Labor 4 (Aegis Seal) before crowning Treasury Titan.',
    };
  }

  const nextCompleted = { ...state.completed, [laborId]: true };
  const aegisSealUnlocked =
    state.aegisSealUnlocked || (laborId === 'L4' && isHydraDefeated(state.hydra) && state.completed.L3);
  const treasuryTitanCrowned =
    state.treasuryTitanCrowned || (laborId === 'L5' && nextCompleted.L4 && isHydraDefeated(state.hydra));

  return {
    ...state,
    completed: nextCompleted,
    aegisSealUnlocked,
    treasuryTitanCrowned,
    lastAuditMessage: `${def.id} complete (+${def.xp} XP): ${def.unlockReward}.`,
  };
}

export function severHydraHead(state: QuestState, head: keyof HydraHeads, passed: boolean): QuestState {
  const hydra: HydraHeads = { ...state.hydra, [head]: passed };
  if (!isHydraDefeated(hydra)) {
    return {
      ...state,
      hydra,
      completed: { ...state.completed, L4: false, L5: false },
      aegisSealUnlocked: false,
      treasuryTitanCrowned: false,
      lastAuditMessage: passed
        ? `Severed ${head}. Complete remaining boss audits to unlock Aegis Seal.`
        : `Audit failed for ${head}; fix before severing.`,
    };
  }
  if (!state.completed.L3) {
    return {
      ...state,
      hydra,
      completed: { ...state.completed, L4: false, L5: false },
      aegisSealUnlocked: false,
      treasuryTitanCrowned: false,
      lastAuditMessage: 'All 3 Hydra heads audited. Complete L1 to L3 before unlocking Aegis Seal.',
    };
  }
  return {
    ...state,
    hydra,
    completed: { ...state.completed, L4: true },
    aegisSealUnlocked: true,
    lastAuditMessage: 'All 3 Hydra Boss heads severed! Aegis Seal unlocked (+150 XP).',
  };
}

/** Reversible reset: resets the named labor and any dependent downstream labors cleanly. */
export function resetFromLabor(state: QuestState, from: Exclude<LaborId, 'L0'>): QuestState {
  const order: readonly LaborId[] = ['L1', 'L2', 'L3', 'L4', 'L5'];
  const startIdx = order.indexOf(from);
  if (startIdx < 0) return state;
  const completed = { ...state.completed };
  for (let i = startIdx; i < order.length; i += 1) {
    completed[order[i]!] = false;
  }
  const resetHydra =
    startIdx <= 3
      ? { cardTrapSevered: false, httpsFreshnessSevered: false, zeroLeakProbeSevered: false }
      : state.hydra;

  return {
    ...state,
    completed,
    hydra: resetHydra,
    aegisSealUnlocked: startIdx <= 3 ? false : state.aegisSealUnlocked,
    treasuryTitanCrowned: false,
    lastAuditMessage: `Reversibly reset from ${from}. Endowed L0 (${TOTAL_XP === 850 ? 100 : 0} XP) preserved.`,
  };
}
