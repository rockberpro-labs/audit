export type Category = "core" | "test" | "config" | "noise";

const NOISE = [
  /(^|\/)(package-lock\.json|bun\.lockb?|yarn\.lock|pnpm-lock\.yaml|composer\.lock|Cargo\.lock|go\.sum|poetry\.lock|Gemfile\.lock|uv\.lock)$/,
  /\.lock$/,
  /\.min\.(js|css)$/,
  /\.(snap|map)$/,
  /\.(png|jpe?g|gif|svg|ico|webp|pdf|woff2?|ttf|eot)$/i,
  /(^|\/)(dist|build|vendor|node_modules|coverage|__snapshots__)\//,
  /\.(md|mdx|txt|rst)$/i,
];
const TEST = [
  /(^|\/)(tests?|__tests__|spec|specs|e2e|fixtures|__fixtures__|testdata)\//,
  /\.(test|spec)\.[a-z]+$/i,
  /_test\.(go|py|rs|php)$/,
  /(^|\/)test_[^/]+\.py$/,
  /Test\.(php|java|kt)$/,
];
const CONFIG = [
  /\.(json|ya?ml|toml|ini|env|cfg|conf|neon|xml)$/i,
  /(^|\/)(Dockerfile|Makefile|\.gitignore|\.editorconfig|\.github\/.*)$/,
  /(^|\/)\.[^/]*rc(\.[a-z]+)?$/,
];

export function classify(path: string): Category {
  if (NOISE.some((r) => r.test(path))) return "noise";
  if (TEST.some((r) => r.test(path))) return "test";
  if (CONFIG.some((r) => r.test(path))) return "config";
  return "core";
}
