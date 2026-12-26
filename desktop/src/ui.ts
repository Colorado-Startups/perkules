// SPDX-License-Identifier: Apache-2.0
// Strictly typed Perkules Desktop UI renderer with zero inline scripts and event-delegated controls.

import {
  LABORS,
  type LaborId,
  TOTAL_XP,
  type QuestState,
  completeLabor,
  computeEarnedXp,
  computeProgressPct,
  createInitialQuestState,
  isHydraDefeated,
  resetFromLabor,
  setSetupMode,
  severHydraHead,
  updateBlueprintDraft,
} from './quests.ts';

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface NativeFields {
  clientId: string;
  accountId: string;
  scriptName: string;
  dbName: string;
  mcpUrl: string;
}

const DEFAULT_NATIVE_FIELDS: NativeFields = {
  clientId: '',
  accountId: '',
  scriptName: 'perkules',
  dbName: '',
  mcpUrl: 'https://perkules.coloradostartups.workers.dev/mcp',
};

export function renderDesktopHtml(state: QuestState, nativeFields: NativeFields = DEFAULT_NATIVE_FIELDS): string {
  const xp = computeEarnedXp(state);
  const pct = computeProgressPct(state);
  const hydraDone = isHydraDefeated(state.hydra);

  const laborCards = LABORS.map((labor) => {
    const done = state.completed[labor.id];
    const badgeClass = done ? 'badge badge--done' : labor.isBoss ? 'badge badge--boss' : 'badge';
    const badgeLabel = done ? 'DONE' : labor.isBoss ? 'BOSS' : `${labor.estimatedMinutes} min`;
    return `<article class="card ${done ? 'card--done' : ''}" data-labor="${labor.id}">
      <div class="card__top">
        <span class="${badgeClass}">${labor.id} · ${badgeLabel}</span>
        <span class="xp-pill">+${labor.xp} XP</span>
      </div>
      <h3>${esc(labor.title)}</h3>
      <p>${esc(labor.summary)}</p>
      <p class="unlock">Unlock: ${esc(labor.unlockReward)}</p>
      ${
        labor.id === 'L0'
          ? ''
          : `<div class="card__actions">
              <button type="button" class="btn btn--primary" data-action="complete" data-id="${labor.id}">Mark ${labor.id} Complete</button>
              <button type="button" class="btn" data-action="reset" data-id="${labor.id}">Reset</button>
            </div>`
      }
    </article>`;
  }).join('');

  return `<main class="shell">
    <header class="hero">
      <div>
        <p class="eyebrow">Perkules Open-Source Hub Forge · Apache-2.0</p>
        <h1>Build Any Topic Perks Hub</h1>
        <p class="sub">${esc(state.lastAuditMessage)}</p>
      </div>
      <div class="xp-box" aria-label="Setup Progress">
        <div class="xp-box__row">
          <strong>${xp} / ${TOTAL_XP} XP</strong>
          <span>${pct}%${state.treasuryTitanCrowned ? ' · Treasury Titan' : ''}</span>
        </div>
        <div class="bar"><progress class="bar__progress" max="100" value="${pct}">${pct}%</progress></div>
        <div class="mode-toggle" role="group" aria-label="Setup Track Mode">
          <button type="button" class="btn ${state.mode === 'guided' ? 'btn--active' : ''}" data-action="mode" data-mode="guided">Guided Campaign</button>
          <button type="button" class="btn ${state.mode === 'expert' ? 'btn--active' : ''}" data-action="mode" data-mode="expert">Expert Forge</button>
        </div>
      </div>
    </header>

    <section class="panel panel--topic">
      <h2>Labor 1 Input: Pure Topic Discovery (Zero Hardcoded Starter Packs)</h2>
      <div class="fields">
        <label>Community Name
          <input type="text" data-field="communityName" value="${esc(state.draft.communityName)}" placeholder="Open Source Builders" />
        </label>
        <label>Custom Topic
          <input type="text" data-field="topic" value="${esc(state.draft.topic)}" placeholder="free CI runners and GPU credits for maintainers" />
        </label>
        <label>Vault Scoring Mode
          <select data-field="vaultMode">
            <option value="dollar" ${state.draft.vaultMode === 'dollar' ? 'selected' : ''}>Dollar Vault (USD caps)</option>
            <option value="count" ${state.draft.vaultMode === 'count' ? 'selected' : ''}>Perk Mastery (offer count)</option>
          </select>
        </label>
      </div>
    </section>

    <section class="panel panel--boss">
      <div class="boss__head">
        <h2>Labor 4 Boss: Hydra of Hidden Traps ${state.aegisSealUnlocked ? '· Aegis Seal Unlocked' : ''}</h2>
        <span>${hydraDone ? '3 / 3 heads severed' : 'Sever all 3 audit heads'}</span>
      </div>
      <div class="hydra-grid">
        <button type="button" class="btn ${state.hydra.cardTrapSevered ? 'btn--done' : ''}" data-action="hydra" data-head="cardTrapSevered">
          Head 1: Card &amp; Overage Trap Audit
        </button>
        <button type="button" class="btn ${state.hydra.httpsFreshnessSevered ? 'btn--done' : ''}" data-action="hydra" data-head="httpsFreshnessSevered">
          Head 2: First-Party HTTPS Freshness Audit
        </button>
        <button type="button" class="btn ${state.hydra.zeroLeakProbeSevered ? 'btn--done' : ''}" data-action="hydra" data-head="zeroLeakProbeSevered">
          Head 3: Live /mcp Zero-Leak Probe
        </button>
      </div>
    </section>

    <section class="panel panel--native" aria-label="Native Tauri Bridge Actions">
      <h2>Cloudflare Edge &amp; 13-AI Desktop Actions</h2>
      <div class="fields">
        <label>Cloudflare OAuth Client ID
          <input type="text" data-native="clientId" value="${esc(nativeFields.clientId)}" placeholder="PERKULES_CF_CLIENT_ID" />
        </label>
        <label>Cloudflare Account ID (32-hex)
          <input type="text" data-native="accountId" value="${esc(nativeFields.accountId)}" placeholder="0123456789abcdef0123456789abcdef" />
        </label>
        <label>Worker Script Name
          <input type="text" data-native="scriptName" value="${esc(nativeFields.scriptName)}" />
        </label>
        <label>D1 Database Name (blank reuses existing DB)
          <input type="text" data-native="dbName" value="${esc(nativeFields.dbName)}" placeholder="auto or perkules-db" />
        </label>
        <label>Remote /mcp URL (13+ AI Export)
          <input type="url" data-native="mcpUrl" value="${esc(nativeFields.mcpUrl)}" />
        </label>
      </div>
      <div class="native-actions">
        <button type="button" class="btn" data-action="native-blueprint">Preview Blueprint YAML</button>
        <button type="button" class="btn" data-action="native-pkce">Sign In to Cloudflare (PKCE)</button>
        <button type="button" class="btn btn--primary" data-action="native-deploy">Deploy $0 Worker + D1</button>
        <button type="button" class="btn" data-action="native-bundle">Generate 13-AI Bundles</button>
      </div>
      <pre class="native-log" id="native-bridge-output" aria-live="polite"></pre>
    </section>

    <section class="grid">${laborCards}</section>
  </main>`;
}

