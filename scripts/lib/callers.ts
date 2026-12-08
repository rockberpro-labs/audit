import { git } from "./sh";

const SYMBOL_PATTERNS: RegExp[] = [
  /\bexport\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|interface|type|enum|const|let|var)\s+([A-Za-z_$][\w$]*)/,
  /\bpub(?:\([^)]*\))?\s+(?:async\s+)?(?:unsafe\s+)?(?:fn|struct|enum|trait|const|type)\s+([A-Za-z_]\w*)/,
  /^\s*(?:(?:public|protected|private|static|final|abstract)\s+)*function\s+&?([A-Za-z_]\w*)\s*\(/,
  /^\s*(?:(?:final|abstract)\s+)?(?:class|interface|trait)\s+([A-Za-z_]\w*)/,
  /\bpublic\s+(?:static\s+)?(?:final\s+)?[\w<>\[\],?]+\s+([A-Za-z_]\w*)\s*\(/,
  /^\s*(?:async\s+)?def\s+([A-Za-z]\w*)/,
  /^\s*class\s+([A-Za-z_]\w*)/,
  /^func\s+(?:\([^)]*\)\s*)?([A-Z]\w*)/,
];
const ROUTE = /\b(?:get|post|put|patch|delete|route|Route|Get|Post|Put|Patch|Delete|Mapping)\s*\(\s*['"`](\/[^'"`]*)['"`]/;
const STOP = new Set(["main", "index", "default", "constructor", "init", "test", "setup", "run", "list", "data", "name", "type", "value", "props", "self", "this", "true", "false", "null", "void", "string", "number"]);
const MAX_SYMBOLS = 40;
const MAX_MATCHES = 15;

export type CallerEntry = {
  symbol: string;
  kind: "symbol" | "route";
  total: number;
  matches: { path: string; line: number; text: string }[];
};

export function extractSymbols(rawDiff: string): { symbols: string[]; routes: string[] } {
  const symbols = new Set<string>();
  const routes = new Set<string>();
  for (const line of rawDiff.split("\n")) {
    if (!/^[+-](?![+-]{2} )/.test(line)) continue;
    const text = line.slice(1);
    for (const re of SYMBOL_PATTERNS) {
      const m = re.exec(text);
      if (m && m[1].length >= 4 && !STOP.has(m[1])) {
        symbols.add(m[1]);
        break;
      }
    }
    const r = ROUTE.exec(text);
    if (r && r[1].length > 1) routes.add(r[1]);
  }
  return { symbols: [...symbols].slice(0, MAX_SYMBOLS), routes: [...routes].slice(0, MAX_SYMBOLS) };
}

function grep(root: string, term: string, exclude: Set<string>, word: boolean) {
  const r = git(root, "grep", "-n", "-I", "--no-color", ...(word ? ["-w"] : []), "-F", "-e", term);
  const all: CallerEntry["matches"] = [];
  for (const l of r.out.split("\n")) {
    const m = /^(.*?):(\d+):(.*)$/.exec(l);
    if (!m || exclude.has(m[1])) continue;
    all.push({ path: m[1], line: Number(m[2]), text: m[3].trim().slice(0, 160) });
  }
  return all;
}

export function findCallers(root: string, rawDiff: string, changed: string[]): { callers: CallerEntry[]; unreferenced: string[] } {
  const exclude = new Set(changed);
  const { symbols, routes } = extractSymbols(rawDiff);
  const callers: CallerEntry[] = [];
  const unreferenced: string[] = [];
  const add = (term: string, kind: CallerEntry["kind"]) => {
    const all = grep(root, term, exclude, kind === "symbol");
    if (all.length === 0) unreferenced.push(term);
    else callers.push({ symbol: term, kind, total: all.length, matches: all.slice(0, MAX_MATCHES) });
  };
  symbols.forEach((s) => add(s, "symbol"));
  routes.forEach((r) => add(r, "route"));
  return { callers, unreferenced };
}
