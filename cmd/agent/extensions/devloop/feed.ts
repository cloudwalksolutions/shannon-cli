import type { RunsView } from "./panel.ts";
import type { Exec } from "./command.ts";
import type { PrsView } from "./prs-panel.ts";
import { listPrs, type PrSource } from "./prs.ts";
import { listRuns, type Provider } from "./runs.ts";

export function poll<T>(load: () => Promise<T>, onView: (view: T) => void, everyMs: () => number): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = async () => {
    const view = await load();
    if (stopped) return;
    onView(view);
    timer = setTimeout(next, everyMs());
  };
  next();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export async function loadPrsView(exec: Exec, source: PrSource, searches: string[]): Promise<PrsView> {
  const branch = await currentBranch(exec);
  if ("error" in branch) return { branch: "", error: branch.error };
  try {
    return { branch: branch.name, prs: await listPrs(exec, source, searches) };
  } catch (error) {
    return { branch: branch.name, error: (error as Error).message };
  }
}

export async function loadView(exec: Exec, provider: Provider, chosen?: string): Promise<RunsView> {
  const branch = chosen === undefined ? await currentBranch(exec) : { name: chosen };
  if ("error" in branch) return { branch: "", error: branch.error };
  try {
    return { branch: branch.name, runs: await listRuns(exec, provider, { branch: branch.name }) };
  } catch (error) {
    return { branch: branch.name, error: (error as Error).message };
  }
}

async function currentBranch(exec: Exec): Promise<{ name: string } | { error: string }> {
  const git = await exec("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  return git.code === 0 ? { name: git.stdout.trim() } : { error: git.stderr.trim() };
}
