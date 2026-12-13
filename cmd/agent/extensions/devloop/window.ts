import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, type TuiMouseEvent, visibleWidth } from "@earendil-works/pi-tui";
import type { DockMode } from "./dock-mode.ts";
import { drawFrame, footerWidth, innerWidth, type Paint } from "./frame.ts";
import {
  MOVE_KEYS,
  matchBinding,
  matchKeys,
  REFRESH_KEY,
  type Shortcut,
  Shortcuts,
} from "./key.ts";
import type { Keyboard } from "./keyboard.ts";
import type { Arrangement, Layout } from "./layout.ts";
import { BorderDrag, DoubleClick } from "./mouse.ts";
import { CONFIRM, type Key, type Panel } from "./panel.ts";

const SPIN_MS = 80;

const DOUBLE_CLICK_MS = 500;

type Renderer = { requestRender(): void; terminal: { rows: number } };

type DockLink = {
  resizeTo(widthPercent: number): void;
  commands: Shortcut[];
  focusKey: string;
  readMode(): Pick<DockMode, "layout" | "resizable">;
  keyboard: Keyboard;
  showKeys(title: string, keys: string[][]): void;
};

const HELP_KEY = "?";

const TOP_KEY = "gg";

const BOTTOM_KEY = "G";

const CHAT_KEY = "space";

export const WINDOW_KEYS = [
  ...Object.values(MOVE_KEYS),
  TOP_KEY,
  BOTTOM_KEY,
  REFRESH_KEY,
  HELP_KEY,
  CHAT_KEY,
];

const HELP_LABEL = `${HELP_KEY} keys`;

const MOVE_ROW_LABEL = "row below or above, into the next panel past the last";

const MOVE_PANEL_LABEL = "previous or next panel";

const JUMP_ROW_LABEL = "first or last row";

const CHAT_LABEL = "back to the chat";

const describeKey = ({ key, hint }: Key) => [key === CONFIRM ? "enter" : key, hint];

function fitHints(keys: Key[], width: number): string {
  const hints = keys.map((key) => describeKey(key).join(" "));
  const joinHints = (count: number) => [...hints.slice(0, count), HELP_LABEL].join(" · ");
  const fitCount = hints.filter((_, index) => visibleWidth(joinHints(index + 1)) <= width).length;
  return joinHints(fitCount);
}

export class DevloopWindow implements Component {
  private readonly keyboard: Keyboard;
  private panelIndex = 0;
  private arrangement: Arrangement;
  private spin = 0;
  private readonly drag = new BorderDrag();
  private readonly doubleClick = new DoubleClick(DOUBLE_CLICK_MS);
  private readonly shortcuts = new Map<Panel, Shortcuts>();
  private readonly spinTimer: ReturnType<typeof setInterval>;
  private readonly panels: Panel[];

  constructor(
    private readonly tui: Renderer,
    private readonly theme: Paint,
    private readonly keybindings: Pick<KeybindingsManager, "matches">,
    panels: Panel[],
    private readonly dock: DockLink,
  ) {
    this.panels = [...panels];
    this.keyboard = dock.keyboard;
    this.arrangement = {
      lines: [],
      findPanelAt: () => panels.length - 1,
      findRowAt: () => undefined,
    };
    this.spinTimer = setInterval(() => this.advanceSpinner(), SPIN_MS);
  }

  render(width: number): string[] {
    const isFocused = this.keyboard.isFocused();
    const { layout } = this;
    const rows = layout.countRows(this.tui.terminal.rows, this.panels.length);
    const panelWidth = layout.countColumns(width, this.panels.length);
    const isPanelFocused = (index: number) => isFocused && index === this.panelIndex;
    const bodies = this.panels.map((panel, index) =>
      panel
        .render(innerWidth(panelWidth), { focused: isPanelFocused(index), spin: this.spin, rows })
        .slice(0, rows),
    );
    const fillRows = layout.countFillRows(rows, Math.max(...bodies.map((body) => body.length)));
    const frames = this.panels.map((panel, index) => {
      const focused = isPanelFocused(index);
      const footer = focused
        ? fitHints(panel.keys(), footerWidth(panelWidth))
        : `${this.dock.focusKey} focus`;
      const edges = { title: panel.title(), badge: panel.badge(), footer, focused };
      const body = [
        ...bodies[index],
        ...Array(Math.max(fillRows - bodies[index].length, 0)).fill(""),
      ];
      return drawFrame(this.theme, edges, body, panelWidth);
    });
    this.arrangement = layout.arrange(frames, panelWidth);
    return this.arrangement.lines;
  }

  redraw(): void {
    this.tui.requestRender();
  }

  get isEmpty(): boolean {
    return this.panels.length === 0;
  }

  hideFocusedPanel(): Panel | undefined {
    const [hidden] = this.panels.splice(this.panelIndex, 1);
    this.panelIndex = Math.min(this.panelIndex, this.panels.length - 1);
    this.tui.requestRender();
    return hidden;
  }

  handleInput(data: string): void {
    const panel = this.panels[this.panelIndex];
    const shortcuts = this.shortcuts.get(panel) ?? this.buildShortcuts(panel);
    this.shortcuts.set(panel, shortcuts);
    if (shortcuts.handleInput(data)) this.tui.requestRender();
  }

