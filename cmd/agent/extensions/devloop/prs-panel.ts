import type { Prompts } from "./ask.ts";
import { BranchRuns, type BranchRunsHost } from "./branch-runs.ts";
import type { Paint } from "./frame.ts";
import { OutsideChange } from "./outside-change.ts";
import {
  askForNewName,
  buildTellKeys,
  CONFIRM,
  type Key,
  type Look,
  type Panel,
  RowsPanel,
  TELL_KEYS,
} from "./panel.ts";
import { type Polling, poll } from "./poll.ts";
import { type PrRow, PrRows } from "./pr-rows.ts";
import type { PrsView } from "./prs.ts";
import type { PullRequests } from "./pull-requests.ts";
import type { Run } from "./runs.ts";
import { parseSearches, type Scopes } from "./scopes.ts";

export const PRS_KEYS = {
  expand: CONFIRM,
  open: "o",
  logs: "f",
  watch: "w",
  nextScope: "s",
  newScope: "n",
  editScope: "e",
  removeScope: "d",
  ...TELL_KEYS,
  rename: "shift+r",
} as const;

export type PrsHost = BranchRunsHost & {
  pullRequests: Pick<PullRequests, "list" | "open" | "rename">;
  scopes: Pick<Scopes, "findNext" | "resolveName" | "add" | "change" | "remove" | "listSearches">;
  prompts: Prompts;
  openInBrowser(url: string): Promise<string | undefined>;
  redraw(): void;
};

export class PrsPanel extends RowsPanel<PrRow, PrRows> implements Panel {
  readonly name = "prs";
  private shownScope?: string;
  private readonly runsByPr = new Map<string, BranchRuns>();
  private readonly polling: Polling;

  constructor(
    theme: Paint,
    private readonly host: PrsHost,
  ) {
    super(theme, new PrRows(theme));
    this.polling = this.startPoll();
  }

  title(): string {
    return `PRs · ${this.scope}`;
  }

  summary(): string {
    return `PRs ${this.rows.summary(this.scope)}`;
  }

  render(width: number, look: Look): string[] {
    return this.rows.render(width, look);
  }

  handleDoubleClick(): void {
    if (this.rows.chosen()?.run) this.showChosenLogs();
    else this.toggleChosenRuns();
  }

  private readonly showChosenLogs = this.actOnChosenRun((runs, run) => runs.showLogs(run));

  private toggleChosenRuns(): void {
    const chosen = this.rows.chosen();
    if (!chosen) return;
    const { pr } = chosen;
    const runs = this.runsByPr.get(pr.id);
    if (runs) {
      runs.close();
      this.runsByPr.delete(pr.id);
    } else {
      this.runsByPr.set(pr.id, new BranchRuns(this.host, pr.branch, () => this.showRuns()));
    }
    this.showRuns();
  }

  private async openChosen(): Promise<void> {
    const chosen = this.rows.chosen();
    if (!chosen || chosen.note) return;
    const { pr, run } = chosen;
    this.rows.setNote(run ? await this.openRun(run) : await this.host.pullRequests.open(pr));
    this.host.redraw();
  }

  private openRun(run: Run): Promise<string | undefined> {
    return run.url
      ? this.host.openInBrowser(run.url)
      : Promise.resolve(`${run.name} has no page to open`);
  }

  private actOnChosenRun(act: (runs: BranchRuns, run: Run) => void): () => void {
    return () => {
      const chosen = this.rows.chosen();
      const runs = chosen && this.runsByPr.get(chosen.pr.id);
      if (chosen?.run && runs) act(runs, chosen.run);
    };
  }

