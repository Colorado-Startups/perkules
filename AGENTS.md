# AGENTS.md: rules for AI coding agents

```mermaid
flowchart LR
  T{"Classify work"} -->|"Feature, improvement, refactor"| C["Board #32 mini-plan card"]
  T -->|"Bug, error, quick fix"| I["Issue"]
  C --> Branch["Branch off main"]
  I --> Branch
  Branch --> Verify["checks + typecheck + tests"]
  Verify --> Sign["git commit -s (DCO)"]
  Sign --> PR["Draft PR -> CI -> Review at Head SHA -> Squash Merge"]
```

| # | Rule | Enforced by |
| --- | --- | --- |
| 1 | Never push directly to `main`, never force-push | Repository rules & review |
| 2 | Run `npm run checks && npm run typecheck && npm test` before every push | `.github/workflows/ci.yml` |
| 3 | Plain, direct English (non-blocking); zero real email addresses, zero contact data, zero secrets | `tools/checks.ts` + `tools/secret_scan.sh` |
| 4 | Shared `@colorado-startups/character-kit` is the only runtime dependency; strict TypeScript (`erasableSyntaxOnly: true`) | `package.json` + `tsconfig.json` |
| 5 | Disclose **Perkules** and **Perkus** as open-source AI-powered Hero Agents from Colorado Startups ([`Colorado-Startups/brand@v6.1.0`](https://github.com/Colorado-Startups/brand/releases/tag/v6.1.0), Decisions 147 and 151 to 154; [`61797e5`](https://github.com/Colorado-Startups/brand/commit/61797e565d68f7ef5d9a32f456411a9963139d07), Decisions 155 and 156; docs head [`f52e518`](https://github.com/Colorado-Startups/brand/commit/f52e51812b95cf82a4bac42d84e92ac3d1a900e5)) | Review |
| 6 | Keep store pricing, Apple/Microsoft signing, private repo names and commercial terms out of this public repo | `tools/checks.ts` private terms |
| 7 | Never expose member redemption codes in SSR, `/api/perks` or `/mcp` | `worker/test/worker.test.ts` |
| 8 | Sign off every commit (`git commit -s`) | `.github/dco.yml` |

## Work tracking

| Work | Home | Required content |
| --- | --- | --- |
| Feature, improvement, substantial refactor | [Board #32](https://github.com/orgs/Colorado-Startups/projects/32) mini-plan card, one per session | Outcome, scope and non-goals, dependencies, testable acceptance, evidence |
| Bug, error, quick fix | Issue in this repo, off the board | Expected vs actual, reproduction, bounded fix, acceptance |
| Complex bug | Issue stays canonical; link any refactor card it needs | Never relabel a defect as a feature |
| Local cleanup | Inside the current card or Issue | Understand callers and cross-file effects first |
| Done work | Leaves the board; merged PRs and releases are the record | Delete history-only cards after moving any still-needed requirement |

Catalog data comes from [`Colorado-Startups/perks`](https://github.com/Colorado-Startups/perks) (Board #16). Wiki source lives in `docs/wiki/` and is pushed to the GitHub Wiki after merge.
