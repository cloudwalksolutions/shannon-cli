import { stripVTControlCharacters } from "node:util";
import type { ExtensionUIContext, KeybindingsManager } from "@earendil-works/pi-coding-agent";
import type { Component, TuiMouseEvent } from "@earendil-works/pi-tui";
import type { AgentReports } from "./agent-reports.ts";
import { drawFrame, drawNote, type Paint } from "./frame.ts";
import { Highlight } from "./highlight.ts";
import { MOVE_KEYS, matchBinding, matchKeys, Shortcuts } from "./key.ts";
import { sanitizeKeepingColours } from "./text.ts";
import { Viewport } from "./viewport.ts";

const HEIGHT_PERCENT = 80;

const BORDER_ROWS = 2;

const CLOSE_HINT = "esc close";

const SCROLL_LABEL = "scroll";

export const OUTPUT_KEYS = { tellAgent: "t", highlight: "v" } as const;

const TELL_LABEL = "tell agent";

const HIGHLIGHT_LABEL = "highlight";

const TELL_HINTS = [
  `${OUTPUT_KEYS.highlight} ${HIGHLIGHT_LABEL}`,
  `${OUTPUT_KEYS.tellAgent} ${TELL_LABEL}`,
];

export type Output = { setText(text: string): void };

type OutputViewOptions = {
  title: string;
  text: string;
  countRows: () => number;
  close: () => void;
  reports?: Pick<AgentReports, "tellAgent">;
};

type MouseEvent = Pick<TuiMouseEvent, "type"> &
  Partial<Pick<TuiMouseEvent, "button" | "y" | "wheelDelta">>;

export type ShowOutput = (
  title: string,
  text: string,
  onClose: () => void,
  reports?: Pick<AgentReports, "tellAgent">,
) => Output;

type OutputSource = {
  name: string;
  readOutput(): string | undefined;
  watchOutput(watch: (output: string) => void): () => void;
};

export function streamOutput(
  showOutput: ShowOutput,
  source: OutputSource,
  reports: Pick<AgentReports, "tellAgent">,
): void {
  const output = source.readOutput();
  if (output === undefined) return;
  const view = showOutput(`${source.name} output`, output, () => stopWatching(), reports);
  const stopWatching = source.watchOutput((latest) => view.setText(latest));
}

