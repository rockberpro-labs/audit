import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type Cmd = { command: string; source: string };
export type Tooling = { test: Cmd[]; typecheck: Cmd[]; lint: Cmd[]; manifests: string[] };

const readJson = (p: string): any => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};
const readText = (p: string): string => {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return "";
  }
};

export function discoverTooling(root: string): Tooling {
  const has = (f: string) => existsSync(join(root, f));
  const t: Tooling = { test: [], typecheck: [], lint: [], manifests: [] };
  const add = (k: "test" | "typecheck" | "lint", command: string, source: string) => {
    if (!t[k].some((c) => c.command === command)) t[k].push({ command, source });
  };

  for (const m of ["package.json", "bun.lock", "bun.lockb", "composer.json", "Cargo.toml", "pyproject.toml", "go.mod", "Makefile", ".gitlab-ci.yml"]) {
    if (has(m)) t.manifests.push(m);
  }
  if (has(".github/workflows")) t.manifests.push(".github/workflows");

  // JS / TS
  const pkg = has("package.json") ? readJson(join(root, "package.json")) : null;
  if (pkg) {
    const pm = has("bun.lock") || has("bun.lockb") ? "bun run" : has("pnpm-lock.yaml") ? "pnpm run" : has("yarn.lock") ? "yarn" : has("package-lock.json") ? "npm run" : "bun run";
    const scripts = pkg.scripts ?? {};
    const pick: Record<"test" | "typecheck" | "lint", string[]> = {
      test: ["test", "test:unit"],
      typecheck: ["typecheck", "type-check", "check-types", "check:types", "tsc"],
      lint: ["lint", "lint:check", "format:check", "check"],
    };
    for (const k of ["test", "typecheck", "lint"] as const)
      for (const s of pick[k]) if (scripts[s]) add(k, `${pm} ${s}`, `package.json scripts.${s}`);
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    if (t.typecheck.length === 0 && has("tsconfig.json") && deps.typescript) add("typecheck", "bunx tsc --noEmit", "tsconfig.json + typescript dep");
  } else if (has("bun.lock") || has("bun.lockb")) add("test", "bun test", "bun lockfile");

  // PHP
  if (has("composer.json")) {
    const scripts = readJson(join(root, "composer.json"))?.scripts ?? {};
    for (const s of ["test", "phpstan", "analyse", "analyze", "lint", "cs", "pint"]) {
      if (scripts[s]) add(s === "test" ? "test" : s === "lint" || s === "cs" || s === "pint" ? "lint" : "typecheck", `composer run ${s}`, `composer.json scripts.${s}`);
    }
    if (has("phpstan.neon") || has("phpstan.neon.dist")) add("typecheck", "vendor/bin/phpstan analyse", "phpstan config");
    if (has("phpunit.xml") || has("phpunit.xml.dist")) add("test", "vendor/bin/phpunit", "phpunit config");
    if (has("vendor/bin/pint")) add("lint", "vendor/bin/pint --test", "vendor/bin/pint");
  }

  // Rust
  if (has("Cargo.toml")) {
    add("typecheck", "cargo check", "Cargo.toml");
    add("test", "cargo test", "Cargo.toml");
    add("lint", "cargo clippy", "Cargo.toml");
  }

  // Python
  const py = has("pyproject.toml") ? readText(join(root, "pyproject.toml")) : "";
  if (py || has("ruff.toml") || has("pytest.ini") || has("mypy.ini")) {
    if (py.includes("[tool.ruff") || has("ruff.toml")) add("lint", "ruff check .", "ruff config");
    if (py.includes("[tool.mypy") || has("mypy.ini")) add("typecheck", "mypy .", "mypy config");
    if (py.includes("[tool.pytest") || has("pytest.ini") || has("tests")) add("test", "pytest", "pytest config / tests dir");
  }

  // Go
  if (has("go.mod")) {
    add("typecheck", "go vet ./...", "go.mod");
    add("test", "go test ./...", "go.mod");
  }

  // Makefile
  if (has("Makefile")) {
    const mk = readText(join(root, "Makefile"));
    for (const [target, k] of [["test", "test"], ["typecheck", "typecheck"], ["lint", "lint"], ["check", "lint"]] as const)
      if (new RegExp(`^${target}\\s*:`, "m").test(mk)) add(k, `make ${target}`, `Makefile target ${target}`);
  }
  return t;
}
