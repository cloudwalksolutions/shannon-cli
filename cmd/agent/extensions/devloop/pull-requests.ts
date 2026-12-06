import { Checkout, listOn } from "./checkout.ts";
import type { Commands } from "./command.ts";
import { listPrs, openPr, type Pr, type PrSource, type PrsView } from "./prs.ts";
import type { Scopes } from "./scopes.ts";

export class PullRequests {
  constructor(
    private readonly source: PrSource,
    private readonly searches: Pick<Scopes, "names" | "searchesOf">,
    private readonly commands: Commands,
    private readonly complain: (why: string) => void,
  ) {}

  get scopes(): string[] {
    return this.searches.names();
  }

  async list(scope: string, signal?: AbortSignal): Promise<PrsView> {
    const exec = this.commands(signal);
    const searches = this.searches.searchesOf(scope);
    const checkedOut = await new Checkout(exec).currentBranch();
    const { branch, ...listing } = await listOn(checkedOut, () => listPrs(exec, this.source, searches));
    return { currentBranch: branch, ...listing };
  }

  open(pr: Pr): Promise<void> {
    return openPr(this.commands(), this.source, pr).catch((error: Error) =>
      this.complain(`Couldn't open PR #${pr.id}: ${error.message}`),
    );
  }
}
