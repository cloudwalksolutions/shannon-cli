import { Checkout } from "./checkout.ts";
import {
  type Exec,
  type ExecFactory,
  type Row,
  readField,
  readRequiredField,
  runJsonList,
  runWithVars,
} from "./command.ts";
import type { Pr, PrSource, PrsView } from "./prs.ts";
import type { Scopes } from "./scopes.ts";

export class PullRequests {
  constructor(
    private readonly source: PrSource,
    private readonly scopes: Pick<Scopes, "listSearches">,
    private readonly buildExec: ExecFactory,
    private readonly notifyError: (message: string) => void,
  ) {}

  async list(scope: string, signal?: AbortSignal): Promise<PrsView> {
    const exec = this.buildExec(signal);
    const searches = this.scopes.listSearches(scope);
    return new Checkout(exec).listForCurrentBranch(() => this.search(exec, searches));
  }

  open(pr: Pr): Promise<void> {
    return runWithVars(this.buildExec(), this.source.open, { id: pr.id, url: pr.url }).then(
      () => undefined,
      (error: Error) => this.notifyError(`Couldn't open PR #${pr.id}: ${error.message}`),
    );
  }

  rename(pr: Pr, title: string): Promise<string | undefined> {
    return runWithVars(this.buildExec(), this.source.rename, { id: pr.id, title }).then(
      () => undefined,
      (error: Error) => `Couldn't rename PR #${pr.id}: ${error.message}`,
    );
  }

  private async search(exec: Exec, searches: string[]): Promise<Pr[]> {
    const found = await Promise.all(searches.map((search) => runJsonList(exec, this.source.list, { search })));
    const prs = new Map<string, Pr>();
    for (const row of found.flat()) {
      const pr = this.parsePr(row);
      if (!prs.has(pr.id)) prs.set(pr.id, pr);
    }
    return [...prs.values()];
  }

  private parsePr(row: Row): Pr {
    const { list, fields } = this.source;
    const source = { command: list[0], item: "a PR" };
    return {
      id: readRequiredField(row, fields.id, source),
      title: readRequiredField(row, fields.title, source),
      branch: readRequiredField(row, fields.branch, source),
      url: readField(row, fields.url),
      draft: fields.draft ? row[fields.draft] === true : undefined,
    };
  }
}
