import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Paint } from "./panel.ts";
import type { Pr } from "./prs.ts";
import { Selection } from "./selection.ts";

const MAX_ROWS = 8;

export type PrsView = { branch: string; prs?: Pr[]; error?: string };

export class PrsPanel {
  focused = false;
  private view: PrsView = { branch: "" };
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

  render(width: number): string[] {
    const { prs, error } = this.view;
    if (error) return wrapTextWithAnsi(this.theme.fg("error", error), width);
    if (!prs) return [this.note("Loading PRs…", width)];
    if (prs.length === 0) return [this.note("No open PRs", width)];
    return this.inView().map((pr) => {
      const mark = pr.branch === this.view.branch ? this.theme.fg("accent", "●") : " ";
      const line = truncateToWidth(`${mark} #${pr.id} ${pr.title}`, width);
      return this.focused && pr === this.chosen() ? this.theme.bg("selectedBg", line) : line;
    });
  }

  invalidate(): void {}

  private inView(): Pr[] {
    const rows = this.pinned();
    const chosen = this.chosen();
    const at = chosen ? rows.indexOf(chosen) : 0;
    this.top = Math.min(Math.max(this.top, at - MAX_ROWS + 1), at);
    return rows.slice(this.top, this.top + MAX_ROWS);
  }

  private pinned(): Pr[] {
    const { branch, prs = [] } = this.view;
    return [...prs.filter((pr) => pr.branch === branch), ...prs.filter((pr) => pr.branch !== branch)];
  }

  private note(text: string, width: number): string {
    return truncateToWidth(this.theme.fg("muted", text), width);
  }
}
