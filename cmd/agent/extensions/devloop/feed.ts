import { type Exec, whyItFailed } from "./command.ts";
import { listPrs, type PrSource, type PrsView } from "./prs.ts";
import { listRuns, type Provider, type RunsView } from "./runs.ts";

type Branch = { name: string } | { error: string };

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
    if (git.code === 0) return { name: git.stdout.trim() };
    return { error: /not a git repository/i.test(git.stderr) ? "Not a git repository" : whyItFailed("git", git) };
  } catch (error) {
    return { error: (error as Error).message };
  }
}
