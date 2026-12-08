# Verdict Rules

**BLOCKED** (return to author) if any:
- A project hard invariant is violated (`invariants.violations` non-empty, or a free-text invariant breached).
- Configured tests, typecheck or static analysis fail on touched code.
- A public contract/signature changed with broken or unverified callers.
- A required spec item is `UNCOVERED` (when a spec applies).

**ATTENTION** (review snippets) if checks pass but:
- Dangerous logic, state/concurrency mutation or fragile shortcuts appear in Critical Snippets, OR
- Non-trivial implicit assumptions or convention drift were introduced, OR
- High-risk boundaries (persistence, auth, external I/O, migrations) were modified.

**APPROVED** only when checks pass, no invariants breached, blast radius contained, and no risky snippets need intervention.