export function formatClientBundleOutput(
  items: readonly { id: string; name?: string; filename: string; content: string }[]
): string {
  const header = `Generated ${items.length} AI Desktop configs (copy into client settings):`;
  const sections = items.map((item) => `=== ${item.name ?? item.id} (${item.filename}) ===\n${item.content.trimEnd()}`);
  return [header, ...sections].join('\n\n');
}

export async function invokeTauri<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const host = globalThis as {
    __TAURI__?: { core?: { invoke?: <R>(command: string, payload: Record<string, unknown>) => Promise<R> } };
  };
  const invoke = host.__TAURI__?.core?.invoke;
  if (typeof invoke !== 'function') {
    throw new Error('Native Tauri runtime unavailable outside packaged desktop app');
  }
  return invoke<T>(cmd, args);
}

export function mountPerkulesDesktop(root: HTMLElement, initial: QuestState = createInitialQuestState()): {
  getState: () => QuestState;
  setState: (next: QuestState) => void;
} {
  let state = initial;
  let deploying = false;
  const nativeFields: NativeFields = { ...DEFAULT_NATIVE_FIELDS };
  const setNativeOutput = (text: string): void => {
    const pre = root.querySelector<HTMLElement>('#native-bridge-output');
    if (pre) pre.textContent = text;
  };
  const readNativeInput = (name: keyof NativeFields, fallback = ''): string => {
    const el = root.querySelector<HTMLInputElement>(`[data-native="${name}"]`);
    const val = (el?.value ?? nativeFields[name]).trim();
    nativeFields[name] = val || fallback;
    return nativeFields[name];
  };
  const paint = (): void => {
    root.innerHTML = renderDesktopHtml(state, nativeFields);
  };
  paint();

  if (root.dataset.perkulesBound !== '1') {
    root.dataset.perkulesBound = '1';

    root.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      const btn = target?.closest<HTMLElement>('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'mode') {
        state = setSetupMode(state, btn.dataset.mode === 'expert' ? 'expert' : 'guided');
        paint();
      } else if (action === 'complete') {
        const id = btn.dataset.id as LaborId | undefined;
        if (id) {
          state = completeLabor(state, id);
          paint();
        }
      } else if (action === 'reset') {
        const id = btn.dataset.id as Exclude<LaborId, 'L0'> | undefined;
        if (id) {
          state = resetFromLabor(state, id);
          paint();
        }
      } else if (action === 'hydra') {
        const head = btn.dataset.head as 'cardTrapSevered' | 'httpsFreshnessSevered' | 'zeroLeakProbeSevered' | undefined;
        if (head) {
          state = severHydraHead(state, head, !state.hydra[head]);
          paint();
        }
      } else if (action === 'native-blueprint') {
        void invokeTauri<string>('preview_blueprint_command', {
          draft: {
            community: state.draft.communityName,
            topic: state.draft.topic,
            vault_mode: state.draft.vaultMode,
          },
        })
          .then((yaml) => setNativeOutput(yaml))
          .catch((err: unknown) => setNativeOutput(err instanceof Error ? err.message : String(err)));
      } else if (action === 'native-pkce') {
        const clientId = readNativeInput('clientId');
        void invokeTauri<Array<{ id: string; name: string }>>('start_cloudflare_pkce', { clientId })
          .then((accounts) => setNativeOutput(`Connected accounts: ${accounts.map((a) => `${a.name} (${a.id})`).join(', ')}`))
          .catch((err: unknown) => setNativeOutput(err instanceof Error ? err.message : String(err)));
      } else if (action === 'native-deploy') {
        if (deploying) return;
        deploying = true;
        if (btn instanceof HTMLButtonElement) btn.disabled = true;
        const accountId = readNativeInput('accountId');
        const scriptName = readNativeInput('scriptName', 'perkules');
        const dbName = readNativeInput('dbName');
        void invokeTauri<string>('deploy_perkules_worker', {
          accountId,
          scriptName,
          d1DatabaseName: dbName || null,
        })
          .then((liveUrl) => setNativeOutput(`Deployed $0 Edge Worker + D1 at ${liveUrl} (MCP: ${liveUrl}/mcp)`))
          .catch((err: unknown) => setNativeOutput(err instanceof Error ? err.message : String(err)))
          .finally(() => {
            deploying = false;
            const currentBtn = root.querySelector<HTMLButtonElement>('[data-action="native-deploy"]');
            if (currentBtn) currentBtn.disabled = false;
          });
      } else if (action === 'native-bundle') {
        const mcpUrl = readNativeInput('mcpUrl', 'https://perkules.coloradostartups.workers.dev/mcp');
        void invokeTauri<Array<{ id: string; name: string; filename: string; content: string }>>('generate_ai_bundle_command', {
          mcpUrl,
          slug: state.draft.slug,
        })
          .then((items) => setNativeOutput(formatClientBundleOutput(items)))
          .catch((err: unknown) => setNativeOutput(err instanceof Error ? err.message : String(err)));
      }
    });

    const handleFieldEvent = (ev: Event): void => {
      const el = ev.target as HTMLInputElement | HTMLSelectElement | null;
      if (!el) return;
      const nativeKey = el.dataset.native as keyof NativeFields | undefined;
      if (nativeKey && nativeKey in nativeFields) {
        nativeFields[nativeKey] = el.value;
        return;
      }
      const field = el.dataset.field;
      if (!field) return;
      if (field === 'communityName') state = updateBlueprintDraft(state, { communityName: el.value });
      else if (field === 'topic') state = updateBlueprintDraft(state, { topic: el.value });
      else if (field === 'vaultMode') state = updateBlueprintDraft(state, { vaultMode: el.value === 'count' ? 'count' : 'dollar' });
    };
    root.addEventListener('input', handleFieldEvent);
    root.addEventListener('change', handleFieldEvent);
  }

  return {
    getState: () => state,
    setState: (next: QuestState) => {
      state = next;
      paint();
    },
  };
}

if (typeof document !== 'undefined') {
  const host = document.getElementById('perkules-app');
  if (host) mountPerkulesDesktop(host);
}