export function showOutput(
  ui: Pick<ExtensionUIContext, "custom">,
  title: string,
  text: string,
  onClose: () => void = () => {},
  reports?: Pick<AgentReports, "tellAgent">,
): Output {
  let latestText = text;
  let updateView = (_text: string) => {};
  ui.custom<void>(
    (tui, theme, keybindings, done) => {
      const countRows = () =>
        Math.max(Math.floor((tui.terminal.rows * HEIGHT_PERCENT) / 100) - BORDER_ROWS, 1);
      const close = () => {
        done(undefined);
        onClose();
      };
      const view = new OutputView(theme, keybindings, {
        title,
        text: latestText,
        countRows,
        close,
        reports,
      });
      updateView = (newText) => {
        view.setText(newText);
        tui.requestRender();
      };
      return view;
    },
    {
      overlay: true,
      overlayOptions: { anchor: "center", width: "80%", maxHeight: `${HEIGHT_PERCENT}%` },
    },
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
  private readonly viewport: Viewport;
  private highlight?: Highlight;

  private readonly shortcuts: Shortcuts;

  private readonly title: string;
  private readonly countRows: () => number;
  private readonly close: () => void;
  private readonly reports?: Pick<AgentReports, "tellAgent">;

  constructor(
    private readonly theme: Paint,
    keybindings: Pick<KeybindingsManager, "matches">,
    { title, text, countRows, close, reports }: OutputViewOptions,
  ) {
    this.title = title;
    this.countRows = countRows;
    this.viewport = new Viewport(countRows);
    this.close = close;
    this.reports = reports;
    this.shortcuts = this.buildShortcuts(keybindings);
    this.setText(text);
  }

  setText(text: string): void {
    const trimmed = text.trimEnd();
    this.lines = trimmed ? trimmed.split(/\r?\n/).map(sanitizeKeepingColours) : [];
    this.viewport.show(this.lines);
    if (this.highlight && this.highlight.last >= this.lines.length) this.highlight = undefined;
  }

  render(width: number): string[] {
    const { theme, title } = this;
    const { shown, first, total } = this.viewport.layout(width);
    const visible = shown.map(({ text, line }) => this.markRow(text, line));
    if (!visible.length)
      return drawFrame(
        theme,
        { title, footer: CLOSE_HINT, focused: true },
        [drawNote(theme, "No output", width)],
        width,
      );
    const badge = `${first + 1}-${first + visible.length}/${total}`;
    const scrollHint = `${MOVE_KEYS.rowBelow}/${MOVE_KEYS.rowAbove} ${SCROLL_LABEL}`;
    const footer = [scrollHint, ...(this.reports ? TELL_HINTS : []), CLOSE_HINT].join(" · ");
    return drawFrame(theme, { title, badge, footer, focused: true }, visible, width);
  }

  handleInput(data: string): void {
    this.shortcuts.handleInput(data);
  }

  private buildShortcuts(keybindings: Pick<KeybindingsManager, "matches">): Shortcuts {
    const scrollBy = (countRows: () => number) => () => this.viewport.scroll(countRows());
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
        act: () => (this.highlight ? this.extendHighlight(1) : this.viewport.scroll(1)),
      },
      {
        triggers: [matchKeys(MOVE_KEYS.rowAbove), matchBinding(keybindings, "tui.select.up")],
        label: SCROLL_LABEL,
        act: () => (this.highlight ? this.extendHighlight(-1) : this.viewport.scroll(-1)),
      },
      {
        triggers: [matchKeys("pageDown")],
        label: SCROLL_LABEL,
        act: scrollBy(() => this.countRows()),
      },
      {
        triggers: [matchKeys("pageUp")],
        label: SCROLL_LABEL,
        act: scrollBy(() => -this.countRows()),
      },
      { triggers: [matchKeys("home")], label: SCROLL_LABEL, act: scrollBy(() => -Infinity) },
      { triggers: [matchKeys("end")], label: SCROLL_LABEL, act: scrollBy(() => Infinity) },
    ]);
  }

  handleMouse({ type, button, y = 0, wheelDelta = 0 }: MouseEvent) {
    if (type === "wheel") {
      this.viewport.scroll(wheelDelta);
      return { handled: true };
    }
    if (button !== "left") return undefined;
    if (type === "press") return this.startHighlightAt(y);
    if (type === "drag" && this.highlight) {
      this.highlight.dragTo(this.viewport.findLineAt(y));
      return { handled: true };
    }
    if (type === "release" && !this.highlight?.wasDragged) this.highlight = undefined;
    return undefined;
  }

  private startHighlightAt(y: number) {
    if (!this.canHighlight) return undefined;
    this.highlight = new Highlight(this.viewport.findLineAt(y));
    return { capture: true };
  }

  invalidate(): void {}

  private markRow(row: string, line: number): string {
    return this.highlight?.includes(line) ? this.theme.bg("selectedBg", row) : row;
  }

  private tellAgent(): void {
    if (!this.lines.length) return;
    const plain = this.lines.map(stripVTControlCharacters);
    const { highlight, title } = this;
    void this.reports?.tellAgent(
      highlight ? highlight.quote(plain, title) : `${title}:\n${plain.join("\n")}`,
    );
  }

  private dropHighlightOrClose(): void {
    if (this.highlight) this.highlight = undefined;
    else this.close();
  }

  private get canHighlight(): boolean {
    return this.reports !== undefined && this.lines.length > 0;
  }

  private startHighlight(): void {
    if (!this.canHighlight) return;
    this.highlight = new Highlight(this.viewport.findLastShownLine() ?? this.lines.length - 1);
  }

  private extendHighlight(delta: number): void {
    const { highlight } = this;
    if (!highlight) return;
    highlight.moveEnd(delta, this.lines.length - 1);
    this.viewport.scrollToLine(highlight.end);
  }
}