  handleMouse(event: Pick<TuiMouseEvent, "type" | "button" | "x" | "y" | "screenX" | "width">) {
    if (this.drag.isActive && event.type !== "press") return this.handleDrag(event);
    this.drag.reset();
    if (event.type === "click") return this.handleClick(event.x, event.y);
    if (event.type !== "press" || event.button !== "left") return undefined;
    if (event.x === 0 && this.dock.readMode().resizable) {
      this.drag.start();
      return { capture: true };
    }
    this.panelIndex = this.arrangement.findPanelAt(event.x, event.y);
    const row = this.arrangement.findRowAt(this.panelIndex, event.x, event.y);
    if (row !== undefined) this.panels[this.panelIndex].chooseRow(row);
    this.keyboard.focus();
    return { focus: true };
  }

  private handleClick(x: number, y: number) {
    return this.doubleClick.registerClick(x, y) ? this.handleDoubleClick(x, y) : undefined;
  }

  private handleDoubleClick(x: number, y: number) {
    this.panelIndex = this.arrangement.findPanelAt(x, y);
    const row = this.arrangement.findRowAt(this.panelIndex, x, y);
    if (row === undefined || !this.panels[this.panelIndex].chooseRow(row)) return undefined;
    this.panels[this.panelIndex].handleDoubleClick();
    return { handled: true };
  }

  invalidate(): void {}

  stopSpinner(): void {
    clearInterval(this.spinTimer);
  }

  private buildShortcuts(panel: Panel): Shortcuts {
    const showHelp = () => this.dock.showKeys(panel.title(), this.listHelp(panel));
    return new Shortcuts([
      ...this.dock.commands,
      { triggers: [matchKeys(HELP_KEY)], label: HELP_LABEL, act: showHelp },
      ...this.buildMoveShortcuts(panel),
      ...this.buildPanelShortcuts(panel),
    ]);
  }

  private listHelp(panel: Panel): string[][] {
    return new Shortcuts([
      ...this.buildPanelShortcuts(panel),
      ...this.buildMoveShortcuts(panel),
      ...this.dock.commands,
    ]).listHelp();
  }

  private buildPanelShortcuts(panel: Panel): Shortcut[] {
    const enter = matchBinding(this.keybindings, CONFIRM, "enter");
    return panel.keys().map(({ key, hint, act }) => ({
      triggers: [key === CONFIRM ? enter : matchKeys(key)],
      label: hint,
      act,
    }));
  }

  private buildMoveShortcuts(panel: Panel): Shortcut[] {
    const matchArrow = (
      binding:
        | "tui.select.down"
        | "tui.select.up"
        | "tui.editor.cursorLeft"
        | "tui.editor.cursorRight",
    ) => matchBinding(this.keybindings, binding);
    const unfocus = () => this.keyboard.unfocus();
    return [
      {
        triggers: [matchKeys(MOVE_KEYS.rowBelow), matchArrow("tui.select.down")],
        label: MOVE_ROW_LABEL,
        act: () => this.moveRow(1),
      },
      {
        triggers: [matchKeys(MOVE_KEYS.rowAbove), matchArrow("tui.select.up")],
        label: MOVE_ROW_LABEL,
        act: () => this.moveRow(-1),
      },
      {
        triggers: [matchKeys(MOVE_KEYS.previousPanel), matchArrow("tui.editor.cursorLeft")],
        label: MOVE_PANEL_LABEL,
        act: () => this.focusPanel(this.panelIndex - 1),
      },
      {
        triggers: [matchKeys(MOVE_KEYS.nextPanel), matchArrow("tui.editor.cursorRight")],
        label: MOVE_PANEL_LABEL,
        act: () => this.focusPanel(this.panelIndex + 1),
      },
      { triggers: [matchKeys(TOP_KEY)], label: JUMP_ROW_LABEL, act: () => panel.moveToTop() },
      { triggers: [matchKeys(BOTTOM_KEY)], label: JUMP_ROW_LABEL, act: () => panel.moveToBottom() },
      { triggers: [matchKeys(REFRESH_KEY)], label: "refresh", act: () => this.refreshPanels() },
      { triggers: [matchKeys(CHAT_KEY)], label: CHAT_LABEL, act: unfocus },
      {
        triggers: [matchBinding(this.keybindings, "tui.select.cancel", "esc")],
        label: CHAT_LABEL,
        act: unfocus,
      },
    ];
  }

  private refreshPanels(): void {
    for (const panel of this.panels) panel.refresh?.();
  }

  private focusPanel(index: number): void {
    this.panelIndex = Math.min(Math.max(index, 0), this.panels.length - 1);
  }

  private moveRow(delta: 1 | -1): void {
    const next = this.panels[this.panelIndex + delta];
    if (this.panels[this.panelIndex].move(delta) || !next) return;
    this.panelIndex += delta;
    if (delta > 0) next.moveToTop();
    else next.moveToBottom();
  }

  private get layout(): Layout {
    return this.dock.readMode().layout;
  }

  private handleDrag(event: Pick<TuiMouseEvent, "type" | "x" | "screenX" | "width">) {
    const finalPercent = this.drag.handleEvent(event);
    if (finalPercent !== undefined) this.dock.resizeTo(finalPercent);
    return { handled: true };
  }

  private advanceSpinner(): void {
    if (!this.panels.some((panel) => panel.isBusy())) return;
    this.spin++;
    this.tui.requestRender();
  }
}
