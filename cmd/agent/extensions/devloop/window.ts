import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, type KeyId, matchesKey, type TuiMouseEvent, visibleWidth } from "@earendil-works/pi-tui";
import { footerRoom, frame, innerWidth, type Paint } from "./frame.ts";
import { KeysInARow } from "./key.ts";
import type { Keyboard } from "./keyboard.ts";
import type { Arranged, Layout } from "./layout.ts";
import { CONFIRM, type Key, type Panel } from "./panel.ts";
import { draggedTo } from "./width.ts";

const SPIN_MS = 80;

const DOUBLE_CLICK_MS = 500;

type Rendering = { requestRender(): void; terminal: { rows: number } };

type Docked = {
  resizeTo(widthPercent: number): void;
  handleDockKey(data: string): boolean;
  focusKey: string;
  layout(): Layout;
  keyboard: Keyboard;
  showKeys(title: string, keys: string[][]): void;
};

const ALL_KEYS = "? keys";

const ROW_BY_ROW = "row below or above, into the next panel past the last";

const PANEL_BY_PANEL = "previous or next panel";

export const TO = { rowBelow: "j", rowAbove: "k", previousPanel: "h", nextPanel: "l" } as const;

const TO_AN_END = "first or last row";

const BACK_TO_THE_CHAT = "back to the chat";

type Move = { key: string; does: string; pressedBy(data: string, ggTypedInFull: boolean): boolean; act(): void };

const named = ({ key, hint }: Key) => [key === CONFIRM ? "enter" : key, hint];

function hintsThatFit(keys: Key[], room: number): string {
  const hints = keys.map((key) => named(key).join(" "));
  const upTo = (count: number) => [...hints.slice(0, count), ALL_KEYS].join(" · ");
  const fitting = hints.filter((_, at) => visibleWidth(upTo(at + 1)) <= room).length;
  return upTo(fitting);
}

export class DevloopWindow implements Component {
  private readonly keyboard: Keyboard;
  private at = 0;
  private arranged: Arranged;
  private spin = 0;
  private dragging = false;
  private draggedTo?: number;
  private readonly toTopKeys = new KeysInARow("gg");
  private firstClick?: { x: number; y: number; at: number };
  private readonly spinner: ReturnType<typeof setInterval>;

  constructor(
    private readonly tui: Rendering,
    private readonly theme: Paint,
    private readonly keybindings: Pick<KeybindingsManager, "matches">,
    private readonly panels: Panel[],
    private readonly dock: Docked,
  ) {
    this.keyboard = dock.keyboard;
    this.arranged = { lines: [], panelAt: () => panels.length - 1, rowAt: () => undefined };
    this.spinner = setInterval(() => this.tick(), SPIN_MS);
  }

  render(width: number): string[] {
    const hasKeyboard = this.keyboard.isHeld();
    const { layout } = this;
    const rows = layout.rowsEach(this.tui.terminal.rows, this.panels.length);
    const each = layout.columnsEach(width, this.panels.length);
    const focusedAt = (at: number) => hasKeyboard && at === this.at;
    const bodies = this.panels.map((panel, at) =>
      panel.render(innerWidth(each), { focused: focusedAt(at), spin: this.spin, rows }).slice(0, rows),
    );
    const fill = layout.rowsToFill(rows, Math.max(...bodies.map((body) => body.length)));
    const frames = this.panels.map((panel, at) => {
      const focused = focusedAt(at);
      const footer = focused ? hintsThatFit(panel.keys(), footerRoom(each)) : `${this.dock.focusKey} focus`;
      const edges = { title: panel.title(), badge: panel.badge(), footer, focused };
      const body = [...bodies[at], ...Array(Math.max(fill - bodies[at].length, 0)).fill("")];
      return frame(this.theme, edges, body, each);
    });
    this.arranged = layout.arrange(frames, each);
    return this.arranged.lines;
  }

  handleInput(data: string): void {
    if (this.dock.handleDockKey(data)) return;
    const act = this.actionOn(data);
    if (!act) return;
    act();
    this.tui.requestRender();
  }

  handleMouse(event: Pick<TuiMouseEvent, "type" | "button" | "x" | "y" | "screenX" | "width">) {
    if (this.dragging && event.type !== "press") return this.drag(event);
    this.dragging = false;
    this.draggedTo = undefined;
    if (event.type === "click") return this.clicked(event.x, event.y);
    if (event.type !== "press" || event.button !== "left") return undefined;
    if (event.x === 0 && this.layout.dragsToResize) {
      this.dragging = true;
      return { capture: true };
    }
    this.at = this.arranged.panelAt(event.x, event.y);
    const row = this.arranged.rowAt(this.at, event.y);
    if (row !== undefined) this.panels[this.at].chooseRow(row);
    this.keyboard.take();
    return { focus: true };
  }

