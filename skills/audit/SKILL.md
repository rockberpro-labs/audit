---
name: audit
description: Chief-engineer PR triage. Use when the user types /audit or asks to triage/audit a diff, commit, range, PR branch or path. Produces a verdict, signal/noise map, 3-5 verbatim risk snippets with insights, blast radius and verification evidence. Read-only on source.
argument-hint: "[scope] [--spec <path>] [--save] | --triage | --clean"
allowed-tools: Bash(bun:*), Bash(git:*), Read, Grep, Glob
---

# /audit

Read-only. Never edit production code, apply patches or commit. Zero preamble, zero flattery, no paraphrasing of obvious code. Insights over summaries.

Collector: `bun ${CLAUDE_PLUGIN_ROOT}/scripts/collect-facts.ts`

## Modes

- `--triage` → run `bun ${CLAUDE_PLUGIN_ROOT}/scripts/collect-facts.ts triage` and print its stdout verbatim. Stop.
- `--clean` → run `... clean` and print its stdout. Stop.
- otherwise → pipeline below. Parse `--spec <path>` and `--save` out of the args; the rest is `scope`.

## Pipeline

1. **collect** — run `... collect [scope] [--spec <path>]` (omit scope for default). Parse the JSON: `scope`, `files`, `diff`, `callers`, `tooling`, `specs`, `invariants`. All file lists, line numbers, callers and tooling come from this JSON, never from guesswork. Diff body lines carry the new-file line number (`   12 ` context, `   13+` added, `     -` removed; no number). Noise files show `[NOISE: ...]`. If `diff` contains `[TRUNCATED`, Read the omitted files directly for hotspots.
2. **verify** — run only commands listed in `tooling` (typecheck, lint, tests relevant to touched modules). Never invent commands. If none, report `NOT CONFIGURED` / `NOT RUN` with the concrete reason. Non-destructive only.
   **PHP** — if `php` is non-null: legacy code. Short open tags (`<?`, `<?=`) are valid here; never flag them or suggest `<?php` rewrites. `php.syntaxErrors` ⇒ `BLOCKED`. `php.php8Syntax` lines (added code that breaks on PHP 7, e.g. `match`, `?->`, attributes, constructor promotion, `str_contains`) are RISK snippets unless `php.target` allows 8. Do not suggest PHP 8-only idioms or `declare(strict_types=1)` unless an invariant requires it.
3. **trace** — `invariants.violations` (machine-checked) non-empty ⇒ verdict `BLOCKED`. Also evaluate `invariants.freeText` rules against the diff. If a spec exists (`--spec` or `specs`), map requirement → `file:line` → test; flag `UNCOVERED` / `ORPHAN`. No spec: judge cohesion against apparent intent and neighbouring conventions; no tables.
4. **triage** — evaluate five axes: dangerous/high-leverage code; blast radius & contracts (use `callers`); implicit decisions & shortcuts; architectural/convention drift; skippable noise. Pick the top 3–5 snippets.
5. **report** — render exactly per [references/output-contract.md](references/output-contract.md), 60–110 lines. Verdict per [references/verdict-rules.md](references/verdict-rules.md). If `--save`, pipe the final report to `... save <scope-slug>` (slug = `scope.slug` from the JSON).

## Snippet rules

- 5–15 lines, **verbatim from disk** at the stated `file:start-end` (Read the file to confirm line numbers; do not copy from memory).
- Tag: RISK | CONTRACT | STATE | SHORTCUT.
- Each needs an **Insight** (why it fails, breaks callers, or hurts maintainability — never what the syntax does) and a **Question / Action for Author**.
