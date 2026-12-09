import type { Paint } from "./frame.ts";
import type { Pr, PrsView } from "./prs.ts";
import { RowList } from "./row-list.ts";

const MESSAGES = { loading: "Loading PRs…", empty: "No open PRs" };

export class PrRows extends RowList<Pr> {
  private currentBranch = "";

  constructor(theme: Paint) {
    super(theme, (pr) => pr.id);
  }

  show({ branch, items, ...listing }: PrsView): void {
    this.currentBranch = branch;
    const isOnBranch = (pr: Pr) => pr.branch === branch;
    super.show({ ...listing, items: items && [...items.filter(isOnBranch), ...items.filter((pr) => !isOnBranch(pr))] });
  }

  summary(scope: string): string {
    return this.summarize((prs) => `${prs.length} ${scope}`);
  }

  render(width: number, look: { focused: boolean; rows: number; isChosenMarked?: boolean }): string[] {
    const chosen = look.isChosenMarked && !look.focused ? this.chosen() : undefined;
    const draft = this.theme.fg("muted", "draft · ");
    return this.renderRows(
      width,
      look,
      MESSAGES,
      (pr) => `${this.drawMarker(pr, pr === chosen)} #${pr.id} ${pr.draft ? draft : ""}${pr.title}`,
    );
  }

  private drawMarker(pr: Pr, isChosen: boolean): string {
    if (pr.branch === this.currentBranch) return this.theme.fg("accent", "●");
    return isChosen ? this.theme.fg("muted", "›") : " ";
  }
}
