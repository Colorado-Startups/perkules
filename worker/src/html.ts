// SPDX-License-Identifier: Apache-2.0
// Zero-JS progressive SSR HTML views for Perkules in Brand Navy (#001970) light-only theme.

import {
  CO_BRAND_LINE,
  type PublicPerk,
  SAVINGS_TIERS,
  detectTraps,
  formatUsd,
} from './domain.ts';

function esc(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const CSS = `
:root {
  --navy: #001970;
  --cobalt: #005de0;
  --red: #c3002f;
  --gold: #c49a14;
  --bg: #f8faff;
  --surface: #ffffff;
  --surface-alt: #eef3fc;
  --border: #ccd7ee;
  --ink: #0f1c42;
  --muted: #465475;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font: 16px/1.55 system-ui, -apple-system, sans-serif;
}
.wrap {
  max-width: 1080px;
  margin: 0 auto;
  padding: 24px 20px 64px;
}
header.hero {
  background: var(--navy);
  color: #ffffff;
  border-radius: 16px;
  padding: 28px;
  margin-bottom: 24px;
}
header.hero h1 {
  margin: 0 0 8px;
  font-size: 2rem;
}
header.hero p {
  margin: 0 0 12px;
  max-width: 68ch;
  color: #e4ecff;
}
.meta {
  font-size: 0.9rem;
  color: var(--muted);
}
.hero .meta {
  color: #c9d8ff;
}
.kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  margin: 20px 0 24px;
}
.kpi, .card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 18px;
}
.kpi strong {
  display: block;
  font-size: 1.5rem;
  color: var(--navy);
}
.hud {
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 14px 18px;
  margin-bottom: 24px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
  gap: 16px;
}
.badge {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 700;
  background: var(--surface-alt);
  color: var(--navy);
  border: 1px solid var(--border);
}
.traps {
  margin: 12px 0 0;
  padding-left: 18px;
  color: var(--muted);
  font-size: 0.92rem;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
}
a.btn {
  display: inline-block;
  padding: 8px 14px;
  border-radius: 8px;
  text-decoration: none;
  font-weight: 700;
  border: 1px solid var(--navy);
  color: var(--navy);
}
a.btn--primary {
  background: var(--navy);
  color: #ffffff;
}
`;

export function renderHomePage(options: {
  communityName: string;
  perks: readonly PublicPerk[];
  activeBucket?: string;
}): string {
  const totalCap = options.perks.reduce((sum, p) => sum + (p.creditMaxUsd ?? 0), 0);
  const exclusiveCount = options.perks.filter((p) => p.isExclusive).length;
  const highestTier = SAVINGS_TIERS[SAVINGS_TIERS.length - 1];

  const cards = options.perks
    .map((p) => {
      const traps = detectTraps(p)
        .slice(0, 3)
        .map((w) => `<li>${esc(w)}</li>`)
        .join('');
      return `
        <article class="card" data-perk="${esc(p.id)}">
          <span class="badge">${esc(p.bucket)}</span>
          <span class="badge">${esc(p.category)}</span>
          <h3>${esc(p.program)}</h3>
          <p class="meta">${esc(p.provider)} · Up to <strong>${esc(formatUsd(p.creditMaxUsd))}</strong> · Checked ${esc(p.checkedAt)}</p>
          <p>${esc(p.summary)}</p>
          <ul class="traps">${traps}</ul>
          <div class="actions">
            <a class="btn btn--primary" href="/perks/${encodeURIComponent(p.id)}">Details &amp; traps</a>
            <a class="btn" href="${esc(p.applyUrl)}" rel="noopener">Provider page</a>
          </div>
        </article>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(options.communityName)} Perks · Perkules</title>
  <style>${CSS}</style>
</head>
<body>
  <main class="wrap">
    <header class="hero">
      <p class="meta">${esc(CO_BRAND_LINE)}</p>
      <h1>${esc(options.communityName)} Perks Hub</h1>
      <p>Verified startup credits, partner programs, and community member offers with trap warnings checked before you apply.</p>
      <p class="meta">Streamable HTTP MCP endpoint: <code>/mcp</code></p>
    </header>
    <section class="kpis" aria-label="Catalog summary">
      <div class="kpi"><span class="meta">Active perks</span><strong>${options.perks.length}</strong></div>
      <div class="kpi"><span class="meta">Stated max caps</span><strong>${esc(formatUsd(totalCap))}</strong></div>
      <div class="kpi"><span class="meta">Member exclusives</span><strong>${exclusiveCount}</strong></div>
      <div class="kpi"><span class="meta">Top vault milestone</span><strong>${esc(highestTier.name)}</strong></div>
    </section>
    <details class="hud">
      <summary>Savings Vault &amp; AI Match Guide (Hide HUD by closing)</summary>
      <p>POST JSON to <code>/api/match</code> or call <code>match_perks</code> via <code>/mcp</code> to compute eligible credits without exposing member codes.</p>
    </details>
    <section aria-label="Perks catalog">
      <div class="grid">${cards}</div>
    </section>
  </main>
</body>
</html>`;
}

export function renderPerkDetailPage(communityName: string, perk: PublicPerk): string {
  const warnings = detectTraps(perk)
    .map((w) => `<li>${esc(w)}</li>`)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(perk.program)} · ${esc(communityName)} Perks</title>
  <style>${CSS}</style>
</head>
<body>
  <main class="wrap">
    <p><a href="/">All ${esc(communityName)} perks</a></p>
    <article class="card">
      <span class="badge">${esc(perk.bucket)}</span>
      <span class="badge">${esc(perk.category)}</span>
      <h1>${esc(perk.program)}</h1>
      <p class="meta">${esc(perk.provider)} · First tier: ${esc(formatUsd(perk.creditFirstUsd))} · Max cap: ${esc(formatUsd(perk.creditMaxUsd))} · Checked ${esc(perk.checkedAt)}</p>
      <p>${esc(perk.summary)}</p>
      <h2>Eligibility &amp; traps</h2>
      <ul class="traps">${warnings}</ul>
      <div class="actions">
        <a class="btn btn--primary" href="${esc(perk.applyUrl)}" rel="noopener">Open application</a>
        <a class="btn" href="${esc(perk.sourceUrl)}" rel="noopener">First-party source</a>
      </div>
    </article>
  </main>
</body>
</html>`;
}
