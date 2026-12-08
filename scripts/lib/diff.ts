import type { FileFact } from "./scope";

/**
 * Prefix body lines with the new-file line number:
 *   `  12 ` context, `  13+` added, `     -` removed (no number).
 * Headers (`diff --git`, `@@`, ...) are untouched.
 */
export function annotate(raw: string): string[] {
  const out: string[] = [];
  let n = 0;
  let inHunk = false;
  for (const line of raw.split("\n")) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
      out.push(line);
    } else if (line.startsWith("@@")) {
      const m = /\+(\d+)/.exec(line);
      n = m ? Number(m[1]) : 0;
      inHunk = true;
      out.push(line);
    } else if (inHunk && line.startsWith("+")) out.push(`${String(n++).padStart(5)}+${line.slice(1)}`);
    else if (inHunk && line.startsWith("-")) out.push(`     -${line.slice(1)}`);
    else if (inHunk && line.startsWith(" ")) out.push(`${String(n++).padStart(5)} ${line.slice(1)}`);
    else if (line !== "" || out.length === 0) out.push(line);
  }
  return out;
}

type Section = { path: string; lines: string[] };

function sections(lines: string[]): Section[] {
  const res: Section[] = [];
  for (const l of lines) {
    const m = /^diff --git a\/.* b\/(.*)$/.exec(l);
    if (m) res.push({ path: m[1], lines: [l] });
    else res.at(-1)?.lines.push(l);
  }
  return res;
}

export function buildDiff(raw: string, files: FileFact[], perFile = 300, total = 2000): { diff: string; truncated: boolean } {
  const cat = new Map(files.map((f) => [f.path, f.category]));
  let budget = total;
  let truncated = false;
  const out: string[] = [];

  for (const sec of sections(annotate(raw))) {
    const firstHunk = sec.lines.findIndex((l) => l.startsWith("@@"));
    const header = firstHunk === -1 ? sec.lines : sec.lines.slice(0, firstHunk);
    const body = firstHunk === -1 ? [] : sec.lines.slice(firstHunk);
    out.push(...header);

    if (body.length === 0) continue;
    if (cat.get(sec.path) === "noise") {
      out.push(`[NOISE: diff body omitted for ${sec.path} (${body.length} lines)]`);
      continue;
    }

    const hunks: string[][] = [];
    for (const l of body) {
      if (l.startsWith("@@")) hunks.push([l]);
      else hunks.at(-1)!.push(l);
    }
    let used = 0;
    let kept = 0;
    for (const h of hunks) {
      const room = Math.min(perFile - used, budget);
      if (h.length <= room) {
        out.push(...h);
        used += h.length;
        budget -= h.length;
        kept++;
      } else {
        if (kept === 0 && room > 0) {
          out.push(...h.slice(0, room));
          used += room;
          budget -= room;
        }
        break;
      }
    }
    const omitted = body.length - used;
    if (omitted > 0) {
      truncated = true;
      out.push(`[TRUNCATED: ${omitted} lines omitted in ${sec.path}]`);
    }
  }
  return { diff: out.join("\n"), truncated };
}
