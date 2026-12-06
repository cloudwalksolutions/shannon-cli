import { Checkout, listOn } from "./checkout.ts";
import type { Commands } from "./command.ts";
import { type Config, scopesInOrder } from "./config.ts";
import { listPrs, openPr, type Pr, type PrsView } from "./prs.ts";

export class PullRequests {
  readonly scopes: string[];

  constructor(
    private readonly source: Config["prs"],
    private readonly commands: Commands,
    private readonly complain: (why: string) => void,
  ) {
    this.scopes = scopesInOrder(source);
  }

  async list(scope: string, signal?: AbortSignal): Promise<PrsView> {
    const exec = this.commands(signal);
    const searches = this.source.scopes[scope];
    const checkedOut = await new Checkout(exec).currentBranch();
    const { branch, rows, error } = await listOn(checkedOut, () => listPrs(exec, this.source, searches));
    return { currentBranch: branch, prs: rows, error };
  }

  open(pr: Pr): Promise<void> {
    return openPr(this.commands(), this.source, pr).catch((error: Error) =>
      this.complain(`Couldn't open PR #${pr.id}: ${error.message}`),
    );
  }
}
