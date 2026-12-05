import type { Paint } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { RowList } from "./row-list.ts";
import type { Run, RunsView } from "./runs.ts";

type Look = { focused: boolean; spin: number; rows: number; watched?: string };

export class RunsPanel {
  private branch = "";
  private readonly list: RowList<Run>;

  constructor(private readonly theme: Paint) {
    this.list = new RowList(theme, (run) => run.id);
  }

  show({ branch, runs, error }: RunsView): void {
    this.branch = branch;
    this.list.show({ items: runs, error });
  }

  move(delta: number): void {
    this.list.move(delta);
  }

  chosen(): Run | undefined {
    return this.list.chosen();
  }

  render(width: number, look: Look): string[] {
    const { theme, branch } = this;
    const words = { loading: `Loading runs for ${branch}…`, empty: `No runs for ${branch}` };
    return this.list.render(width, look, words, (run) => {
      const watching = run.id === look.watched ? theme.fg("muted", " · watching") : "";
      return `${statusIcon(theme, run.status, look.spin)} ${run.name}${watching}`;
    });
  }
}
