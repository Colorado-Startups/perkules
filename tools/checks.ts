#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Deterministic content, JSON, email, private-boundary, and public-boundary checker.

import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface CheckRule {
  readonly id: string;
  readonly pattern: RegExp;
  readonly multiline?: boolean;
  readonly excludePaths?: readonly RegExp[];
}

export interface Violation {
  readonly file: string;
  readonly rule: string;
  readonly line: number;
  readonly excerpt: string;
}

const SKIP_DIRS = new Set([".git", "node_modules", ".wrangler", "dist", "target"]);
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
const EXAMPLE_DOMAINS = /(^|\.)(example\.(com|org|net)|[a-z0-9-]+\.invalid)$/;
const PRIVATE_NAMES = new Set(["accounts.registry.json", "keys.toml", "signins.toml", "recommendations.md", "no-promote.json"]);
const PRIVATE_DIRS = new Set(["local", "submissions", "contacts"]);

export const RULES: readonly CheckRule[] = [
  { id: "em-dash", pattern: /\u2014/ },
  { id: "en-dash", pattern: /\u2013/ },
  {
    id: "rating-term-check",
    pattern: /\b(v[o]t(e|es|ed|ing|er|ers)|b[a]ll[o]ts?)\b/i,
  },
  {
    id: "franchise-name",
    pattern: /\b(w[a]rcraft|h[u]nger\s+games|t[o]lkien|z[e]lda|ir[o]nforge|m[o]ria|er[e]bor|g[a]ndalf|l[e]golas)\b/i,
    multiline: true,
  },
  {
    id: "public-boundary-leak",
    pattern: /(\$9[9]\b|\bUSD\s+9[9]\b|\bperkules-p[r]o\b|\bperkus-p[r]o\b)/i,
  },
  {
    id: "co-abbreviation-prose",
    pattern: /\bCO\b/,
    excludePaths: [/\.json$/i, /\.ts$/i, /\.yaml$/i, /\.yml$/i, /\.sh$/i],
  },
];

function listFiles(root: string): string[] {
  if (fs.existsSync(path.join(root, ".git"))) {
    const buf = execFileSync("git", ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      maxBuffer: 32 * 1024 * 1024,
    });
    return buf.toString("utf8").split("\0").filter(Boolean);
  }
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) found.push(path.relative(root, full).split(path.sep).join("/"));
    }
  };
  walk(root);
  return found;
}

function findPrivateKeys(node: unknown, where: string): string[] {
  const out: string[] = [];
  if (Array.isArray(node)) {
    node.forEach((item, index) => out.push(...findPrivateKeys(item, `${where}[${index}]`)));
    return out;
  }
  if (node !== null && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key.startsWith("cs_") || key === "evidence") out.push(`${where}.${key}`);
      out.push(...findPrivateKeys(value, `${where}.${key}`));
    }
  }
  return out;
}

function decodeText(raw: Buffer, rel: string): string | null {
  if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) return raw.subarray(2).toString("utf16le");
  if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) return new TextDecoder("utf-16be").decode(raw.subarray(2));
  if (!rel.endsWith(".json") && raw.subarray(0, 8000).includes(0)) return null;
  return raw.toString("utf8");
}

function lineNumberAt(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

export function scanText(file: string, content: string): Violation[] {
  const normalized = file.replace(/\\/g, "/");
  const lines = content.split(/\r?\n/);
  const violations: Violation[] = [];

  for (const rule of RULES) {
    if (rule.excludePaths?.some((rx) => rx.test(normalized))) continue;
    if (rule.multiline) {
      const m = rule.pattern.exec(content);
      if (m) {
        const line = lineNumberAt(content, m.index);
        violations.push({
          file: normalized,
          rule: rule.id,
          line,
          excerpt: (lines[line - 1] ?? m[0]).trim().slice(0, 120),
        });
      }
      continue;
    }
    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i] ?? "";
      if (rule.pattern.test(lineText)) {
        violations.push({ file: normalized, rule: rule.id, line: i + 1, excerpt: lineText.trim().slice(0, 120) });
      }
    }
  }

  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i] ?? "";
    EMAIL_PATTERN.lastIndex = 0;
    for (const match of lineText.matchAll(EMAIL_PATTERN)) {
      const domain = (match[1] ?? "").toLowerCase();
      if (!EXAMPLE_DOMAINS.test(domain)) {
        violations.push({ file: normalized, rule: "email", line: i + 1, excerpt: lineText.trim().slice(0, 120) });
      }
    }
  }
  return violations;
}

