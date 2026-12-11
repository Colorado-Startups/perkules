// SPDX-License-Identifier: Apache-2.0
// Core Perkules domain model, eligibility matcher, trap inspector, public code redaction, and HMAC guards.

export type PerkBucket = 'incorporated' | 'funded_or_partner' | 'sponsor_exclusive';
export type PerkCategory =
  | 'cloud-gpu'
  | 'dev-tools'
  | 'ai-inference'
  | 'design-productivity'
  | 'finance-legal'
  | 'analytics'
  | 'security'
  | 'other';
export type MatchVerdict = 'yes' | 'check' | 'no';

export const SERVICE_VERSION = '0.1.0';
export const MAX_BODY_BYTES = 64 * 1024;
export const CO_BRAND_LINE = 'Powered by Perkules on Cloudflare Free Edge';

export const ALLOWED_AI_CLIENTS = Object.freeze([
  'Claude Desktop',
  'Gemini',
  'GitHub Copilot CLI',
  'Microsoft 365 Copilot',
  'Antigravity',
  'OpenCode',
  'Goose',
  'Zed',
]);

export const SAVINGS_TIERS = Object.freeze([
  { id: 'scout', name: 'Perk Scout', minUsd: 0 },
  { id: 'builder', name: 'Stack Builder', minUsd: 5_000 },
  { id: 'powerhouse', name: 'Credit Powerhouse', minUsd: 25_000 },
  { id: 'titan', name: 'Treasury Titan', minUsd: 100_000 },
] as const);

export interface PerkEligibility {
  incorporatedRequired: boolean;
  maxAgeYears: number | null;
  fundingRule: string;
  needsPartner: boolean;
}

export interface PerkTraps {
  cardRequired: boolean | null;
  overage: string;
  expiry: string;
  notes: readonly string[];
}

export interface RawPerkRecord {
  id: string;
  provider: string;
  program: string;
  bucket: PerkBucket;
  category: PerkCategory;
  credit_first_usd: number | null;
  credit_max_usd: number | null;
  summary: string;
  eligibility_json: string;
  traps_json: string;
  apply_url: string;
  source_url: string;
  is_exclusive: number | boolean;
  redemption_code: string | null;
  checked_at: string;
  active: number | boolean;
}

export interface PublicPerk {
  id: string;
  provider: string;
  program: string;
  bucket: PerkBucket;
  category: PerkCategory;
  creditFirstUsd: number | null;
  creditMaxUsd: number | null;
  summary: string;
  eligibility: PerkEligibility;
  traps: PerkTraps;
  applyUrl: string;
  sourceUrl: string;
  isExclusive: boolean;
  redemptionCode: string | null;
  checkedAt: string;
}

export interface CompanyMatchProfile {
  incorporated: boolean;
  companyAgeYears: number;
  hasPartnerOrFunding: boolean;
  memberVerified?: boolean;
}

export interface PerkMatchResult {
  perk: PublicPerk;
  verdict: MatchVerdict;
  reasons: readonly string[];
}

export function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeEligibility(raw: string): PerkEligibility {
  const parsed = safeJsonParse<Partial<PerkEligibility>>(raw, {});
  return {
    incorporatedRequired: Boolean(parsed.incorporatedRequired),
    maxAgeYears: typeof parsed.maxAgeYears === 'number' ? parsed.maxAgeYears : null,
    fundingRule: typeof parsed.fundingRule === 'string' ? parsed.fundingRule : 'none',
    needsPartner: Boolean(parsed.needsPartner),
  };
}

export function normalizeTraps(raw: string): PerkTraps {
  const parsed = safeJsonParse<Partial<PerkTraps>>(raw, {});
  return {
    cardRequired: typeof parsed.cardRequired === 'boolean' ? parsed.cardRequired : null,
    overage: typeof parsed.overage === 'string' ? parsed.overage : 'unknown',
    expiry: typeof parsed.expiry === 'string' ? parsed.expiry : 'See provider source terms.',
    notes: Array.isArray(parsed.notes) ? parsed.notes.filter((n): n is string => typeof n === 'string') : [],
  };
}

/**
 * Redacts `redemptionCode` unless the caller holds a verified community session
 * AND explicit member output was requested (`includeExclusiveCode === true`).
 * `/mcp` always passes `includeExclusiveCode = false` so codes never leak into tool transcripts.
 */
