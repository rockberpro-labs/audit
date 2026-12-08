import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { classify, type Category } from "./classify";
import { git } from "./sh";

export type Scope = {
  kind: "worktree" | "range";
  label: string;
  slug: string;
  range?: string;
  endRev: string | null;
  paths: string[];
};

export type FileFact = {
  path: string;
  status: "created" | "modified" | "deleted";
  additions: number;
  deletions: number;
  binary: boolean;
  category: Category;
};

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "audit"
  );
}

function emptyTree(root: string): string {
  return git(root, "hash-object", "-t", "tree", "/dev/null").out.trim();
}

const hasRev = (root: string, rev: string) => git(root, "rev-parse", "--verify", "-q", rev).code === 0;

export function resolveScope(root: string, cwd: string, arg?: string): Scope {
  if (!hasRev(root, "HEAD")) throw new Error("repository has no commits yet");
  const branch = git(root, "rev-parse", "--abbrev-ref", "HEAD").out.trim();
  const dirty = (paths: string[]) =>
    git(root, "status", "--porcelain", ...(paths.length ? ["--", ...paths] : [])).out.trim() !== "";
  const lastCommit = (paths: string[], label: string): Scope => {
    const range = hasRev(root, "HEAD~1") ? "HEAD~1..HEAD" : `${emptyTree(root)}..HEAD`;
    return { kind: "range", label, slug: slugify(label), range, endRev: "HEAD", paths };
  };

  if (!arg) {
    return dirty([])
      ? { kind: "worktree", label: `uncommitted changes (${branch})`, slug: slugify(`worktree-${branch}`), endRev: null, paths: [] }
      : lastCommit([], `HEAD (${branch})`);
  }

  const abs = resolve(cwd, arg);
  if (existsSync(abs) && !arg.includes("..")) {
    const rel = relative(root, abs) || ".";
    if (rel.startsWith("..")) throw new Error(`path outside repository: ${arg}`);
    const paths = [rel];
    return dirty(paths)
      ? { kind: "worktree", label: `${rel} (uncommitted)`, slug: slugify(`path-${rel}`), endRev: null, paths }
      : lastCommit(paths, `${rel} @ HEAD`);
  }

  if (/\.\.\.?/.test(arg)) {
    const probe = git(root, "diff", "--name-only", arg);
    if (probe.code !== 0) throw new Error(`cannot resolve range '${arg}': ${probe.err.trim()}`);
    const endRev = arg.split(/\.{2,3}/)[1] || "HEAD";
    return { kind: "range", label: arg, slug: slugify(arg), range: arg, endRev, paths: [] };
  }

  if (hasRev(root, `${arg}^{commit}`)) {
    const range = hasRev(root, `${arg}^`) ? `${arg}^..${arg}` : `${emptyTree(root)}..${arg}`;
    return { kind: "range", label: arg, slug: slugify(arg), range, endRev: arg, paths: [] };
  }
  throw new Error(`cannot resolve scope '${arg}' (not a path, commit or range)`);
}

function looksBinary(buf: Buffer): boolean {
  return buf.subarray(0, 8000).includes(0);
}

const MAX_UNTRACKED_BYTES = 200_000;

export function gatherChanges(root: string, s: Scope): { files: FileFact[]; rawDiff: string } {
  const target = s.kind === "worktree" ? ["HEAD"] : [s.range!];
  const ps = s.paths.length ? ["--", ...s.paths] : [];
  const base = ["diff", "--no-renames", "--no-color"];

  const ns = git(root, ...base, "--name-status", "-z", ...target, ...ps);
  const num = git(root, ...base, "--numstat", "-z", ...target, ...ps);
  const diff = git(root, ...base, "-U3", ...target, ...ps);
  for (const r of [ns, num, diff]) if (r.code !== 0) throw new Error(`git diff failed: ${r.err.trim()}`);

  const files = new Map<string, FileFact>();
  const t = ns.out.split("\0").filter(Boolean);
  for (let i = 0; i + 1 < t.length; i += 2) {
    const code = t[i][0];
    const path = t[i + 1];
    files.set(path, {
      path,
      status: code === "A" ? "created" : code === "D" ? "deleted" : "modified",
      additions: 0,
      deletions: 0,
      binary: false,
      category: classify(path),
    });
  }
  for (const rec of num.out.split("\0").filter(Boolean)) {
    const [a, d, ...rest] = rec.split("\t");
    const f = files.get(rest.join("\t"));
    if (!f) continue;
    if (a === "-") f.binary = true;
    else {
      f.additions = Number(a);
      f.deletions = Number(d);
    }
  }

  let rawDiff = diff.out;
  if (s.kind === "worktree") {
    const un = git(root, "ls-files", "--others", "--exclude-standard", "-z", ...ps).out.split("\0").filter(Boolean);
    for (const path of un) {
      if (path.startsWith(".audit/")) continue;
      const full = join(root, path);
      let size = 0;
      try {
        size = statSync(full).size;
      } catch {
        continue;
      }
      const fact: FileFact = { path, status: "created", additions: 0, deletions: 0, binary: false, category: classify(path) };
      if (size > MAX_UNTRACKED_BYTES || looksBinary(readFileSync(full))) {
        fact.binary = true;
        rawDiff += `diff --git a/${path} b/${path}\nnew file mode 100644\n[CONTENT OMITTED: binary or >200KB]\n`;
      } else {
        const d = git(root, "diff", "--no-index", "--no-color", "-U3", "--", "/dev/null", path);
        rawDiff += d.out.endsWith("\n") ? d.out : d.out + "\n";
        fact.additions = readFileSync(full, "utf8").split("\n").length - (readFileSync(full, "utf8").endsWith("\n") ? 1 : 0);
      }
      files.set(path, fact);
    }
  }
  return { files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)), rawDiff };
}

export function fileAtEnd(root: string, s: Scope, path: string): string | null {
  if (s.kind === "worktree") {
    try {
      return readFileSync(join(root, path), "utf8");
    } catch {
      return null;
    }
  }
  const r = git(root, "show", `${s.endRev}:${path}`);
  return r.code === 0 ? r.out : null;
}
