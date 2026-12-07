import type { Paint } from "./frame.ts";
import type { Pr, PrsView } from "./prs.ts";
import { RowList } from "./row-list.ts";

const WORDS = { loading: "Loading PRs…", empty: "No open PRs" };

export class PrRows extends RowList<Pr> {
  private currentBranch = "";

  constructor(theme: Paint) {
    super(theme, (pr) => pr.id);
  }

  show({ currentBranch, items, ...listing }: PrsView): void {
    this.currentBranch = currentBranch;
    const here = (pr: Pr) => pr.branch === currentBranch;
    super.show({ ...listing, items: items && [...items.filter(here), ...items.filter((pr) => !here(pr))] });
  }

  summary(scope: string): string {
    return this.summaryOf((prs) => `${prs.length} ${scope}`);
  }

  render(width: number, look: { focused: boolean; rows: number; marked?: boolean }): string[] {
    const chosen = look.marked && !look.focused ? this.chosen() : undefined;
    const draft = this.theme.fg("muted", "draft · ");
    return this.renderEach(
      width,
      look,
      WORDS,
      (pr) => `${this.mark(pr, pr === chosen)} #${pr.id} ${pr.draft ? draft : ""}${pr.title}`,
    );
  }

  private mark(pr: Pr, chosen: boolean): string {
    if (pr.branch === this.currentBranch) return this.theme.fg("accent", "●");
    return chosen ? this.theme.fg("muted", "›") : " ";
  }
}
