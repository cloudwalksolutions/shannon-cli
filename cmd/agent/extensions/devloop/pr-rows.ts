import type { Paint } from "./frame.ts";
import type { Pr, PrsView } from "./prs.ts";
import { RowList } from "./row-list.ts";
import { formatRunRow } from "./run-rows.ts";
import type { Run, RunsView } from "./runs.ts";

const MESSAGES = { loading: "Loading PRs…", empty: "No open PRs" };

const RUN_INDENT = "    ";

export type PrRow = { pr: Pr; run?: Run; note?: string };

export type PrRuns = {
  view: RunsView | undefined;
  isWatched(run: Run): boolean;
  isTelling(run: Run): boolean;
};

type Look = { focused: boolean; spin?: number; rows: number };

function listRunRows(pr: Pr, runs: PrRuns): PrRow[] {
  const { view } = runs;
  if (!view) return [{ pr, note: `Loading runs for ${pr.branch}…` }];
  if (view.error) return [{ pr, note: view.error }];
  if (!view.items?.length) return [{ pr, note: `No runs for ${pr.branch}` }];
  return view.items.map((run) => ({ pr, run }));
}

const readRowKey = ({ pr, run, note }: PrRow) =>
  run ? `${pr.id}/${run.id}` : note ? `${pr.id}/note` : pr.id;

export class PrRows extends RowList<PrRow> {
  private currentBranch = "";
  private prs: PrsView = { branch: "" };
  private runsByPr = new Map<string, PrRuns>();

  constructor(
    theme: Paint,
    private readonly now: () => number = Date.now,
  ) {
    super(theme, readRowKey);
  }

  showPrs(prs: PrsView): void {
    this.prs = prs;
    this.listRows();
  }

  showRuns(runsByPr: Map<string, PrRuns>): void {
    this.runsByPr = runsByPr;
    this.listRows();
  }

  summary(scope: string): string {
    return this.summarize(
      (rows) => `${rows.filter((row) => !row.run && !row.note).length} ${scope}`,
    );
  }

  render(width: number, look: Look): string[] {
    return this.renderRows(width, look, MESSAGES, (row) =>
      this.formatRow(row, width, look.spin ?? 0),
    );
  }

  private formatRow({ pr, run, note }: PrRow, width: number, spin: number): string {
    if (note) return this.theme.fg("muted", `${RUN_INDENT}${note}`);
    if (run) {
      const runs = this.runsByPr.get(pr.id);
      const isWatched = runs?.isWatched(run) ?? false;
      const isTelling = runs?.isTelling(run);
      return formatRunRow(this.theme, run, {
        width,
        spin,
        now: this.now(),
        isWatched,
        isTelling,
        indent: RUN_INDENT,
      });
    }
    const draft = pr.draft ? this.theme.fg("muted", "draft · ") : "";
    return `${this.drawMarker(pr)} #${pr.id} ${draft}${pr.title}`;
  }

  private listRows(): void {
    const { branch, items, ...listing } = this.prs;
    this.currentBranch = branch;
    const isOnBranch = (pr: Pr) => pr.branch === branch;
    const ordered = items && [
      ...items.filter(isOnBranch),
      ...items.filter((pr) => !isOnBranch(pr)),
    ];
    const rows = ordered?.flatMap((pr) => {
      const runs = this.runsByPr.get(pr.id);
      return [{ pr }, ...(runs ? listRunRows(pr, runs) : [])];
    });
    super.show({ ...listing, items: rows });
  }

  private drawMarker(pr: Pr): string {
    return pr.branch === this.currentBranch ? this.theme.fg("accent", "●") : " ";
  }
}
