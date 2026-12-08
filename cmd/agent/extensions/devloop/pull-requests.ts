import { Checkout } from "./checkout.ts";
import { type Commands, type Exec, type Row, readField, readRequiredField, runFilled, runList } from "./command.ts";
import type { Pr, PrSource, PrsView } from "./prs.ts";
import type { Scopes } from "./scopes.ts";

export class PullRequests {
  constructor(
    private readonly source: PrSource,
    private readonly searches: Pick<Scopes, "searchesOf">,
    private readonly commands: Commands,
    private readonly complain: (why: string) => void,
  ) {}

  async list(scope: string, signal?: AbortSignal): Promise<PrsView> {
    const exec = this.commands(signal);
    const searches = this.searches.searchesOf(scope);
    return new Checkout(exec).listOnCurrentBranch(() => this.find(exec, searches));
  }

  open(pr: Pr): Promise<void> {
    return runFilled(this.commands(), this.source.open, { id: pr.id, url: pr.url }).then(
      () => undefined,
      (error: Error) => this.complain(`Couldn't open PR #${pr.id}: ${error.message}`),
    );
  }

  private async find(exec: Exec, searches: string[]): Promise<Pr[]> {
    const found = await Promise.all(searches.map((search) => runList(exec, this.source.list, { search })));
    const prs = new Map<string, Pr>();
    for (const row of found.flat()) {
      const pr = this.toPr(row);
      if (!prs.has(pr.id)) prs.set(pr.id, pr);
    }
    return [...prs.values()];
  }

  private toPr(row: Row): Pr {
    const { list, fields } = this.source;
    const printed = { by: list[0], a: "a PR" };
    return {
      id: readRequiredField(row, fields.id, printed),
      title: readRequiredField(row, fields.title, printed),
      branch: readRequiredField(row, fields.branch, printed),
      url: readField(row, fields.url),
      draft: fields.draft ? row[fields.draft] === true : undefined,
    };
  }
}
