## Sponsor or Topic Perk Pull Request

- [ ] `applyUrl` and `sourceUrl` point to first-party `https://` pages
- [ ] `checkedAt` is set to today (`YYYY-MM-DD`)
- [ ] Trap fields (`cardRequired`, `overage`, `expiry`, `trainsOnData`) match the first-party page
- [ ] Zero plaintext `redemptionCode` values are committed to git (exclusive codes enter D1 only via operator sync)
- [ ] `node scripts/discover_verify.ts --self-test` and `node tools/checks.ts` pass