  keys(): Key[] {
    return [
      { key: PRS_KEYS.expand, hint: "runs", act: () => this.toggleChosenRuns() },
      { key: PRS_KEYS.open, hint: "open", act: () => void this.openChosen() },
      { key: PRS_KEYS.logs, hint: "logs", act: this.showChosenLogs },
      {
        key: PRS_KEYS.watch,
        hint: "watch",
        act: this.actOnChosenRun((runs, run) => runs.toggleWatch(run)),
      },
      ...buildTellKeys({
        tell: this.actOnChosenRun((runs, run) => void runs.tellAgent(run)),
        toggle: this.actOnChosenRun((runs, run) => runs.toggleAutoTell(run)),
      }),
      { key: PRS_KEYS.nextScope, hint: "scope", act: () => this.showNextScope() },
      { key: PRS_KEYS.newScope, hint: "new scope", act: () => void this.addScope() },
      { key: PRS_KEYS.editScope, hint: "edit scope", act: () => void this.editScope() },
      { key: PRS_KEYS.removeScope, hint: "delete scope", act: () => void this.removeScope() },
      { key: PRS_KEYS.rename, hint: "rename", act: () => void this.renameChosenPr() },
    ];
  }

  private async renameChosenPr(): Promise<void> {
    const chosen = this.rows.chosen();
    if (!chosen || chosen.run) return;
    const { prompts, pullRequests } = this.host;
    const { pr } = chosen;
    const title = await askForNewName(prompts, pr.title);
    if (!title) return;
    const change = new OutsideChange(`Rename PR #${pr.id} to "${title}"?`, () =>
      pullRequests.rename(pr, title),
    );
    const outcome = await change.makeOnceConfirmed(prompts);
    switch (outcome.kind) {
      case "made":
        return this.refresh();
      case "failed":
        this.rows.setNote(outcome.reason);
        return this.host.redraw();
    }
  }

  private async removeScope(): Promise<void> {
    const { prompts, scopes } = this.host;
    const { scope } = this;
    if (!(await prompts.confirm(`Remove the scope ${scope}?`))) return;
    const refusal = scopes.remove(scope);
    this.rows.setNote(refusal);
    if (!refusal) this.refresh();
  }

  private async editScope(): Promise<void> {
    const { prompts, scopes } = this.host;
    const { scope } = this;
    const searches = await prompts.askText(
      `Searches of ${scope}, one a line`,
      scopes.listSearches(scope).join("\n"),
    );
    if (searches === undefined) return;
    const refusal = scopes.change(scope, parseSearches(searches));
    this.rows.setNote(refusal);
    if (!refusal) this.refresh();
  }

  private async addScope(): Promise<void> {
    const { prompts, scopes } = this.host;
    const name = await prompts.askText("New scope's name");
    if (name === undefined) return;
    const searches = await prompts.askText(`Searches of ${name}, one a line`, "");
    if (searches === undefined) return;
    const refusal = scopes.add(name.trim(), parseSearches(searches));
    this.rows.setNote(refusal);
    if (!refusal) this.showScope(name.trim());
  }

  isBusy(): boolean {
    return [...this.runsByPr.values()].some((runs) => runs.hasRunning);
  }

  refresh(): void {
    this.polling.restart();
    for (const runs of this.runsByPr.values()) runs.refresh();
  }

  close(): void {
    this.polling.stop();
    for (const runs of this.runsByPr.values()) runs.close();
  }

  private get scope(): string {
    return this.host.scopes.resolveName(this.shownScope);
  }

  private showNextScope(): void {
    this.showScope(this.host.scopes.findNext(this.scope));
  }

  private showScope(scope: string): void {
    this.shownScope = scope;
    this.refresh();
  }

  private startPoll(): Polling {
    const { host } = this;
    const listScope = async (scope: string, signal: AbortSignal) => ({
      ...(await host.pullRequests.list(scope, signal)),
      source: scope,
    });
    return poll(
      (signal) => listScope(this.scope, signal),
      (view) => this.show(view),
      () => host.idleMs,
    );
  }

  private show(view: PrsView): void {
    this.closeRunsOfClosedPrs(view);
    this.rows.showPrs(view);
    this.host.redraw();
  }

  private closeRunsOfClosedPrs({ items }: PrsView): void {
    if (!items) return;
    for (const [id, runs] of this.runsByPr) {
      if (items.some((pr) => pr.id === id)) continue;
      runs.close();
      this.runsByPr.delete(id);
    }
  }

  private showRuns(): void {
    this.rows.showRuns(this.runsByPr);
    this.host.redraw();
  }
}
