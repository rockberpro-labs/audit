import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "./sh";

// Legacy PHP support: short open tags (`<?`, `<?=`) and PHP 7 targets.
export const PHP_EXT = /\.(php[3-8s]?|phtml|inc)$/i;

export type PhpFacts = {
  files: string[];
  target: string; // composer "require.php" constraint, or "unknown (assumed 7)"
  syntaxErrors: { path: string; message: string }[];
  shortTagFiles: string[];
  php8Syntax: { path: string; line: number; construct: string; text: string }[];
  skipped?: string;
};

// Constructs that do not parse/exist on PHP 7.x. Checked on added lines only.
const PHP8: [string, RegExp][] = [
  ["nullsafe ?->", /\?->/],
  ["match expression", /\bmatch\s*\(/],
  ["attribute #[", /^\s*#\[/],
  ["enum", /^\s*(?:final\s+)?enum\s+\w+/],
  ["readonly", /\breadonly\b/],
  ["constructor promotion", /function\s+__construct\s*\([^)]*\b(?:public|protected|private)\s+(?:readonly\s+)?[\w?\\|]*\s*\$/],
  ["union type", /(?:\(|,)\s*[\w\\]+\|[\w\\|]+\s+\$|\)\s*:\s*\??[\w\\]+\|[\w\\|]+/],
  ["mixed/never type", /(?:\)\s*:\s*|\(|,\s*)\??(?:mixed|never)\b/],
  ["php8 str/array fn", /\b(?:str_contains|str_starts_with|str_ends_with|array_is_list|get_debug_type)\s*\(/],
  ["throw expression", /(?:\?\?|\?|:|=>)\s*throw\s/],
  ["trailing comma in params", /,\s*\)\s*(?:\{|:|$)(?=.*function)/],
];

export function phpTarget(root: string): { label: string; legacy: boolean } {
  let constraint = "";
  const p = join(root, "composer.json");
  if (existsSync(p)) {
    try {
      constraint = String(JSON.parse(readFileSync(p, "utf8"))?.require?.php ?? "");
    } catch {}
  }
  if (!constraint) return { label: "unknown (assumed 7)", legacy: true };
  const legacy = !/(?:\^|>=?|~)\s*8|\b8\.\d/.test(constraint);
  return { label: constraint, legacy };
}

export function collectPhp(
  root: string,
  files: { path: string; status: string }[],
  rawDiff: string,
): PhpFacts | null {
  const php = files.filter((f) => f.status !== "deleted" && PHP_EXT.test(f.path)).map((f) => f.path);
  if (php.length === 0) return null;
  const { label, legacy } = phpTarget(root);
  const out: PhpFacts = { files: php, target: label, syntaxErrors: [], shortTagFiles: [], php8Syntax: [] };

  const hasPhp = run(["php", "-v"], root).code === 0;
  if (!hasPhp) out.skipped = "php binary not found: syntax lint skipped";

  for (const path of php) {
    const abs = join(root, path);
    if (!existsSync(abs)) continue;
    const src = readFileSync(abs, "utf8");
    if (/<\?(?!php\b|=|xml)/i.test(src) || /<\?=/.test(src)) out.shortTagFiles.push(path);
    if (hasPhp) {
      // short_open_tag=1 so legacy `<?` files lint instead of passing as inline HTML.
      const r = run(["php", "-d", "short_open_tag=1", "-d", "display_errors=1", "-l", abs], root);
      if (r.code !== 0) {
        const msg = (r.out + r.err).split("\n").find((l) => /error/i.test(l)) ?? "syntax error";
        out.syntaxErrors.push({ path, message: msg.replace(abs, path).trim() });
      }
    }
  }

  if (legacy) {
    let cur = "";
    let line = 0;
    const set = new Set(php);
    for (const l of rawDiff.split("\n")) {
      if (l.startsWith("+++ ")) {
        cur = l.slice(4).replace(/^b\//, "");
        continue;
      }
      const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l);
      if (h) {
        line = Number(h[1]) - 1;
        continue;
      }
      if (l.startsWith("-") || l.startsWith("\\")) continue;
      line++;
      if (!l.startsWith("+") || !set.has(cur)) continue;
      const text = l.slice(1);
      for (const [construct, re] of PHP8) {
        if (re.test(text)) {
          out.php8Syntax.push({ path: cur, line, construct, text: text.trim().slice(0, 160) });
          break;
        }
      }
    }
  }
  return out;
}
