import { type Paint, spread } from "./frame.ts";
import { statusIcon } from "./icons.ts";
import { RowList } from "./row-list.ts";

export const formatSeconds = (ms: number, digits: number) => `${(ms / 1000).toFixed(digits)}s`;

type Named = { name: string };

export type Described = { icon: Parameters<typeof statusIcon>[1]; beside: string };

export class ItemRows<Item extends Named> extends RowList<Item> {
  constructor(
    theme: Paint,
    private readonly kept: { all: Item[] | undefined },
    private readonly words: { loading: string },
    private readonly describe: (item: Item, theme: Paint) => Described,
  ) {
    super(theme, (item) => item.name);
    this.show({ items: kept.all });
  }

  render(width: number, look: { focused: boolean; spin: number; rows: number; hint?: string }): string[] {
    this.show({ items: this.kept.all });
    return this.renderEach(width, look, this.words, (item) => this.renderRow(item, width, look.spin), look.hint);
  }

  private renderRow(item: Item, width: number, spin: number): string {
    const { icon, beside } = this.describe(item, this.theme);
    return spread(`${statusIcon(this.theme, icon, spin)} ${item.name}`, beside, width);
  }
}