  private clicked(x: number, y: number) {
    const first = this.firstClick;
    const second = first !== undefined && first.x === x && first.y === y && Date.now() - first.at <= DOUBLE_CLICK_MS;
    this.firstClick = second ? undefined : { x, y, at: Date.now() };
    return second ? this.doubleClicked(x, y) : undefined;
  }

  private doubleClicked(x: number, y: number) {
    this.at = this.arranged.panelAt(x, y);
    const row = this.arranged.rowAt(this.at, y);
    if (row === undefined || !this.panels[this.at].chooseRow(row)) return undefined;
    this.panels[this.at].doubleClicked();
    return { handled: true };
  }

  invalidate(): void {}

  stop(): void {
    clearInterval(this.spinner);
  }

  private actionOn(data: string): (() => void) | undefined {
    const { keybindings } = this;
    const panel = this.panels[this.at];
    const toTop = this.toTopKeys.typed(data);
    if (matchesKey(data, "?")) return () => this.dock.showKeys(panel.title(), this.everyKeyOf(panel));
    if (toTop === "part") return () => {};
    const move = this.moves(panel).find((each) => each.pressedBy(data, toTop === "whole"));
    if (move) return move.act;
    const pressed = ({ key }: Key) => (key === CONFIRM ? keybindings.matches(data, key) : matchesKey(data, key));
    const key = panel.keys().find(pressed);
    return key && (() => key.act());
  }

  private moves(panel: Panel): Move[] {
    const { keybindings } = this;
    const typed = (key: KeyId, also?: Parameters<typeof keybindings.matches>[1]) => (data: string) =>
      matchesKey(data, key) || (also !== undefined && keybindings.matches(data, also));
    return [
      { key: TO.rowBelow, does: ROW_BY_ROW, pressedBy: typed(TO.rowBelow, "tui.select.down"), act: () => this.step(1) },
      { key: TO.rowAbove, does: ROW_BY_ROW, pressedBy: typed(TO.rowAbove, "tui.select.up"), act: () => this.step(-1) },
      {
        key: TO.previousPanel,
        does: PANEL_BY_PANEL,
        pressedBy: typed(TO.previousPanel),
        act: () => this.toPanel(this.at - 1),
      },
      {
        key: TO.nextPanel,
        does: PANEL_BY_PANEL,
        pressedBy: typed(TO.nextPanel),
        act: () => this.toPanel(this.at + 1),
      },
      { key: "gg", does: TO_AN_END, pressedBy: (_data, typedInFull) => typedInFull, act: () => panel.toTop() },
      { key: "G", does: TO_AN_END, pressedBy: typed("shift+g"), act: () => panel.toBottom() },
      { key: "space", does: BACK_TO_THE_CHAT, pressedBy: typed("space"), act: () => this.keyboard.giveBack() },
      {
        key: "esc",
        does: BACK_TO_THE_CHAT,
        pressedBy: (data) => keybindings.matches(data, "tui.select.cancel"),
        act: () => this.keyboard.giveBack(),
      },
    ];
  }

  private everyKeyOf(panel: Panel): string[][] {
    const moves = this.moves(panel);
    const done = [...new Set(moves.map(({ does }) => does))];
    const keysThat = (does: string) => moves.filter((each) => each.does === does).map(({ key }) => key);
    return [...panel.keys().map(named), ...done.map((does) => [keysThat(does).join(" "), does])];
  }

  private toPanel(at: number): void {
    this.at = Math.min(Math.max(at, 0), this.panels.length - 1);
  }

  private step(delta: 1 | -1): void {
    const next = this.panels[this.at + delta];
    if (this.panels[this.at].move(delta) || !next) return;
    this.at += delta;
    if (delta > 0) next.toTop();
    else next.toBottom();
  }

  private get layout(): Layout {
    return this.dock.layout();
  }

  private drag({ type, x, screenX, width }: Pick<TuiMouseEvent, "type" | "x" | "screenX" | "width">) {
    if (type === "drag") this.draggedTo = draggedTo(screenX, screenX - x + width);
    if (type === "release") {
      this.dragging = false;
      if (this.draggedTo !== undefined) this.dock.resizeTo(this.draggedTo);
      this.draggedTo = undefined;
    }
    return { handled: true };
  }

  private tick(): void {
    if (!this.panels.some((panel) => panel.busy())) return;
    this.spin++;
    this.tui.requestRender();
  }
}
