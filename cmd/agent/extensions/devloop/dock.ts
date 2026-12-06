import type { KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import { matchesKey, type TUI } from "@earendil-works/pi-tui";
import type { Config } from "./config.ts";
import type { Paint } from "./frame.ts";
import { KeysInARow } from "./key.ts";
import type { Panel } from "./panel.ts";
import { PLACEMENTS, type PlacementUi } from "./placement.ts";
import { narrower, wider, withinBounds } from "./width.ts";
import { DevloopWindow } from "./window.ts";

export type DockUi = PlacementUi;

type Mode = Config["dock"]["mode"];

const MODES: Mode[] = ["float", "vertical", "horizontal"];

export type DockCommand = { keys: string; does: string; act(): void };

export type DockOptions = {
  mode?: Mode;
  onMode(mode: Mode): void;
  showKeys(title: string, text: string): void;
  width: number;
  onWidth(width: number): void;
  keys: Config["keys"];
  commands: DockCommand[];
  panels(theme: Paint, changed: () => void): Panel[];
};

function inTwoColumns(rows: string[][]): string {
  const widest = Math.max(...rows.map(([first]) => first.length));
  return rows.map(([first, second]) => `${first.padEnd(widest + 2)}${second}`).join("\n");
}

export class Dock {
  private window?: DevloopWindow;
  private hide?: () => void;
  private width: number;
  private mode: Mode;
  private readonly commands: { typing: KeysInARow; act(): void }[];

  constructor(
    private readonly ui: DockUi,
    private readonly options: DockOptions,
  ) {
    this.width = withinBounds(options.width);
    this.mode = options.mode ?? "float";
    this.commands = options.commands.map(({ keys, act }) => ({ typing: new KeysInARow(keys), act }));
  }

  toggle(): void {
    if (this.window) this.close();
    else this.show(false);
  }

  focus(): void {
    const handle = this.window?.handle;
    if (handle?.isFocused()) this.close();
    else if (handle) handle.focus();
    else this.show(true);
  }

  narrower(): void {
    this.setWidth(narrower(this.width));
  }

  wider(): void {
    this.setWidth(wider(this.width));
  }

  setWidth(width: number): void {
    if (!PLACEMENTS[this.mode].hasWidth) return;
    this.width = withinBounds(width);
    this.options.onWidth(this.width);
    this.showAgain();
  }

  nextMode(): void {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
    this.options.onMode(this.mode);
    this.showAgain();
  }

  private showAgain(): void {
    const { window } = this;
    if (!window) return;
    const focus = window.handle?.isFocused() ?? false;
    this.hide?.();
    this.show(focus, window);
  }

  close(): void {
    this.window?.stop();
    this.hide?.();
    this.window = undefined;
    this.hide = undefined;
  }

  private handleKey(data: string): boolean {
    const { keys } = this.options;
    if (this.typedTowardsACommand(data)) return true;
    if (matchesKey(data, keys.toggle)) this.close();
    else if (matchesKey(data, keys.focus)) this.focus();
    else if (matchesKey(data, keys.narrower)) this.narrower();
    else if (matchesKey(data, keys.wider)) this.wider();
    else if (matchesKey(data, keys.mode)) this.nextMode();
    else return false;
    return true;
  }

  private typedTowardsACommand(data: string): boolean {
    const typed = this.commands.map((command) => ({ command, typed: command.typing.typed(data) }));
    for (const { command } of typed.filter((each) => each.typed === "whole")) command.act();
    return typed.some((each) => each.typed !== "no");
  }

  private newWindow(tui: TUI, theme: Theme, keybindings: Pick<KeybindingsManager, "matches">): DevloopWindow {
    const panels = this.options.panels(theme, () => tui.requestRender());
    return new DevloopWindow(tui, theme, keybindings, panels, {
      resizeTo: (width) => this.setWidth(width),
      handleDockKey: (data) => this.handleKey(data),
      focusKey: this.options.keys.focus,
      mode: () => this.mode,
      showKeys: (title, keys) => this.options.showKeys(`${title} keys`, inTwoColumns([...keys, ...this.ownKeys()])),
    });
  }

  private ownKeys(): string[][] {
    const { keys } = this.options;
    return [
      [`${keys.focus} ${keys.toggle}`, "hide the panels"],
      [`${keys.narrower} ${keys.wider}`, "narrower or wider"],
      [keys.mode, "float, vertical or horizontal"],
      ...this.options.commands.map((command) => [command.keys, command.does]),
    ];
  }

  private show(focus: boolean, open?: DevloopWindow): void {
    const opened = (...where: Parameters<Dock["newWindow"]>) => {
      this.window = open ?? this.newWindow(...where);
      return this.window;
    };
    this.hide = PLACEMENTS[this.mode].place(this.ui, opened, { focus, width: this.width });
  }
}
