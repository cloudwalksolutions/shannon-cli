import { describeFailure, type Exec } from "./command.ts";
import type { Listing } from "./row-list.ts";

export type Branch = { name: string } | { error: string };

const ON_NO_BRANCH = "HEAD";

const branchNamed = (name: string): Branch =>
  name === ON_NO_BRANCH ? { error: "No branch is checked out" } : { name };

export class Checkout {
  constructor(private readonly exec: Exec) {}

  async currentBranch(): Promise<Branch> {
    try {
      const git = await this.exec("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
      if (git.code === 0) return branchNamed(git.stdout.trim());
      return { error: /not a git repository/i.test(git.stderr) ? "Not a git repository" : describeFailure("git", git) };
    } catch (error) {
      return { error: (error as Error).message };
    }
  }

  async listOnCurrentBranch<T>(list: (name: string) => Promise<T[]>): Promise<{ branch: string } & Listing<T>> {
    return listOn(await this.currentBranch(), list);
  }
}

export async function listOn<T>(
  branch: Branch,
  list: (name: string) => Promise<T[]>,
): Promise<{ branch: string } & Listing<T>> {
  if ("error" in branch) return { branch: "", error: branch.error };
  try {
    return { branch: branch.name, items: await list(branch.name) };
  } catch (error) {
    return { branch: branch.name, error: (error as Error).message };
  }
}
