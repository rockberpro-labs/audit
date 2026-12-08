#!/usr/bin/env bun
// Deterministic fact collector for /audit. Zero deps. JSON on stdout.
import { buildDiff } from "./lib/diff";
import { findCallers } from "./lib/callers";
import { collectPhp } from "./lib/php";
import { evaluateInvariants } from "./lib/invariants";
import { gatherChanges, resolveScope } from "./lib/scope";
import { git } from "./lib/sh";
import { cleanSlips, listSlips, renderTriage, saveSlip } from "./lib/slips";
import { discoverSpecs } from "./lib/specs";
import { discoverTooling } from "./lib/tooling";

const MODES = new Set(["collect", "save", "triage", "clean"]);

function fail(msg: string): never {
  console.error(JSON.stringify({ error: msg }));
  process.exit(2);
}

async function main() {
  let argv = process.argv.slice(2);
  // Accept flag-style modes: --triage / --clean
  argv = argv.map((a) => (a === "--triage" || a === "--clean" ? a.slice(2) : a));
  const mode = MODES.has(argv[0]) ? argv.shift()! : "collect";

  const cwd = process.cwd();
  const top = git(cwd, "rev-parse", "--show-toplevel");
  if (top.code !== 0) fail("not inside a git repository");
  const root = top.out.trim();

  const flag = (name: string) => {
    const i = argv.indexOf(name);
    if (i === -1) return undefined;
    const v = argv[i + 1];
    argv.splice(i, v === undefined || v.startsWith("--") ? 1 : 2);
    return v === undefined || v?.startsWith("--") ? "" : v;
  };
  const bool = (name: string) => {
    const i = argv.indexOf(name);
    if (i !== -1) argv.splice(i, 1);
    return i !== -1;
  };

  if (mode === "triage") {
    console.log(renderTriage(listSlips(root)));
    return;
  }

  if (mode === "clean") {
    const dryRun = bool("--dry-run");
    const all = bool("--all");
    const removed = cleanSlips(root, { all, dryRun, maxAgeDays: 14 });
    console.log(`## Audit Clean (${dryRun ? "dry run, " : ""}${removed.length} slip${removed.length === 1 ? "" : "s"} ${dryRun ? "would be removed" : "removed"})`);
    removed.forEach((s) => console.log(`- \`${s.slug}\` [${s.verdict}]`));
    return;
  }

  if (mode === "save") {
    const slug = argv[0];
    if (!slug) fail("save requires <slug>");
    const body = await Bun.stdin.text();
    if (!body.trim()) fail("save: empty report on stdin");
    const r = saveSlip(root, slug, body);
    console.log(JSON.stringify({ saved: r.path, warning: r.warning }));
    return;
  }

  // collect
  const specArg = flag("--spec");
  bool("--save"); // handled by the skill via `save`
  const scopeArg = argv[0];
  if (specArg === "") fail("--spec requires a path");

  let scope;
  try {
    scope = resolveScope(root, cwd, scopeArg);
  } catch (e) {
    fail((e as Error).message);
  }
  const { files, rawDiff } = gatherChanges(root, scope);
  const changed = files.map((f) => f.path);
  const { diff, truncated } = buildDiff(rawDiff, files);
  const { callers, unreferenced } = findCallers(root, rawDiff, changed);
  const count = (s: string) => files.filter((f) => f.status === s).length;

  const facts = {
    scope,
    summary: {
      modified: count("modified"),
      created: count("created"),
      deleted: count("deleted"),
      core: files.filter((f) => f.category === "core").length,
      test: files.filter((f) => f.category === "test").length,
      config: files.filter((f) => f.category === "config").length,
      noise: files.filter((f) => f.category === "noise").length,
      diffTruncated: truncated,
      empty: files.length === 0,
    },
    files,
    diff,
    callers,
    unreferenced,
    php: collectPhp(root, files, rawDiff),
    tooling: discoverTooling(root),
    specs: discoverSpecs(root, cwd, specArg, changed),
    invariants: evaluateInvariants(root, scope, files, rawDiff),
  };
  console.log(JSON.stringify(facts, null, 2));
}

main();
