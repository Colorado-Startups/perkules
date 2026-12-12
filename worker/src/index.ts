// SPDX-License-Identifier: Apache-2.0
// Perkules Cloudflare Worker router (SSR Perks Hub, /api/match, HMAC-verified sync webhook, and /mcp).

import {
  CO_BRAND_LINE,
  SERVICE_VERSION,
  computeSavingsVault,
  isValidSafeHttpsUrl,
  isValidSlug,
  readBoundedText,
  verifyHmacSha256,
} from './domain.ts';
import { getHubConfig, getPerk, listPerks, upsertHubConfig, upsertPerk, type WorkerEnv } from './db.ts';
import { renderHomePage, renderPerkDetailPage } from './html.ts';
import {
  MCP_CORS_HEADERS,
  buildMcpCard,
  buildOAuthProtectedResourceResponse,
  handleMcpPost,
} from './mcp.ts';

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

function htmlResponse(html: string, status = 200, headOnly = false): Response {
  return new Response(headOnly ? null : html, {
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

const FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#001970"/><path d="M20 46V18h14c7.2 0 12 4.3 12 11s-4.8 11-12 11h-6v6h-8zm8-12h5.5c2.9 0 4.5-1.8 4.5-5s-1.6-5-4.5-5H28v10z" fill="#F59E0B"/></svg>';

function faviconResponse(headOnly = false): Response {
  return new Response(headOnly ? null : FAVICON_SVG, {
    status: 200,
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': 'public, max-age=86400',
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

  const [perks, hubConfig] = await Promise.all([
    listPerks(env.DB, { includeExclusiveCode: false }),
    getHubConfig(env.DB, env),
  ]);
  const vault = computeSavingsVault(
    perks,
    {
      incorporated: parsed.incorporated,
      companyAgeYears: parsed.companyAgeYears,
      hasPartnerOrFunding: parsed.hasPartnerOrFunding,
      memberVerified: false,
    },
    { vaultMode: hubConfig.vaultMode, tiers: hubConfig.tiers }
  );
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

  const hasHubConfig =
    Boolean(payload.hubConfig && typeof payload.hubConfig === 'object' && !Array.isArray(payload.hubConfig));
  const hasPerkFields = Object.keys(payload).some((k) => k !== 'hubConfig') || !hasHubConfig;

  const rawId = typeof payload.id === 'string' ? payload.id.trim() : '';
  const provider = typeof payload.provider === 'string' ? payload.provider.trim() : '';
  const program = typeof payload.program === 'string' ? payload.program.trim() : '';
  const bucket = typeof payload.bucket === 'string' ? payload.bucket.trim() : '';
  const category = typeof payload.category === 'string' ? payload.category.trim() : '';
  const applyUrl = isValidSafeHttpsUrl(payload.applyUrl) ? payload.applyUrl : '';
  const sourceUrl = isValidSafeHttpsUrl(payload.sourceUrl) ? payload.sourceUrl : '';

  if (hasPerkFields) {
    if (!isValidSlug(rawId) || !provider || !program || !isValidSlug(bucket) || !isValidSlug(category) || !applyUrl || !sourceUrl) {
      return jsonResponse({ error: 'invalid_perk_payload' }, 400);
    }
  }

  if (hasHubConfig) {
    const hc = payload.hubConfig as Record<string, unknown>;
    const existing = await getHubConfig(env.DB, env);
    await upsertHubConfig(env.DB, {
      topic: typeof hc.topic === 'string' ? hc.topic.trim() : existing.topic,
      hubName: typeof hc.hubName === 'string' && hc.hubName.trim() ? hc.hubName.trim() : existing.hubName,
      vaultMode: hc.vaultMode === 'count' ? 'count' : hc.vaultMode === 'dollar' ? 'dollar' : existing.vaultMode,
      buckets: Array.isArray(hc.buckets) ? hc.buckets : existing.buckets,
      categories: Array.isArray(hc.categories) ? hc.categories : existing.categories,
      tiers: Array.isArray(hc.tiers) && hc.tiers.length > 0 ? hc.tiers : existing.tiers,
      updatedAt: new Date().toISOString().slice(0, 10),
    });
    if (!hasPerkFields) {
      return jsonResponse({ status: 'hub_config_updated' }, 200);
    }
  }

  await upsertPerk(env.DB, {
    id: rawId,
    provider,
    program,
    bucket,
    category,
    creditFirstUsd: typeof payload.creditFirstUsd === 'number' ? payload.creditFirstUsd : null,
    creditMaxUsd: typeof payload.creditMaxUsd === 'number' ? payload.creditMaxUsd : null,
    creditFirstComputed: Boolean(payload.creditFirstComputed),
    creditMaxComputed: Boolean(payload.creditMaxComputed),
    amountNote: typeof payload.amountNote === 'string' ? payload.amountNote.trim() : '',
    summary: typeof payload.summary === 'string' ? payload.summary.trim() : '',
    covers: Array.isArray(payload.covers) ? payload.covers.filter((v): v is string => typeof v === 'string') : [],
    requirements: Array.isArray(payload.requirements)
      ? payload.requirements.filter((v): v is string => typeof v === 'string')
      : [],
    applySteps: Array.isArray(payload.applySteps)
      ? payload.applySteps.filter((v): v is string => typeof v === 'string')
      : [],
    fundingRule: typeof payload.fundingRule === 'string' ? payload.fundingRule.trim() : 'none',
    term: typeof payload.term === 'string' ? payload.term.trim() : null,
    tags: Array.isArray(payload.tags) ? payload.tags.filter((v): v is string => typeof v === 'string') : [],
    eligibilityJson: JSON.stringify(payload.eligibility ?? {}),
    trapsJson: JSON.stringify(payload.traps ?? {}),
    applyUrl,
    sourceUrl,
    isExclusive: Boolean(payload.isExclusive),
    redemptionCode: typeof payload.redemptionCode === 'string' ? payload.redemptionCode : null,
    checkedAt:
      typeof payload.checkedAt === 'string'
        ? payload.checkedAt
        : typeof payload.checked_at === 'string'
          ? payload.checked_at
          : new Date().toISOString().slice(0, 10),
    active: payload.active === undefined ? true : Boolean(payload.active),
  });

  return jsonResponse({ status: 'upserted', id: rawId }, 200);
}

export async function handleRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const hubConfig = await getHubConfig(env.DB, env);
  const communityName = hubConfig.hubName;

  if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname === '/favicon.ico') {
    return faviconResponse(request.method === 'HEAD');
  }

  if (request.method === 'GET' && url.pathname === '/health') {
    return jsonResponse({
      ok: true,
      service: 'perkules',
      version: SERVICE_VERSION,
      topic: hubConfig.topic,
      coBrand: CO_BRAND_LINE,
    });
  }

  if (
    request.method === 'GET' &&
    (url.pathname === '/.well-known/oauth-protected-resource' ||
      url.pathname === '/.well-known/oauth-protected-resource/mcp')
  ) {
    return buildOAuthProtectedResourceResponse(env, hubConfig, request.url);
  }

  if (url.pathname === '/mcp') {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
    }
    if (request.method === 'GET') {
      return new Response(JSON.stringify(buildMcpCard(env, hubConfig, request.url)), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...MCP_CORS_HEADERS },
      });
    }
    if (request.method === 'POST') return handleMcpPost(request, env, hubConfig);
    return jsonResponse({ error: 'method_not_allowed' }, 405);
  }

  if (request.method === 'GET' && url.pathname === '/api/perks') {
    const perks = await listPerks(env.DB, {
      bucket: url.searchParams.get('bucket') ?? undefined,
      category: url.searchParams.get('category') ?? undefined,
      includeExclusiveCode: false,
    });
    return jsonResponse({ community: communityName, topic: hubConfig.topic, perks });
  }

  if (request.method === 'POST' && url.pathname === '/api/match') {
    return handleMatchPost(request, env);
  }

  if (request.method === 'POST' && url.pathname === '/api/webhook/sync') {
    return handleSyncWebhook(request, env);
  }

  if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname === '/') {
    const bucket = url.searchParams.get('bucket') ?? undefined;
    const category = url.searchParams.get('category') ?? undefined;
    const perks = await listPerks(env.DB, { bucket, category, includeExclusiveCode: false });
    return htmlResponse(
      renderHomePage({
        communityName,
        topic: hubConfig.topic,
        vaultMode: hubConfig.vaultMode,
        tiers: hubConfig.tiers,
        perks,
        activeBucket: bucket,
        activeCategory: category,
      }),
      200,
      request.method === 'HEAD'
    );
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
