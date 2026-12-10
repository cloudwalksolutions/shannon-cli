import { stripVTControlCharacters } from "node:util";
import type { ExtensionUIContext, KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, type TuiMouseEvent, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { drawFrame, drawNote, innerWidth, type Paint } from "./frame.ts";
import { Highlight } from "./highlight.ts";
import { MOVE_KEYS, matchBinding, matchKeys, Shortcuts } from "./key.ts";
import { appendReset, sanitizeKeepingColours } from "./text.ts";

const HEIGHT_PERCENT = 80;

const BORDER_ROWS = 2;

const CLOSE_HINT = "esc close";

const SCROLL_LABEL = "scroll";

export const OUTPUT_KEYS = { tellAgent: "t", highlight: "v" } as const;

const TELL_LABEL = "tell agent";

const HIGHLIGHT_LABEL = "highlight";

const TELL_HINTS = [`${OUTPUT_KEYS.highlight} ${HIGHLIGHT_LABEL}`, `${OUTPUT_KEYS.tellAgent} ${TELL_LABEL}`];

export type Output = { setText(text: string): void };

type Tell = (report: string) => void;

type OutputViewOptions = {
  title: string;
  text: string;
  countRows: () => number;
  close: () => void;
  tell?: Tell;
};

type MouseEvent = Pick<TuiMouseEvent, "type"> & Partial<Pick<TuiMouseEvent, "button" | "y" | "wheelDelta">>;

export type ShowOutput = (title: string, text: string, onClose: () => void, tell?: Tell) => Output;

type OutputSource = {
  name: string;
  readOutput(): string | undefined;
  watchOutput(watch: (output: string) => void): () => void;
};

export function streamOutput(showOutput: ShowOutput, source: OutputSource, tell: Tell): void {
  const output = source.readOutput();
  if (output === undefined) return;
  const view = showOutput(`${source.name} output`, output, () => stopWatching(), tell);
  const stopWatching = source.watchOutput((latest) => view.setText(latest));
}

export function showOutput(
  ui: Pick<ExtensionUIContext, "custom">,
  title: string,
  text: string,
  onClose: () => void = () => {},
  tell?: Tell,
): Output {
  let latestText = text;
  let updateView = (_text: string) => {};
  ui.custom<void>(
    (tui, theme, keybindings, done) => {
      const countRows = () => Math.max(Math.floor((tui.terminal.rows * HEIGHT_PERCENT) / 100) - BORDER_ROWS, 1);
      const close = () => {
        done(undefined);
        onClose();
      };
      const view = new OutputView(theme, keybindings, { title, text: latestText, countRows, close, tell });
      updateView = (newText) => {
        view.setText(newText);
        tui.requestRender();
      };
      return view;
    },
    { overlay: true, overlayOptions: { anchor: "center", width: "80%", maxHeight: `${HEIGHT_PERCENT}%` } },
  );
  return {
    setText: (newText) => {
      latestText = newText;
      updateView(newText);
    },
  };
}

export class OutputView implements Component {
  private lines: string[] = [];
  private wrappedWidth?: number;
  private wrappedLines: string[] = [];
  private rowLines: number[] = [];
  private top = 0;
  private isAtEnd = true;
  private highlight?: Highlight;
  private isDragging = false;

  private readonly shortcuts: Shortcuts;

  private readonly title: string;
  private readonly countRows: () => number;
  private readonly close: () => void;
  private readonly tell?: Tell;

  constructor(
    private readonly theme: Paint,
    keybindings: Pick<KeybindingsManager, "matches">,
    { title, text, countRows, close, tell }: OutputViewOptions,
  ) {
    this.title = title;
    this.countRows = countRows;
    this.close = close;
    this.tell = tell;
    this.shortcuts = this.buildShortcuts(keybindings);
    this.setText(text);
  }

  setText(text: string): void {
    const trimmed = text.trimEnd();
    this.lines = trimmed ? trimmed.split(/\r?\n/).map(sanitizeKeepingColours) : [];
    this.wrappedWidth = undefined;
    if (this.highlight && this.highlight.last >= this.lines.length) this.highlight = undefined;
  }

  render(width: number): string[] {
    const { theme } = this;
    if (width !== this.wrappedWidth) this.wrapLines(width);
    if (this.isAtEnd) this.top = this.lastTop;
    const { wrappedLines, top, title } = this;
    const visible = wrappedLines.slice(top, top + this.countRows()).map((row, index) => this.markRow(row, top + index));
    if (!visible.length)
      return drawFrame(
        theme,
        { title, footer: CLOSE_HINT, focused: true },
        [drawNote(theme, "No output", width)],
        width,
      );
    const badge = `${top + 1}-${top + visible.length}/${wrappedLines.length}`;
    const scrollHint = `${MOVE_KEYS.rowBelow}/${MOVE_KEYS.rowAbove} ${SCROLL_LABEL}`;
    const footer = [scrollHint, ...(this.tell ? TELL_HINTS : []), CLOSE_HINT].join(" · ");
    return drawFrame(theme, { title, badge, footer, focused: true }, visible, width);
  }

  handleInput(data: string): void {
    this.shortcuts.handleInput(data);
  }

  private buildShortcuts(keybindings: Pick<KeybindingsManager, "matches">): Shortcuts {
    const scrollBy = (countRows: () => number) => () => this.scroll(countRows());
    return new Shortcuts([
      {
        triggers: [matchBinding(keybindings, "tui.select.cancel")],
        label: "close",
        act: () => this.dropHighlightOrClose(),
      },
      {
        triggers: [matchKeys(OUTPUT_KEYS.tellAgent)],
        label: TELL_LABEL,
        act: () => this.tellAgent(),
      },
      {
        triggers: [matchKeys(OUTPUT_KEYS.highlight)],
        label: HIGHLIGHT_LABEL,
        act: () => this.startHighlight(),
      },
      {
        triggers: [matchKeys(MOVE_KEYS.rowBelow), matchBinding(keybindings, "tui.select.down")],
        label: SCROLL_LABEL,
        act: () => (this.highlight ? this.extendHighlight(1) : this.scroll(1)),
      },
      {
        triggers: [matchKeys(MOVE_KEYS.rowAbove), matchBinding(keybindings, "tui.select.up")],
        label: SCROLL_LABEL,
        act: () => (this.highlight ? this.extendHighlight(-1) : this.scroll(-1)),
      },
      { triggers: [matchKeys("pageDown")], label: SCROLL_LABEL, act: scrollBy(() => this.countRows()) },
      { triggers: [matchKeys("pageUp")], label: SCROLL_LABEL, act: scrollBy(() => -this.countRows()) },
      { triggers: [matchKeys("home")], label: SCROLL_LABEL, act: scrollBy(() => -this.wrappedLines.length) },
      { triggers: [matchKeys("end")], label: SCROLL_LABEL, act: scrollBy(() => this.wrappedLines.length) },
    ]);
  }

  handleMouse({ type, button, y = 0, wheelDelta = 0 }: MouseEvent) {
    if (type === "wheel") {
      this.scroll(wheelDelta);
      return { handled: true };
    }
    if (button !== "left") return undefined;
    if (type === "press") return this.startHighlightAt(y);
    if (type === "drag" && this.highlight) {
      this.highlight.moveEndTo(this.findLineAt(y));
      this.isDragging = true;
      return { handled: true };
    }
    if (type === "release" && !this.isDragging) this.highlight = undefined;
    return undefined;
  }

  private startHighlightAt(y: number) {
    if (!this.canHighlight) return undefined;
    this.highlight = new Highlight(this.findLineAt(y));
    this.isDragging = false;
    return { capture: true };
  }

  private findLineAt(y: number): number {
    const shownRows = Math.min(this.countRows(), this.rowLines.length - this.top);
    const row = Math.min(Math.max(y, 1), shownRows) - 1;
    return this.rowLines[this.top + row];
  }

  invalidate(): void {}

  private markRow(row: string, index: number): string {
    return this.highlight?.includes(this.rowLines[index]) ? this.theme.bg("selectedBg", row) : row;
  }

  private tellAgent(): void {
    if (!this.lines.length) return;
    const plain = this.lines.map(stripVTControlCharacters);
    const { highlight, title } = this;
    this.tell?.(
      highlight
        ? `${title}, ${highlight.describe()}:\n${plain.slice(highlight.first, highlight.last + 1).join("\n")}`
        : `${title}:\n${plain.join("\n")}`,
    );
  }

  private dropHighlightOrClose(): void {
    if (this.highlight) this.highlight = undefined;
    else this.close();
  }

  private get canHighlight(): boolean {
    return this.tell !== undefined && this.lines.length > 0;
  }

  private startHighlight(): void {
    if (!this.canHighlight) return;
    const lastShownRow = Math.min(this.top + this.countRows(), this.rowLines.length) - 1;
    this.highlight = new Highlight(this.rowLines[lastShownRow] ?? this.lines.length - 1);
  }

  private extendHighlight(delta: number): void {
    const { highlight } = this;
    if (!highlight) return;
    highlight.moveEnd(delta, this.lines.length - 1);
    this.scrollToLine(highlight.end);
  }

  private scrollToLine(line: number): void {
    const firstRow = this.rowLines.indexOf(line);
    const lastRow = this.rowLines.lastIndexOf(line);
    const bottom = this.top + this.countRows() - 1;
    if (firstRow >= 0 && firstRow < this.top) this.scroll(firstRow - this.top);
    else if (lastRow > bottom) this.scroll(lastRow - bottom);
  }

  private get lastTop(): number {
    return Math.max(this.wrappedLines.length - this.countRows(), 0);
  }

  private wrapLines(width: number): void {
    const inner = Math.max(innerWidth(width), 1);
    this.wrappedWidth = width;
    const rows = this.lines.map((line) => (line ? wrapTextWithAnsi(line, inner).map(appendReset) : [""]));
    this.wrappedLines = rows.flat();
    this.rowLines = rows.flatMap((lineRows, line) => lineRows.map(() => line));
  }

  private scroll(delta: number): void {
    this.top = Math.min(Math.max(this.top + delta, 0), this.lastTop);
    this.isAtEnd = this.top === this.lastTop;
  }
}