export function redactForPublic(raw: RawPerkRecord, includeExclusiveCode = false): PublicPerk {
  const isExclusive = Boolean(raw.is_exclusive);
  const canExposeCode = includeExclusiveCode && isExclusive && Boolean(raw.redemption_code);
  return {
    id: raw.id,
    provider: raw.provider,
    program: raw.program,
    bucket: raw.bucket,
    category: raw.category,
    creditFirstUsd: raw.credit_first_usd ?? null,
    creditMaxUsd: raw.credit_max_usd ?? null,
    summary: raw.summary,
    eligibility: normalizeEligibility(raw.eligibility_json),
    traps: normalizeTraps(raw.traps_json),
    applyUrl: raw.apply_url,
    sourceUrl: raw.source_url,
    isExclusive,
    redemptionCode: canExposeCode ? raw.redemption_code : null,
    checkedAt: raw.checked_at,
  };
}

export function detectTraps(perk: Pick<PublicPerk, 'traps' | 'isExclusive' | 'checkedAt'>): readonly string[] {
  const warnings: string[] = [];
  if (perk.traps.cardRequired === true) {
    warnings.push('Credit card required at sign-up.');
  }
  if (perk.traps.overage === 'bills') {
    warnings.push('Bills overage to card automatically after credits expire.');
  } else if (perk.traps.overage === 'unknown') {
    warnings.push('Overage behavior unconfirmed; check provider billing rules.');
  }
  if (perk.traps.expiry) {
    warnings.push(`Expiry: ${perk.traps.expiry}`);
  }
  if (perk.isExclusive) {
    warnings.push('Member-only sponsor perk; code is hidden until member verification.');
  }
  for (const note of perk.traps.notes) {
    warnings.push(note);
  }
  return warnings;
}

export function matchPerk(perk: PublicPerk, profile: CompanyMatchProfile): PerkMatchResult {
  const reasons: string[] = [];
  if (perk.eligibility.incorporatedRequired && !profile.incorporated) {
    reasons.push('Requires a registered legal entity.');
    return { perk, verdict: 'no', reasons };
  }
  if (perk.eligibility.maxAgeYears !== null && profile.companyAgeYears > perk.eligibility.maxAgeYears) {
    reasons.push(`Company age (${profile.companyAgeYears} yr) exceeds ${perk.eligibility.maxAgeYears}-year cap.`);
    return { perk, verdict: 'no', reasons };
  }
  if (perk.isExclusive && !profile.memberVerified) {
    reasons.push('Requires verified community membership to claim sponsor code.');
    return { perk, verdict: 'check', reasons };
  }
  if ((perk.eligibility.needsPartner || perk.bucket === 'funded_or_partner') && !profile.hasPartnerOrFunding) {
    reasons.push('Needs a qualifying partner, accelerator, or investor affiliation.');
    return { perk, verdict: 'check', reasons };
  }
  reasons.push('Matches baseline incorporation, age, and access gates.');
  return { perk, verdict: 'yes', reasons };
}

export function computeSavingsVault(perks: readonly PublicPerk[], profile: CompanyMatchProfile) {
  const results = perks.map((perk) => matchPerk(perk, profile));
  const matched = results.filter((r) => r.verdict === 'yes');
  const checkNeeded = results.filter((r) => r.verdict === 'check');
  const eligibleMaxUsd = matched.reduce((sum, r) => sum + (r.perk.creditMaxUsd ?? 0), 0);
  const potentialMaxUsd =
    eligibleMaxUsd + checkNeeded.reduce((sum, r) => sum + (r.perk.creditMaxUsd ?? 0), 0);

  let tier = SAVINGS_TIERS[0];
  for (const candidate of SAVINGS_TIERS) {
    if (eligibleMaxUsd >= candidate.minUsd) tier = candidate;
  }

  return {
    tier,
    matchedCount: matched.length,
    checkCount: checkNeeded.length,
    ineligibleCount: results.length - matched.length - checkNeeded.length,
    eligibleMaxUsd,
    potentialMaxUsd,
    results,
  };
}

export function isValidSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && parsed.hostname.includes('.') && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function formatUsd(amount: number | null): string {
  if (amount === null) return 'Varies';
  return `$${amount.toLocaleString('en-US')}`;
}

export async function readBoundedText(
  request: Request,
  maxBytes = MAX_BODY_BYTES
): Promise<{ ok: true; text: string } | { ok: false; error: string; status: number }> {
  const lenHeader = request.headers.get('content-length');
  if (lenHeader) {
    const declared = Number(lenHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, error: 'payload_too_large', status: 413 };
    }
  }
  const reader = request.body?.getReader();
  if (!reader) return { ok: true, text: '' };
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, error: 'payload_too_large', status: 413 };
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(merged) };
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export async function signHmacSha256(secret: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  return 'sha256=' + [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyHmacSha256(
  secret: string | undefined,
  body: string,
  headerValue: string | null
): Promise<boolean> {
  if (!secret || !headerValue || !headerValue.startsWith('sha256=')) return false;
  const expected = await signHmacSha256(secret, body);
  const enc = new TextEncoder();
  return timingSafeEqualBytes(enc.encode(expected), enc.encode(headerValue.trim()));
}
