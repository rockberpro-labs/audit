import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./sh";
import { slugify } from "./scope";

const VERDICT = /\*\*Verdict:\*\*\s*\[?(BLOCKED|ATTENTION|APPROVED)\]?\s*(?:[—–-]+\s*(.*))?$/m;
const ORDER = { BLOCKED: 0, ATTENTION: 1, APPROVED: 2 } as const;
type Verdict = keyof typeof ORDER;

const dir = (root: string) => join(root, ".audit");

export type Slip = { slug: string; file: string; verdict: Verdict; reason: string; mtimeMs: number };

export function ensureGitignore(root: string): string | null {
  const tracked = git(root, "ls-files", ".audit").out.trim();
  const gi = join(root, ".gitignore");
  const text = existsSync(gi) ? readFileSync(gi, "utf8") : "";
  if (!/^\/?\.audit\/?\s*$/m.test(text)) appendFileSync(gi, (text && !text.endsWith("\n") ? "\n" : "") + ".audit/\n");
  return tracked ? "WARNING: .audit/ files are tracked by git; run `git rm -r --cached .audit` to stop tracking them." : null;
}

export function saveSlip(root: string, slug: string, content: string): { path: string; warning: string | null } {
  mkdirSync(dir(root), { recursive: true });
  const file = join(dir(root), `${slugify(slug)}.md`);
  writeFileSync(file, content.endsWith("\n") ? content : content + "\n");
  return { path: file, warning: ensureGitignore(root) };
}

export function listSlips(root: string): Slip[] {
  if (!existsSync(dir(root))) return [];
  const slips: Slip[] = [];
  for (const name of readdirSync(dir(root))) {
    if (!name.endsWith(".md") || name === "rules.md") continue;
    const file = join(dir(root), name);
    const m = VERDICT.exec(readFileSync(file, "utf8"));
    if (!m) continue;
    slips.push({ slug: name.slice(0, -3), file: `.audit/${name}`, verdict: m[1] as Verdict, reason: (m[2] ?? "").trim() || "(no reason given)", mtimeMs: statSync(file).mtimeMs });
  }
  return slips.sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || b.mtimeMs - a.mtimeMs);
}

export function renderTriage(slips: Slip[]): string {
  const lines = [`## Audit Batch Triage (${slips.length} pending PRs / slips)`];
  slips.forEach((s, i) => lines.push(`${i + 1}. **[${s.verdict}]** \`${s.slug}\` — ${s.reason} (\`${s.file}\`)`));
  return lines.join("\n");
}

export function cleanSlips(root: string, opts: { all: boolean; dryRun: boolean; maxAgeDays: number }): Slip[] {
  const cutoff = Date.now() - opts.maxAgeDays * 86_400_000;
  const victims = listSlips(root).filter((s) => opts.all || s.verdict === "APPROVED" || s.mtimeMs < cutoff);
  if (!opts.dryRun) for (const s of victims) rmSync(join(root, s.file));
  return victims;
}
