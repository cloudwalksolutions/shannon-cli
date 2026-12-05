import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { note, type Paint } from "./frame.ts";
import type { Pr, PrsView } from "./prs.ts";
import { Selection } from "./selection.ts";

const MAX_ROWS = 8;

export class PrsPanel {
  private view: PrsView = { currentBranch: "" };
  private readonly selection = new Selection<Pr>((pr) => pr.id);
  private top = 0;

  constructor(private readonly theme: Paint) {}

  show(view: PrsView): void {
    this.view = view;
    this.selection.set(this.pinned());
  }

  chosen(): Pr | undefined {
    return this.selection.chosen();
  }

  move(delta: number): void {
    this.selection.move(delta);
  }

  render(width: number, { focused }: { focused: boolean }): string[] {
    const { theme } = this;
    const { prs, error, currentBranch } = this.view;
    if (error) return wrapTextWithAnsi(theme.fg("error", error), width);
    if (!prs) return [note(theme, "Loading PRs…", width)];
    if (prs.length === 0) return [note(theme, "No open PRs", width)];
    return this.inView().map((pr) => {
      const mark = pr.branch === currentBranch ? theme.fg("accent", "●") : " ";
      const line = truncateToWidth(`${mark} #${pr.id} ${pr.title}`, width);
      return focused && pr === this.chosen() ? theme.bg("selectedBg", line) : line;
    });
  }

  private inView(): Pr[] {
    const rows = this.pinned();
    const chosen = this.chosen();
    const at = chosen ? rows.indexOf(chosen) : 0;
    this.top = Math.min(Math.max(this.top, at - MAX_ROWS + 1), at);
    return rows.slice(this.top, this.top + MAX_ROWS);
  }

  private pinned(): Pr[] {
    const { currentBranch, prs = [] } = this.view;
    return [...prs.filter((pr) => pr.branch === currentBranch), ...prs.filter((pr) => pr.branch !== currentBranch)];
  }
}
