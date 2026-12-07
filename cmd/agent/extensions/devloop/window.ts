import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, type TuiMouseEvent, visibleWidth } from "@earendil-works/pi-tui";
import type { DockMode } from "./dock-mode.ts";
import { footerRoom, frame, innerWidth, type Paint } from "./frame.ts";
import { bound, MOVE_KEYS, REFRESH_KEY, type Shortcut, Shortcuts, typing } from "./key.ts";
import type { Keyboard } from "./keyboard.ts";
import type { Arranged, Layout } from "./layout.ts";
import { CONFIRM, type Key, type Panel } from "./panel.ts";
import { draggedTo } from "./width.ts";

const SPIN_MS = 80;

const DOUBLE_CLICK_MS = 500;

type Rendering = { requestRender(): void; terminal: { rows: number } };

type Docked = {
  resizeTo(widthPercent: number): void;
  commands: Shortcut[];
  focusKey: string;
  mode(): Pick<DockMode, "layout" | "resizable">;
  keyboard: Keyboard;
  showKeys(title: string, keys: string[][]): void;
};

const KEYS_KEY = "?";

const TOP_KEY = "gg";

const BOTTOM_KEY = "G";

const CHAT_KEY = "space";

export const WINDOW_KEYS = [...Object.values(MOVE_KEYS), TOP_KEY, BOTTOM_KEY, REFRESH_KEY, KEYS_KEY, CHAT_KEY];

const ALL_KEYS = `${KEYS_KEY} keys`;

const ROW_BY_ROW = "row below or above, into the next panel past the last";

const PANEL_BY_PANEL = "previous or next panel";

const TO_AN_END = "first or last row";

const BACK_TO_THE_CHAT = "back to the chat";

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
  private readonly shortcuts = new Map<Panel, Shortcuts>();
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

  redraw(): void {
    this.tui.requestRender();
  }

  handleInput(data: string): void {
    const panel = this.panels[this.at];
    const shortcuts = this.shortcuts.get(panel) ?? this.shortcutsOf(panel);
    this.shortcuts.set(panel, shortcuts);
    if (shortcuts.typed(data)) this.tui.requestRender();
  }

  handleMouse(event: Pick<TuiMouseEvent, "type" | "button" | "x" | "y" | "screenX" | "width">) {
    if (this.dragging && event.type !== "press") return this.drag(event);
    this.dragging = false;
    this.draggedTo = undefined;
    if (event.type === "click") return this.clicked(event.x, event.y);
    if (event.type !== "press" || event.button !== "left") return undefined;
    if (event.x === 0 && this.dock.mode().resizable) {
      this.dragging = true;
      return { capture: true };
    }
    this.at = this.arranged.panelAt(event.x, event.y);
    const row = this.arranged.rowAt(this.at, event.x, event.y);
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
    const row = this.arranged.rowAt(this.at, x, y);
    if (row === undefined || !this.panels[this.at].chooseRow(row)) return undefined;
    this.panels[this.at].doubleClicked();
    return { handled: true };
  }

  invalidate(): void {}

  stop(): void {
    clearInterval(this.spinner);
  }

  private shortcutsOf(panel: Panel): Shortcuts {
    const showEveryKey = () => this.dock.showKeys(panel.title(), this.everyKeyOf(panel));
    return new Shortcuts([
      ...this.dock.commands,
      { on: [typing(KEYS_KEY)], does: ALL_KEYS, act: showEveryKey },
      ...this.moves(panel),
      ...this.keysOf(panel),
    ]);
  }

  private everyKeyOf(panel: Panel): string[][] {
    return new Shortcuts([...this.keysOf(panel), ...this.moves(panel), ...this.dock.commands]).help();
  }

  private keysOf(panel: Panel): Shortcut[] {
    const enter = bound(this.keybindings, CONFIRM, "enter");
    return panel.keys().map(({ key, hint, act }) => ({ on: [key === CONFIRM ? enter : typing(key)], does: hint, act }));
  }

  private moves(panel: Panel): Shortcut[] {
    const also = (binding: "tui.select.down" | "tui.select.up") => bound(this.keybindings, binding);
    const backToTheChat = () => this.keyboard.giveBack();
    return [
      { on: [typing(MOVE_KEYS.rowBelow), also("tui.select.down")], does: ROW_BY_ROW, act: () => this.step(1) },
      { on: [typing(MOVE_KEYS.rowAbove), also("tui.select.up")], does: ROW_BY_ROW, act: () => this.step(-1) },
      { on: [typing(MOVE_KEYS.previousPanel)], does: PANEL_BY_PANEL, act: () => this.toPanel(this.at - 1) },
      { on: [typing(MOVE_KEYS.nextPanel)], does: PANEL_BY_PANEL, act: () => this.toPanel(this.at + 1) },
      { on: [typing(TOP_KEY)], does: TO_AN_END, act: () => panel.toTop() },
      { on: [typing(BOTTOM_KEY)], does: TO_AN_END, act: () => panel.toBottom() },
      { on: [typing(REFRESH_KEY)], does: "refresh", act: () => this.reloadEveryPanel() },
      { on: [typing(CHAT_KEY)], does: BACK_TO_THE_CHAT, act: backToTheChat },
      { on: [bound(this.keybindings, "tui.select.cancel", "esc")], does: BACK_TO_THE_CHAT, act: backToTheChat },
    ];
  }

  private reloadEveryPanel(): void {
    for (const panel of this.panels) panel.reload?.();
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
    return this.dock.mode().layout;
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
