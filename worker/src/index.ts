// SPDX-License-Identifier: Apache-2.0
// Perkules Cloudflare Worker router (SSR Perks Hub, /api/match, HMAC-verified sync webhook, and /mcp).

import {
  CO_BRAND_LINE,
  type PerkBucket,
  type PerkCategory,
  SERVICE_VERSION,
  computeSavingsVault,
  isValidSafeHttpsUrl,
  readBoundedText,
  verifyHmacSha256,
} from './domain.ts';
import { getPerk, listPerks, upsertPerk, type WorkerEnv } from './db.ts';
import { renderHomePage, renderPerkDetailPage } from './html.ts';
import { buildMcpCard, handleMcpPost } from './mcp.ts';

export * from './domain.ts';
export * from './db.ts';
export * from './mcp.ts';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=30',
      'content-security-policy':
        "default-src 'self'; style-src 'unsafe-inline'; script-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
    },
  });
}

async function handleMatchPost(request: Request, env: WorkerEnv): Promise<Response> {
  const body = await readBoundedText(request);
  if (!body.ok) return jsonResponse({ error: body.error }, body.status);

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(body.text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'invalid_json' }, 400);
  }

  if (
    typeof parsed.incorporated !== 'boolean' ||
    typeof parsed.companyAgeYears !== 'number' ||
    typeof parsed.hasPartnerOrFunding !== 'boolean'
  ) {
    return jsonResponse(
      { error: 'incorporated, companyAgeYears, and hasPartnerOrFunding are required' },
      400
    );
  }

  const perks = await listPerks(env.DB, { includeExclusiveCode: false });
  const vault = computeSavingsVault(perks, {
    incorporated: parsed.incorporated,
    companyAgeYears: parsed.companyAgeYears,
    hasPartnerOrFunding: parsed.hasPartnerOrFunding,
    memberVerified: false,
  });
  return jsonResponse(vault, 200);
}

async function handleSyncWebhook(request: Request, env: WorkerEnv): Promise<Response> {
  const body = await readBoundedText(request);
  if (!body.ok) return jsonResponse({ error: body.error }, body.status);

  const valid = await verifyHmacSha256(
    env.SYNC_WEBHOOK_SECRET,
    body.text,
    request.headers.get('x-hub-signature-256')
  );
  if (!valid) return jsonResponse({ error: 'invalid_signature' }, 401);

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(body.text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'invalid_json' }, 400);
  }

  const bucket = payload.bucket as PerkBucket;
  const category = payload.category as PerkCategory;
  if (
    typeof payload.id !== 'string' ||
    !payload.id.trim() ||
    typeof payload.provider !== 'string' ||
    !payload.provider.trim() ||
    typeof payload.program !== 'string' ||
    !payload.program.trim() ||
    !['incorporated', 'funded_or_partner', 'sponsor_exclusive'].includes(bucket) ||
    ![
      'cloud-gpu',
      'dev-tools',
      'ai-inference',
      'design-productivity',
      'finance-legal',
      'analytics',
      'security',
      'other',
    ].includes(category) ||
    !isValidSafeHttpsUrl(payload.applyUrl) ||
    !isValidSafeHttpsUrl(payload.sourceUrl)
  ) {
    return jsonResponse({ error: 'invalid_perk_payload' }, 400);
  }

  await upsertPerk(env.DB, {
    id: payload.id.trim(),
    provider: payload.provider.trim(),
    program: payload.program.trim(),
    bucket,
    category,
    creditFirstUsd: typeof payload.creditFirstUsd === 'number' ? payload.creditFirstUsd : null,
    creditMaxUsd: typeof payload.creditMaxUsd === 'number' ? payload.creditMaxUsd : null,
    summary: typeof payload.summary === 'string' ? payload.summary.trim() : '',
    eligibilityJson: JSON.stringify(payload.eligibility ?? {}),
    trapsJson: JSON.stringify(payload.traps ?? {}),
    applyUrl: payload.applyUrl,
    sourceUrl: payload.sourceUrl,
    isExclusive: Boolean(payload.isExclusive),
    redemptionCode: typeof payload.redemptionCode === 'string' ? payload.redemptionCode : null,
    checkedAt: typeof payload.checkedAt === 'string' ? payload.checkedAt : new Date().toISOString().slice(0, 10),
    active: payload.active === undefined ? true : Boolean(payload.active),
  });

  return jsonResponse({ status: 'upserted', id: payload.id.trim() }, 200);
}

export async function handleRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const communityName = env.COMMUNITY_NAME || 'Colorado Startups';

  if (request.method === 'GET' && url.pathname === '/health') {
    return jsonResponse({ ok: true, service: 'perkules', version: SERVICE_VERSION, coBrand: CO_BRAND_LINE });
  }

  if (url.pathname === '/mcp') {
    if (request.method === 'GET') return jsonResponse(buildMcpCard(env));
    if (request.method === 'POST') return handleMcpPost(request, env);
    return jsonResponse({ error: 'method_not_allowed' }, 405);
  }

  if (request.method === 'GET' && url.pathname === '/api/perks') {
    const perks = await listPerks(env.DB, {
      bucket: url.searchParams.get('bucket') ?? undefined,
      category: url.searchParams.get('category') ?? undefined,
      includeExclusiveCode: false,
    });
    return jsonResponse({ community: communityName, perks });
  }

  if (request.method === 'POST' && url.pathname === '/api/match') {
    return handleMatchPost(request, env);
  }

  if (request.method === 'POST' && url.pathname === '/api/webhook/sync') {
    return handleSyncWebhook(request, env);
  }

  if (request.method === 'GET' && url.pathname === '/') {
    const bucket = url.searchParams.get('bucket') ?? undefined;
    const category = url.searchParams.get('category') ?? undefined;
    const perks = await listPerks(env.DB, { bucket, category, includeExclusiveCode: false });
    return htmlResponse(renderHomePage({ communityName, perks, activeBucket: bucket }));
  }

  if (request.method === 'GET' && url.pathname.startsWith('/perks/')) {
    const id = decodeURIComponent(url.pathname.slice('/perks/'.length)).replace(/\/+$/, '');
    const perk = id ? await getPerk(env.DB, id, false) : null;
    if (!perk) return htmlResponse('<h1>Not found</h1>', 404);
    return htmlResponse(renderPerkDetailPage(communityName, perk));
  }

  return jsonResponse({ error: 'not_found' }, 404);
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, env);
  },
};
