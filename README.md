# audit

`/audit` — chief-engineer PR triage for Claude Code. A Bun collector gathers deterministic facts (diff with line numbers, categories, callers, tooling, invariants); the skill turns them into a verdict, 3–5 verbatim risk snippets with insights, and verification evidence. Read-only on source.

Requires: `git`, `bun`. Never npm/npx.

## Install

```
/plugin marketplace add https://github.com/rockberpro-labs/audit.git      # or a local path
/plugin install audit@rockberpro-audit
```

Source: https://github.com/rockberpro-labs/audit

Dev: `git clone https://github.com/rockberpro-labs/audit && claude --plugin-dir ./audit`

## Use

```
/audit [scope] [--spec <path>] [--save]
/audit --triage
/audit --clean
```

Scope: nothing (uncommitted, else HEAD), a commit, a range (`origin/main...HEAD`), or a path.

## Collector

`bun scripts/collect-facts.ts collect [scope] [--spec p]` → JSON. Diff body lines are prefixed with the new-file line number (`   12 ` context, `   13+` added, `     -` removed). Noise files (lockfiles, docs, assets) get header only; large diffs are cut with `[TRUNCATED: N lines omitted in <path>]`.
Also: `save <slug>` (report on stdin), `triage`, `clean [--all] [--dry-run]` (default: APPROVED or >14 days old).

## Invariants (`.audit/rules.md` or `## Audit Invariants` in AGENTS/CLAUDE.md)

Bullet lines. Machine-checked (breach ⇒ BLOCKED): `forbid-path: <glob>`, `forbid-dep: <name>`, `require-pattern: <text> in <glob>`. Any other bullet is free text judged by the model. See `templates/rules.example.md`.

## Limits (v1)

Git repos only. Tooling discovery reads repo-root manifests (no monorepo sub-package detection). Callers are searched in the checked-out tree, not at the audited revision. Optional later: `bun build --compile` for a standalone collector.

## Test

`bun test scripts/`
