export type RunResult = { code: number; out: string; err: string };

export function run(args: string[], cwd: string, input?: string): RunResult {
  const p = Bun.spawnSync(args, {
    cwd,
    stdin: input === undefined ? undefined : new TextEncoder().encode(input),
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode ?? 1, out: p.stdout.toString(), err: p.stderr.toString() };
}

export const git = (cwd: string, ...args: string[]) => run(["git", ...args], cwd);
