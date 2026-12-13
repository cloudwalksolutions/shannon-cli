import type { KeyId } from "@earendil-works/pi-tui";
import type { Prompts } from "./ask.ts";
import type { Paint } from "./frame.ts";
import type { RowList } from "./row-list.ts";
import { sanitizeText } from "./text.ts";

export const CONFIRM = "tui.select.confirm";

export type Look = { focused: boolean; spin: number; rows: number };

export type Key = { key: KeyId | typeof CONFIRM; hint: string; act(): void };

export const TELL_KEYS = { tellAgent: "t", autoTell: "shift+t" } as const;

export const buildTellKeys = ({ tell, toggle }: { tell(): void; toggle(): void }): Key[] => [
  { key: TELL_KEYS.tellAgent, hint: "tell agent", act: tell },
  { key: TELL_KEYS.autoTell, hint: "auto-tell", act: toggle },
];

export type Panel = {
  name: string;
  title(): string;
  badge(): string;
  summary(): string | undefined;
  render(width: number, look: Look): string[];
  move(delta: number): boolean;
  chooseRow(row: number): boolean;
  handleDoubleClick(): void;
  moveToTop(): void;
  moveToBottom(): void;
  keys(): Key[];
  refresh?(): void;
  isBusy(): boolean;
  close(): void;
};

export abstract class RowsPanel<Row, Rows extends RowList<Row> = RowList<Row>> {
  constructor(
    protected readonly theme: Paint,
    protected readonly rows: Rows,
  ) {}

  badge(): string {
    return this.rows.position();
  }

  move(delta: number): boolean {
    return this.rows.move(delta);
  }

  chooseRow(row: number): boolean {
    return this.rows.chooseRow(row);
  }

  moveToTop(): void {
    this.rows.moveToTop();
  }

  moveToBottom(): void {
    this.rows.moveToBottom();
  }

  protected actOnChosen(act: (row: Row) => unknown): () => void {
    return () => {
      const chosen = this.rows.chosen();
      if (chosen) void act(chosen);
    };
  }
}

export async function askForNewName(
  prompts: Pick<Prompts, "askText">,
  name: string,
): Promise<string | undefined> {
  const answer = await prompts.askText(`New name for ${name}`, name);
  return answer && answer !== name ? answer : undefined;
}

type Runnable = { quoteCommand(): string };

export const formatCommandHint = ({ focused }: Look, chosen: Runnable | undefined) =>
  focused && chosen ? sanitizeText(chosen.quoteCommand()).trim() : undefined;
