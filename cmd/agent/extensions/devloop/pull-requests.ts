import type { Commands } from "./command.ts";
import { type Config, scopesInOrder } from "./config.ts";
import { loadPrsView } from "./feed.ts";
import { openPr, type Pr, type PrsView } from "./prs.ts";

export class PullRequests {
  readonly scopes: string[];

  constructor(
    private readonly source: Config["prs"],
    private readonly commands: Commands,
    private readonly complain: (why: string) => void,
  ) {
    this.scopes = scopesInOrder(source);
  }

  list(scope: string, signal?: AbortSignal): Promise<PrsView> {
    return loadPrsView(this.commands(signal), this.source, this.source.scopes[scope]);
  }

  open(pr: Pr): Promise<void> {
    return openPr(this.commands(), this.source, pr).catch((error: Error) =>
      this.complain(`Couldn't open PR #${pr.id}: ${error.message}`),
    );
  }
}
