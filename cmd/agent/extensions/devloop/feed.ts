import { type Exec, whyItFailed } from "./command.ts";
import { listPrs, type PrSource, type PrsView } from "./prs.ts";
import { listRuns, type Provider, type RunsView } from "./runs.ts";

type Branch = { name: string } | { error: string };

export function poll<T>(
  load: (signal: AbortSignal) => Promise<T>,
  onView: (view: T) => void,
  everyMs: () => number,
): () => void {
  const stopping = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = async () => {
    const loaded = await load(stopping.signal).then(
      (view) => ({ view }),
      () => undefined,
    );
    if (stopping.signal.aborted) return;
    if (loaded) onView(loaded.view);
    timer = setTimeout(next, everyMs());
  };
  next();
  return () => {
    stopping.abort();
    clearTimeout(timer);
  };
}

export async function loadPrsView(exec: Exec, source: PrSource, searches: string[]): Promise<PrsView> {
  const { branch, rows, error } = await listOn(await currentBranch(exec), () => listPrs(exec, source, searches));
  return { currentBranch: branch, prs: rows, error };
}

export async function loadRunsView(exec: Exec, provider: Provider, chosen?: string): Promise<RunsView> {
  const asked = chosen === undefined ? await currentBranch(exec) : { name: chosen };
  const { branch, rows, error } = await listOn(asked, (name) => listRuns(exec, provider, name));
  return { branch, runs: rows, error };
}

async function listOn<T>(
  branch: Branch,
  list: (name: string) => Promise<T[]>,
): Promise<{ branch: string; rows?: T[]; error?: string }> {
  if ("error" in branch) return { branch: "", error: branch.error };
  try {
    return { branch: branch.name, rows: await list(branch.name) };
  } catch (error) {
    return { branch: branch.name, error: (error as Error).message };
  }
}

async function currentBranch(exec: Exec): Promise<Branch> {
  try {
    const git = await exec("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
    return git.code === 0 ? { name: git.stdout.trim() } : { error: whyItFailed("git", git) };
  } catch (error) {
    return { error: (error as Error).message };
  }
}
