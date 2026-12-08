import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { matchGlob } from "./glob";
import { fileAtEnd, type FileFact, type Scope } from "./scope";

export type Violation = { rule: string; detail: string };
export type Invariants = { source: string | null; raw: string; machine: string[]; freeText: string[]; violations: Violation[] };

const MANIFESTS = /(^|\/)(package\.json|composer\.json|Cargo\.toml|pyproject\.toml|go\.mod|requirements[^/]*\.txt|Gemfile)$/;

function loadRaw(root: string): { source: string | null; raw: string } {
  const rules = join(root, ".audit/rules.md");
  if (existsSync(rules)) return { source: ".audit/rules.md", raw: readFileSync(rules, "utf8") };
  for (const f of ["AGENTS.md", "CLAUDE.md"]) {
    const p = join(root, f);
    if (!existsSync(p)) continue;
    const m = /^##\s+Audit Invariants\s*$([\s\S]*?)(?=^#{1,2}\s|(?![\s\S]))/m.exec(readFileSync(p, "utf8"));
    if (m) return { source: `${f}#Audit Invariants`, raw: m[1].trim() };
  }
  return { source: null, raw: "" };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function evaluateInvariants(root: string, scope: Scope, files: FileFact[], rawDiff: string): Invariants {
  const { source, raw } = loadRaw(root);
  const machine: string[] = [];
  const freeText: string[] = [];
  const violations: Violation[] = [];

  for (const line of raw.split("\n")) {
    const m = /^\s*[-*]\s+(.*\S)\s*$/.exec(line);
    if (!m) continue;
    const rule = m[1];
    const kv = /^(forbid-path|forbid-dep|require-pattern):\s*(.+)$/.exec(rule);
    if (!kv) {
      freeText.push(rule);
      continue;
    }
    machine.push(rule);
    const [, kind, arg] = kv;

    if (kind === "forbid-path") {
      for (const f of files) if (matchGlob(arg.trim(), f.path)) violations.push({ rule, detail: `${f.status} ${f.path}` });
    } else if (kind === "forbid-dep") {
      const name = arg.trim();
      const re = new RegExp(`(^|[^\\w@/.-])${escape(name)}([^\\w-]|$)`);
      let manifest: string | null = null;
      for (const l of rawDiff.split("\n")) {
        const h = /^diff --git a\/.* b\/(.*)$/.exec(l);
        if (h) manifest = MANIFESTS.test(h[1]) ? h[1] : null;
        else if (manifest && /^\+(?!\+\+ )/.test(l) && re.test(l.slice(1))) violations.push({ rule, detail: `added in ${manifest}: ${l.slice(1).trim()}` });
      }
    } else {
      const idx = arg.lastIndexOf(" in ");
      if (idx === -1) {
        violations.push({ rule, detail: "malformed rule (expected '<pattern> in <glob>')" });
        continue;
      }
      const pattern = arg.slice(0, idx).trim();
      const glob = arg.slice(idx + 4).trim();
      for (const f of files) {
        if (f.status === "deleted" || !matchGlob(glob, f.path)) continue;
        const content = fileAtEnd(root, scope, f.path);
        if (content !== null && !content.includes(pattern)) violations.push({ rule, detail: `${f.path} lacks '${pattern}'` });
      }
    }
  }
  return { source, raw, machine, freeText, violations };
}
