import type { Paint } from "./frame.ts";
import type { Pr, PrsView } from "./prs.ts";
import { RowList } from "./row-list.ts";

const WORDS = { loading: "Loading PRs…", empty: "No open PRs" };

export class PrRows {
  private currentBranch = "";
  private readonly list: RowList<Pr>;

  constructor(private readonly theme: Paint) {
    this.list = new RowList(theme, (pr) => pr.id);
  }

  show({ currentBranch, items, error }: PrsView): void {
    this.currentBranch = currentBranch;
    const here = (pr: Pr) => pr.branch === currentBranch;
    this.list.show({ items: items && [...items.filter(here), ...items.filter((pr) => !here(pr))], error });
  }

  chosen(): Pr | undefined {
    return this.list.chosen();
  }

  summary(scope: string): string {
    return this.list.summary((prs) => `${prs.length} ${scope}`);
  }

  failure(): string | undefined {
    return this.list.failure();
  }

  position(): string {
    return this.list.position();
  }

  move(delta: number): boolean {
    return this.list.move(delta);
  }

  chooseRow(row: number): boolean {
    return this.list.chooseRow(row);
  }

  toTop(): void {
    this.list.toTop();
  }

  toBottom(): void {
    this.list.toBottom();
  }

  render(width: number, look: { focused: boolean; rows: number; marked?: boolean }): string[] {
    const chosen = look.marked && !look.focused ? this.chosen() : undefined;
    const draft = this.theme.fg("muted", "draft · ");
    return this.list.render(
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
