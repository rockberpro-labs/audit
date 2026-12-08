import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const SCRIPT = join(import.meta.dir, "collect-facts.ts");
let repo: string;

const sh = (cmd: string[], input?: string) => {
  const p = Bun.spawnSync(cmd, { cwd: repo, stdin: input ? new TextEncoder().encode(input) : undefined, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
};
const git = (...a: string[]) => sh(["git", ...a]);
const write = (path: string, content: string) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), content);
};
const commit = (msg: string) => {
  git("add", "-A");
  git("commit", "-q", "-m", msg);
};
const audit = (...args: string[]) => sh(["bun", SCRIPT, ...args]);
const collect = (...args: string[]) => JSON.parse(audit("collect", ...args).out);

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "audit-test-"));
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  git("config", "commit.gpgsign", "false");
  write("src/billing.ts", "export function charge(a: number) {\n  return a;\n}\n");
  write("src/user.ts", 'import { charge } from "./billing";\nexport const run = () => charge(1);\n');
  commit("init");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("scope + files", () => {
  test("dirty tree: modified + untracked, categorised", () => {
    write("src/billing.ts", "export function charge(a: number, b: number) {\n  return a + b;\n}\n");
    write("src/new.ts", "export const x = 1;\n");
    write("tests/billing.test.ts", "test('x', () => {});\n");
    write("bun.lock", "lock\n");
    const f = collect();
    expect(f.scope.kind).toBe("worktree");
    const by = Object.fromEntries(f.files.map((x: any) => [x.path, x]));
    expect(by["src/billing.ts"]).toMatchObject({ status: "modified", category: "core", additions: 2, deletions: 2 });
    expect(by["src/new.ts"]).toMatchObject({ status: "created", category: "core", additions: 1 });
    expect(by["tests/billing.test.ts"].category).toBe("test");
    expect(by["bun.lock"].category).toBe("noise");
    expect(f.diff).toContain("[NOISE: diff body omitted for bun.lock");
    expect(f.diff).toMatch(/\s+2\+\s+return a \+ b;/);
  });

  test("clean tree falls back to HEAD~1..HEAD (or root commit)", () => {
    const f = collect();
    expect(f.scope.range).toContain("..HEAD");
    expect(f.files.map((x: any) => x.path).sort()).toEqual(["src/billing.ts", "src/user.ts"]);
    expect(f.files.every((x: any) => x.status === "created")).toBe(true);
  });

  test("range and single commit; deleted status", () => {
    git("checkout", "-q", "-b", "feat");
    git("rm", "-q", "src/user.ts");
    write("src/extra.ts", "export const y = 2;\n");
    commit("feat");
    const r = collect("main...HEAD");
    expect(r.files.map((x: any) => [x.path, x.status]).sort()).toEqual([["src/extra.ts", "created"], ["src/user.ts", "deleted"]]);
    const c = collect("HEAD");
    expect(c.scope.range).toBe("HEAD^..HEAD");
    expect(c.summary).toMatchObject({ created: 1, deleted: 1 });
  });

  test("path scope", () => {
    write("src/billing.ts", "export function charge() {}\n");
    write("other/x.ts", "export const z = 1;\n");
    const f = collect("src");
    expect(f.files.map((x: any) => x.path)).toEqual(["src/billing.ts"]);
  });

  test("bad scope errors with exit code 2", () => {
    const r = audit("collect", "nope-nothing");
    expect(r.code).toBe(2);
    expect(r.err).toContain("cannot resolve scope");
  });
});

