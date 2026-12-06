import type { ExtensionUIContext, KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import { type Component, getKeybindings, matchesKey, type TUI } from "@earendil-works/pi-tui";
import { type Config, DOCK_WIDTH, keysOf } from "./config.ts";
import type { Paint } from "./frame.ts";
import type { Section } from "./section.ts";
import { DevloopWindow } from "./window.ts";

const RESIZE_STEP = 5;

const MIN_COLUMNS = 28;

const BELOW_THE_EDITOR = "devloop";

export type DockUi = Pick<ExtensionUIContext, "custom" | "setWidget">;

type FocusTracking = TUI & { getFocusedComponent(): Component | null };

function keyboardOf(tui: FocusTracking, window: DevloopWindow): NonNullable<DevloopWindow["handle"]> {
  let before: Component | null = null;
  const isFocused = () => tui.getFocusedComponent() === window;
  return {
    isFocused,
    focus: () => {
      if (!isFocused()) before = tui.getFocusedComponent();
      tui.setFocus(window);
    },
    unfocus: () => tui.setFocus(before),
  };
}

type Mode = Config["dock"]["mode"];

const MODES: Mode[] = ["float", "vertical", "horizontal"];

export type DockOptions = {
  mode?: Mode;
  onMode(mode: Mode): void;
  showKeys(title: string, text: string): void;
  width: number;
  onWidth(width: number): void;
  keys: Config["keys"];
  lazygit(): void;
  sections(theme: Paint, changed: () => void): Section[];
};

function inTwoColumns(rows: string[][]): string {
  const widest = Math.max(...rows.map(([first]) => first.length));
  return rows.map(([first, second]) => `${first.padEnd(widest + 2)}${second}`).join("\n");
}

const withinBounds = (width: number) => Math.min(Math.max(Math.round(width), DOCK_WIDTH.min), DOCK_WIDTH.max);

export class Dock {
  private window?: DevloopWindow;
  private hide?: () => void;
  private width: number;
  private mode: Mode;
  private lazygitTyped = 0;

  constructor(
    private readonly ui: DockUi,
    private readonly options: DockOptions,
  ) {
    this.width = withinBounds(options.width);
    this.mode = options.mode ?? "float";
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
    this.setWidth(this.width - RESIZE_STEP);
  }

  wider(): void {
    this.setWidth(this.width + RESIZE_STEP);
  }

  setWidth(width: number): void {
    if (this.mode === "horizontal") return;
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
    if (this.typedTowardsLazygit(data)) return true;
    if (matchesKey(data, keys.toggle)) this.close();
    else if (matchesKey(data, keys.focus)) this.focus();
    else if (matchesKey(data, keys.narrower)) this.narrower();
    else if (matchesKey(data, keys.wider)) this.wider();
    else if (matchesKey(data, keys.mode)) this.nextMode();
    else return false;
    return true;
  }

  private typedTowardsLazygit(data: string): boolean {
    const sequence = keysOf(this.options.keys.lazygit);
    const typed = this.lazygitTyped;
    this.lazygitTyped = 0;
    if (!matchesKey(data, sequence[typed])) return false;
    if (typed + 1 === sequence.length) this.options.lazygit();
    else this.lazygitTyped = typed + 1;
    return true;
  }

  private newWindow(tui: TUI, theme: Theme, keybindings: Pick<KeybindingsManager, "matches">): DevloopWindow {
    const sections = this.options.sections(theme, () => tui.requestRender());
    return new DevloopWindow(tui, theme, keybindings, sections, {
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
      [keys.lazygit, "lazygit"],
    ];
  }

  private show(focus: boolean, open?: DevloopWindow): void {
    if (this.mode === "horizontal") this.showBelowTheEditor(focus, open);
    else this.showFloating(focus, open);
  }

  private showBelowTheEditor(focus: boolean, open?: DevloopWindow): void {
    this.ui.setWidget(
      BELOW_THE_EDITOR,
      (tui, theme) => {
        const window = open ?? this.newWindow(tui, theme, getKeybindings());
        window.handle = keyboardOf(tui as FocusTracking, window);
        if (focus) window.handle.focus();
        this.window = window;
        return window;
      },
      { placement: "belowEditor" },
    );
    this.hide = () => {
      const handle = this.window?.handle;
      if (handle?.isFocused()) handle.unfocus();
      this.ui.setWidget(BELOW_THE_EDITOR, undefined);
    };
  }

  private showFloating(focus: boolean, open?: DevloopWindow): void {
    this.ui.custom<void>(
      (tui, theme, keybindings, done) => {
        this.window = open ?? this.newWindow(tui, theme, keybindings);
        this.hide = () => done(undefined);
        return this.window;
      },
      {
        overlay: true,
        overlayOptions: { anchor: "top-right", width: `${this.width}%`, minWidth: MIN_COLUMNS, nonCapturing: true },
        onHandle: (handle) => {
          if (this.window) this.window.handle = handle;
          if (focus) handle.focus();
        },
      },
    );
  }
}
