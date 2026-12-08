import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { git } from "./sh";

export type SpecFacts = {
  explicit: { path: string; content: string; truncated: boolean } | null;
  candidates: { path: string; changedInScope: boolean }[];
};

const CANDIDATE = /(^|\/)((docs\/)?(specs?|plans?|adrs?|rfcs?)\/[^/]+\.md|(SPEC|PLAN|ADR|RFC)[^/]*\.md)$/i;
const MAX_SPEC_CHARS = 20_000;

export function discoverSpecs(root: string, cwd: string, explicit: string | undefined, changed: string[]): SpecFacts {
  let ex: SpecFacts["explicit"] = null;
  if (explicit) {
    const p = resolve(cwd, explicit);
    if (!existsSync(p)) throw new Error(`--spec file not found: ${explicit}`);
    const text = readFileSync(p, "utf8");
    ex = { path: explicit, content: text.slice(0, MAX_SPEC_CHARS), truncated: text.length > MAX_SPEC_CHARS };
  }
  const changedSet = new Set(changed);
  const tracked = git(root, "ls-files", "-z").out.split("\0").filter(Boolean);
  const candidates = tracked
    .filter((f) => CANDIDATE.test(f))
    .map((path) => ({ path, changedInScope: changedSet.has(path) }))
    .sort((a, b) => Number(b.changedInScope) - Number(a.changedInScope))
    .slice(0, 20);
  return { explicit: ex, candidates };
}
