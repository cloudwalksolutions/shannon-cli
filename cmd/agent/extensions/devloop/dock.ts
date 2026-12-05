import type { ExtensionUIContext, KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import { type KeyId, matchesKey, type TUI } from "@earendil-works/pi-tui";
import { OutputView } from "./output.ts";
import { DevloopWindow, type Feeds, type WindowOptions } from "./window.ts";

const MIN_WIDTH = 20;
const MAX_WIDTH = 80;
const RESIZE_STEP = 5;

export type DockUi = Pick<ExtensionUIContext, "custom">;

export type DockKeys = { toggle: string; focus: string; narrower: string; wider: string; lazygit: string };

export type DockOptions = WindowOptions & {
  width: number;
  onWidth(width: number): void;
  keys: DockKeys;
  lazygit(): void;
};

type MakeWindow = (tui: TUI, theme: Theme, keybindings: KeybindingsManager) => DevloopWindow;

export class Dock {
  private window?: DevloopWindow;
  private hide?: () => void;
  private width: number;

  constructor(
    private readonly ui: DockUi,
    private readonly feeds: Feeds,
    private readonly options: DockOptions,
  ) {
    this.width = options.width;
  }

  toggle(): void {
    if (this.window) this.close();
    else this.open({ focus: false });
  }

  focus(): void {
    const handle = this.window?.handle;
    if (handle?.isFocused()) this.window?.nextSection();
    else if (handle) handle.focus();
    else this.open({ focus: true });
  }

  narrower(): void {
    this.setWidth(this.width - RESIZE_STEP);
  }

  wider(): void {
    this.setWidth(this.width + RESIZE_STEP);
  }

  private answer(data: string): boolean {
    const { keys } = this.options;
    if (matchesKey(data, keys.toggle as KeyId)) this.close();
    else if (matchesKey(data, keys.focus as KeyId)) this.focus();
    else if (matchesKey(data, keys.narrower as KeyId)) this.narrower();
    else if (matchesKey(data, keys.wider as KeyId)) this.wider();
    else if (matchesKey(data, keys.lazygit as KeyId)) this.options.lazygit();
    else return false;
    return true;
  }

  setWidth(width: number): void {
    this.width = Math.min(Math.max(Math.round(width), MIN_WIDTH), MAX_WIDTH);
    this.options.onWidth(this.width);
    const { window } = this;
    if (!window) return;
    const focus = window.handle?.isFocused() ?? false;
    this.hide?.();
    this.show(() => window, { focus });
  }

  close(): void {
    this.window?.stop();
    this.hide?.();
    this.window = undefined;
    this.hide = undefined;
  }

  private open({ focus }: { focus: boolean }): void {
    this.show(
      (tui, theme, keybindings) =>
        new DevloopWindow(tui, theme, keybindings, this.feeds, this.options, {
          resizeTo: (width) => this.setWidth(width),
          answer: (data) => this.answer(data),
          showOutput: (title, text) => this.showOutput(title, text),
        }),
      { focus },
    );
  }

  private showOutput(title: string, text: string): void {
    this.ui.custom<void>(
      (_tui, theme, keybindings, done) => new OutputView(theme, keybindings, title, text, () => done(undefined)),
      { overlay: true, overlayOptions: { anchor: "center", width: "80%", maxHeight: "80%" } },
    );
  }

  private show(makeWindow: MakeWindow, { focus }: { focus: boolean }): void {
    this.ui.custom<void>(
      (tui, theme, keybindings, done) => {
        this.window = makeWindow(tui, theme, keybindings);
        this.hide = () => done(undefined);
        return this.window;
      },
      {
        overlay: true,
        overlayOptions: { anchor: "top-right", width: `${this.width}%`, nonCapturing: true },
        onHandle: (handle) => {
          if (this.window) this.window.handle = handle;
          if (focus) handle.focus();
        },
      },
    );
  }
}
