import type { Paint } from "./frame.ts";
import type { Pr, PrsView } from "./prs.ts";
import { RowList } from "./row-list.ts";

const WORDS = { loading: "Loading PRs…", empty: "No open PRs" };

export class PrsPanel {
  private currentBranch = "";
  private readonly list: RowList<Pr>;

  constructor(private readonly theme: Paint) {
    this.list = new RowList(theme, (pr) => pr.id);
  }

  show({ currentBranch, prs, error }: PrsView): void {
    this.currentBranch = currentBranch;
    const here = (pr: Pr) => pr.branch === currentBranch;
    this.list.show({ items: prs && [...prs.filter(here), ...prs.filter((pr) => !here(pr))], error });
  }

  chosen(): Pr | undefined {
    return this.list.chosen();
  }

  move(delta: number): void {
    this.list.move(delta);
  }

  render(width: number, look: { focused: boolean; rows: number }): string[] {
    return this.list.render(width, look, WORDS, (pr) => {
      const mark = pr.branch === this.currentBranch ? this.theme.fg("accent", "●") : " ";
      return `${mark} #${pr.id} ${pr.title}`;
    });
  }
}
