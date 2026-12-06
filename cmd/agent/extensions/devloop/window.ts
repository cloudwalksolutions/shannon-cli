import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import {
  type Component,
  matchesKey,
  type OverlayHandle,
  type TuiMouseEvent,
  visibleWidth,
} from "@earendil-works/pi-tui";
import type { Config } from "./config.ts";
import { footerRoom, frame, innerWidth, type Paint } from "./frame.ts";
import { KeysInARow } from "./key.ts";
import { type Arranged, LAYOUTS, type Layout } from "./layout.ts";
import { CONFIRM, type Key, type Section } from "./section.ts";

const SPIN_MS = 80;

const DOUBLE_CLICK_MS = 500;

type Rendering = { requestRender(): void; terminal: { rows: number } };

type Docked = {
  resizeTo(widthPercent: number): void;
  handleDockKey(data: string): boolean;
  focusKey: string;
  mode(): Config["dock"]["mode"];
  showKeys(title: string, keys: string[][]): void;
};

const ALL_KEYS = "? keys";

const MOVING_AROUND = [
  ["j k", "row below or above, into the next panel past the last"],
  ["J K", "panel below or above"],
  ["gg G", "first or last row"],
  ["space esc", "back to the chat"],
];

const named = ({ key, hint }: Key) => [key === CONFIRM ? "enter" : key, hint];

function hintsThatFit(keys: Key[], room: number): string {
  const hints = keys.map((key) => named(key).join(" "));
  const upTo = (count: number) => [...hints.slice(0, count), ALL_KEYS].join(" · ");
  const fitting = hints.filter((_, at) => visibleWidth(upTo(at + 1)) <= room).length;
  return upTo(fitting);
}

export class DevloopWindow implements Component {
  handle?: Pick<OverlayHandle, "focus" | "unfocus" | "isFocused">;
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
    private readonly sections: Section[],
    private readonly dock: Docked,
  ) {
    this.arranged = { lines: [], panelAt: () => sections.length - 1, rowAt: () => undefined };
    this.spinner = setInterval(() => this.tick(), SPIN_MS);
  }

  render(width: number): string[] {
    const hasKeyboard = this.handle?.isFocused() ?? false;
    const { layout } = this;
    const rows = layout.rowsEach(this.tui.terminal.rows, this.sections.length);
    const each = layout.columnsEach(width, this.sections.length);
    const focusedAt = (at: number) => hasKeyboard && at === this.at;
    const bodies = this.sections.map((section, at) =>
      section.render(innerWidth(each), { focused: focusedAt(at), spin: this.spin, rows }).slice(0, rows),
    );
    const fill = layout.rowsToFill(rows, Math.max(...bodies.map((body) => body.length)));
    const frames = this.sections.map((section, at) => {
      const focused = focusedAt(at);
      const footer = focused ? hintsThatFit(section.keys(), footerRoom(each)) : `${this.dock.focusKey} focus`;
      const edges = { title: section.title(), badge: section.badge(), footer, focused };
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
    if (row !== undefined) this.sections[this.at].chooseRow(row);
    this.handle?.focus();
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
    if (this.arranged.rowAt(this.at, y) === undefined) return undefined;
    this.sections[this.at].actOnChosen();
    return { handled: true };
  }

  invalidate(): void {}

  stop(): void {
    for (const section of this.sections) section.stop();
    clearInterval(this.spinner);
  }

  private actionOn(data: string): (() => void) | undefined {
    const { keybindings } = this;
    const section = this.sections[this.at];
    const toTop = this.toTopKeys.typed(data);
    if (keybindings.matches(data, "tui.select.cancel") || matchesKey(data, "space"))
      return () => this.handle?.unfocus();
    if (matchesKey(data, "?"))
      return () => this.dock.showKeys(section.title(), [...section.keys().map(named), ...MOVING_AROUND]);
    if (matchesKey(data, "shift+j")) return () => this.toPanel(this.at + 1);
    if (matchesKey(data, "shift+k")) return () => this.toPanel(this.at - 1);
    if (matchesKey(data, "shift+g")) return () => section.toBottom();
    if (toTop === "whole") return () => section.toTop();
    if (toTop === "part") return () => {};
    if (matchesKey(data, "j") || keybindings.matches(data, "tui.select.down")) return () => this.step(1);
    if (matchesKey(data, "k") || keybindings.matches(data, "tui.select.up")) return () => this.step(-1);
    const pressed = ({ key }: Key) => (key === CONFIRM ? keybindings.matches(data, key) : matchesKey(data, key));
    const key = section.keys().find(pressed);
    return key && (() => key.act());
  }

  private toPanel(at: number): void {
    this.at = Math.min(Math.max(at, 0), this.sections.length - 1);
  }

  private step(delta: 1 | -1): void {
    const next = this.sections[this.at + delta];
    if (this.sections[this.at].move(delta) || !next) return;
    this.at += delta;
    if (delta > 0) next.toTop();
    else next.toBottom();
  }

  private get layout(): Layout {
    return LAYOUTS[this.dock.mode()];
  }

  private drag({ type, x, screenX, width }: Pick<TuiMouseEvent, "type" | "x" | "screenX" | "width">) {
    const terminalWidth = screenX - x + width;
    if (type === "drag") this.draggedTo = ((terminalWidth - screenX) / terminalWidth) * 100;
    if (type === "release") {
      this.dragging = false;
      if (this.draggedTo !== undefined) this.dock.resizeTo(this.draggedTo);
      this.draggedTo = undefined;
    }
    return { handled: true };
  }

  private tick(): void {
    if (!this.sections.some((section) => section.busy())) return;
    this.spin++;
    this.tui.requestRender();
  }
}
