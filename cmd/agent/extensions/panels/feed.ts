import type { RunsView } from "./panel.ts";
import { type Exec, listRuns, type Provider } from "./runs.ts";

export function poll<T>(load: () => Promise<T>, onView: (view: T) => void, everyMs: number): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = async () => {
    const view = await load();
    if (stopped) return;
    onView(view);
    timer = setTimeout(next, everyMs);
  };
  next();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export async function loadView(exec: Exec, provider: Provider): Promise<RunsView> {
  const git = await exec("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (git.code !== 0) return { branch: "", error: git.stderr.trim() };
  const branch = git.stdout.trim();
  try {
    return { branch, runs: await listRuns(exec, provider, { branch }) };
  } catch (error) {
    return { branch, error: (error as Error).message };
  }
}
