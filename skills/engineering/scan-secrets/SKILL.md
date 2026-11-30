---
name: scan-secrets
description: Scans git changes for leaked secrets, credentials, and tokens with gitleaks. Use when you need to "check for secrets", "scan for credentials", or "review security" before a commit or a document is minted.
---

# Scan Secrets

## When to use

- Before a commit — scan the staged changes.
- Before a document is minted — scan the files a README, example, or sample config is copied from.
- During code review — scan the most recent commit.

## When NOT to use

- Auditing dependency vulnerabilities or supply-chain risk — gitleaks scans your code, not your dependencies.
- Reviewing authentication or authorisation logic — use a manual code review.
- Scanning the whole history for the first time — run `gitleaks detect --full` separately.

## Workflow

1. Check gitleaks is installed with `gitleaks version`; if it is missing, install it: `{{PATH:skills/engineering/scan-secrets/scripts/install-gitleaks.sh}}`.
2. Choose the scope and run the scan: staged changes `gitleaks protect --staged -v`, the most recent commit `gitleaks detect --log-opts "HEAD~1..HEAD" -v`, or a ref range `gitleaks detect --log-opts "<from>..<to>" -v`.
3. Read the exit code. `0` is PASS. `1` is FAIL, and each finding names its file, line, and rule — remove the secret before the commit or the document is minted.

## Verification checklist

- [ ] Gitleaks is installed and available
- [ ] The scan ran at a scope that matches the change, and its verdict is recorded
- [ ] Every FAIL finding is resolved, and nothing is committed, pushed, or documented with an unresolved secret
