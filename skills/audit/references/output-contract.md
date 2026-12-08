# Output Contract

Respond strictly with this structure (60–110 lines total).

````markdown
## Audit: <evaluated scope>

### 1. Executive Decision Brief
- **Verdict:** [APPROVED | ATTENTION | BLOCKED] — <1 direct sentence: approve, inspect hotspots, or return to author>
- **Scope:** <N modified, N created, N deleted files> (<X> core logic, <Y> tests/noise) | **Spec:** <path or "none">
- **Invariant Violations:** <count and rule name, or "none">

### 2. Signal vs. Noise Map
- **Core Changes:**
  - `path/to/file.ext` — [CREATED | MODIFIED | DELETED]: <objective role in 1 line>
- **Low-Risk / Skippable:** <grouping of tests, formatting, lockfiles, boilerplate, or "none">

### 3. Critical Snippets & Insights (Top 3–5)

#### 1. `path/to/file.ext:start-end` (`SymbolOrBlockName`) — [RISK | CONTRACT | STATE | SHORTCUT]
```<lang>
<verbatim 5–15 lines from the target file>
```
- **Insight:** <why it can fail, break callers, or hurt maintainability>
- **Question / Action for Author:** <1 concrete check, or "Verify caller X">

### 4. Blast Radius, Implicit Decisions & Traceability
- **[INVARIANT | BLAST-RADIUS | ASSUMPTION | DEVIATION]** `path/to/file.ext:line` — <point>
(If a spec exists: compact Spec -> Code -> Test table, UNCOVERED/ORPHAN flags. Omit otherwise.)

### 5. Verification Evidence
- **Tests:** [PASSED | FAILED | NOT RUN] (`<command>` or reason)
- **Static Analysis / Types / Lint:** [PASSED | FAILED | NOT CONFIGURED] (`<command>`)
````

The Verdict line must be exactly `- **Verdict:** <VERDICT> — ...` (the `--triage` parser reads it).