describe("diff", () => {
  test("annotates new-file line numbers and truncates with marker", () => {
    const big = Array.from({ length: 800 }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n";
    write("src/big.ts", big);
    const f = collect();
    expect(f.diff).toMatch(/\[TRUNCATED: \d+ lines omitted in src\/big\.ts\]/);
    expect(f.diff).toContain("diff --git a/src/big.ts b/src/big.ts");
    expect(f.summary.diffTruncated).toBe(true);
  });
});

describe("callers", () => {
  test("finds external callers of changed exports, excludes changed files", () => {
    write("src/billing.ts", "export function charge(a: number, b: number) {\n  return a + b;\n}\n");
    const f = collect();
    const c = f.callers.find((x: any) => x.symbol === "charge");
    expect(c).toBeDefined();
    expect([...new Set(c.matches.map((m: any) => m.path))]).toEqual(["src/user.ts"]);
  });

  test("symbol with no external callers is listed as unreferenced", () => {
    write("src/billing.ts", "export function refundAll() {}\n");
    expect(collect().unreferenced).toContain("refundAll");
  });
});

describe("tooling", () => {
  test("detects package scripts, bun runner and tsc", () => {
    write("package.json", JSON.stringify({ scripts: { test: "bun test", lint: "eslint ." }, devDependencies: { typescript: "5" } }));
    write("tsconfig.json", "{}");
    write("bun.lock", "");
    const t = collect().tooling;
    expect(t.test.map((c: any) => c.command)).toContain("bun run test");
    expect(t.lint.map((c: any) => c.command)).toContain("bun run lint");
    expect(t.typecheck.map((c: any) => c.command)).toContain("bunx tsc --noEmit");
  });

  test("detects PHP / Rust / Python / Go", () => {
    write("composer.json", JSON.stringify({ scripts: { test: "phpunit" } }));
    write("phpstan.neon", "");
    write("Cargo.toml", "[package]\n");
    write("pyproject.toml", "[tool.ruff]\n[tool.pytest.ini_options]\n");
    write("go.mod", "module x\n");
    const t = collect().tooling;
    const all = [...t.test, ...t.typecheck, ...t.lint].map((c: any) => c.command);
    for (const c of ["composer run test", "vendor/bin/phpstan analyse", "cargo check", "ruff check .", "pytest", "go test ./..."]) expect(all).toContain(c);
  });
});

describe("invariants", () => {
  test("forbid-path breach is reported", () => {
    write(".audit/rules.md", "# Audit Invariants\n- forbid-path: migrations/applied/**\n");
    write("migrations/applied/001.sql", "select 1;\n");
    const inv = collect().invariants;
    expect(inv.violations).toHaveLength(1);
    expect(inv.violations[0].detail).toContain("migrations/applied/001.sql");
  });

  test("forbid-dep and require-pattern", () => {
    write("AGENTS.md", "# Agents\n\n## Audit Invariants\n- forbid-dep: lodash\n- require-pattern: declare(strict_types=1) in **/*.php\n- Keep controllers thin.\n\n## Other\n- ignored\n");
    write("package.json", JSON.stringify({ dependencies: { lodash: "4" } }));
    write("src/a.php", "<?php\necho 1;\n");
    write("src/b.php", "<?php\ndeclare(strict_types=1);\n");
    const inv = collect().invariants;
    expect(inv.source).toBe("AGENTS.md#Audit Invariants");
    expect(inv.freeText).toEqual(["Keep controllers thin."]);
    const rules = inv.violations.map((v: any) => v.rule).sort();
    expect(rules).toEqual(["forbid-dep: lodash", "require-pattern: declare(strict_types=1) in **/*.php"]);
    expect(inv.violations.find((v: any) => v.rule.startsWith("require"))!.detail).toContain("src/a.php");
  });

  test("no rules => no violations", () => {
    write("src/x.ts", "export const q = 1;\n");
    expect(collect().invariants.violations).toEqual([]);
  });
});

describe("specs", () => {
  test("explicit spec content + candidates", () => {
    write("docs/specs/billing.md", "# Billing spec\n");
    const f = collect("--spec", "docs/specs/billing.md");
    expect(f.specs.explicit.content).toContain("Billing spec");
  });
});

describe("slips", () => {
  const report = (v: string, why: string) => `## Audit: x\n\n### 1. Executive Decision Brief\n- **Verdict:** ${v} — ${why}\n`;

  test("save writes slip, gitignores .audit/, triage orders by severity, clean removes", () => {
    sh(["bun", SCRIPT, "save", "pr-ok"], report("APPROVED", "safe"));
    sh(["bun", SCRIPT, "save", "pr-bad"], report("BLOCKED", "invariant breach"));
    sh(["bun", SCRIPT, "save", "pr-mid"], report("ATTENTION", "auth touched"));
    expect(readFileSync(join(repo, ".gitignore"), "utf8")).toContain(".audit/");
    const t = audit("triage").out.trim().split("\n");
    expect(t[0]).toBe("## Audit Batch Triage (3 pending PRs / slips)");
    expect(t[1]).toBe("1. **[BLOCKED]** `pr-bad` — invariant breach (`.audit/pr-bad.md`)");
    expect(t[2]).toContain("**[ATTENTION]** `pr-mid`");
    expect(t[3]).toContain("**[APPROVED]** `pr-ok`");

    audit("clean");
    expect(audit("triage").out).toContain("(2 pending");
    audit("clean", "--all");
    expect(audit("triage").out).toContain("(0 pending");
  });

  test("rules.md is never treated as a slip", () => {
    write(".audit/rules.md", "- Verdict: nope\n");
    expect(audit("triage").out).toContain("(0 pending");
  });

  test("slips are not reported as untracked changes", () => {
    sh(["bun", SCRIPT, "save", "pr-x"], report("APPROVED", "ok"));
    write("src/billing.ts", "export function charge() {}\n");
    expect(collect().files.map((f: any) => f.path)).not.toContain(".audit/pr-x.md");
  });
});