export function checkTree(root: string): Violation[] {
  const findings: Violation[] = [];
  for (const rel of listFiles(root)) {
    const parts = rel.split("/");
    const fileName = parts.at(-1) ?? "";
    const parentDirs = parts.slice(0, -1);
    if (PRIVATE_NAMES.has(fileName) || parentDirs.some((d) => PRIVATE_DIRS.has(d))) {
      findings.push({ file: rel, rule: "private", line: 1, excerpt: "private path forbidden in public repo" });
    }
    const full = path.join(root, rel);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue;
    const text = decodeText(fs.readFileSync(full), rel);
    if (text === null) continue;
    if (rel.endsWith(".json")) {
      try {
        const parsed: unknown = JSON.parse(text);
        for (const k of findPrivateKeys(parsed, "$")) {
          findings.push({ file: rel, rule: "private", line: 1, excerpt: `forbidden key ${k}` });
        }
      } catch (err) {
        findings.push({ file: rel, rule: "json", line: 1, excerpt: err instanceof Error ? err.message : "invalid json" });
      }
    }
    findings.push(...scanText(rel, text));
  }
  return findings;
}

function runSelfTest(): void {
  assert.equal(scanText("README.md", "Clean Colorado perks catalog.\n").length, 0);
  assert.equal(scanText("README.md", `A${"\u2014"}B`).some((v) => v.rule === "em-dash"), true);
  assert.equal(scanText("README.md", `A${"\u2013"}B`).some((v) => v.rule === "en-dash"), true);
  assert.equal(scanText("README.md", `Costs ${"$" + "9" + "9"}`).some((v) => v.rule === "public-boundary-leak"), true);
  assert.equal(scanText("README.md", "Denver, CO").some((v) => v.rule === "co-abbreviation-prose"), true);
  assert.equal(scanText("README.md", "person" + "@" + "company.org").some((v) => v.rule === "email"), true);
  assert.equal(scanText("README.md", "a@example.org").length, 0);
  assert.equal(
    scanText("README.md", `line one ${"H" + "unger"}\n${"G" + "ames"} line two`).some((v) => v.rule === "franchise-name"),
    true,
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "perkules-checks-"));
  try {
    fs.writeFileSync(path.join(dir, "bad.json"), "{broken");
    fs.writeFileSync(path.join(dir, "run.sh"), `echo ${"\u2014"}\n`);
    fs.writeFileSync(path.join(dir, "LICENSE"), `term ${"\u2014"} ok\n`);
    const found = checkTree(dir);
    assert.equal(found.some((v) => v.rule === "json"), true);
    assert.equal(found.some((v) => v.file === "run.sh" && v.rule === "em-dash"), true);
    assert.equal(found.some((v) => v.file === "LICENSE" && v.rule === "em-dash"), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log("checks.ts --self-test passed (11 assertions).");
}

function main(): void {
  const args = new Set(process.argv.slice(2));
  if (args.has("--self-test")) {
    runSelfTest();
    return;
  }
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const out = checkTree(root);
  if (out.length > 0) {
    for (const v of out) {
      console.error(`${v.file}:${v.line} [${v.rule}] ${v.excerpt}`);
    }
    process.exit(1);
  }
  console.log("checks.ts passed with 0 violations.");
}

main();
