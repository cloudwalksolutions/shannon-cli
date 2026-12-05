import type { ExtensionUIContext, KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import { matchesKey, type TUI } from "@earendil-works/pi-tui";
import { type Config, DOCK_WIDTH } from "./config.ts";
import { OutputView } from "./output.ts";
import { type Actions, DevloopWindow, type TellAgent, type WindowOptions } from "./window.ts";

const RESIZE_STEP = 5;
const OUTPUT_HEIGHT = 80;

export type DockUi = Pick<ExtensionUIContext, "custom">;

export type DockOptions = WindowOptions & {
  width: number;
  onWidth(width: number): void;
  keys: Config["keys"];
  lazygit(): void;
};

const withinBounds = (width: number) => Math.min(Math.max(Math.round(width), DOCK_WIDTH.min), DOCK_WIDTH.max);

type MakeWindow = (tui: TUI, theme: Theme, keybindings: KeybindingsManager) => DevloopWindow;

export class Dock {
  private window?: DevloopWindow;
  private hide?: () => void;
  private width: number;
  private tellAgent: TellAgent;

  constructor(
    private readonly ui: DockUi,
    private readonly actions: Actions,
    private readonly options: DockOptions,
  ) {
    this.width = withinBounds(options.width);
    this.tellAgent = options.tellAgent;
  }

  toggle(): void {
    if (this.window) this.close();
    else this.open(false);
  }

  focus(): void {
    const handle = this.window?.handle;
    if (handle?.isFocused()) this.window?.nextSection();
    else if (handle) handle.focus();
    else this.open(true);
  }

  narrower(): void {
    this.setWidth(this.width - RESIZE_STEP);
  }

  wider(): void {
    this.setWidth(this.width + RESIZE_STEP);
  }

  setWidth(width: number): void {
    this.width = withinBounds(width);
    this.options.onWidth(this.width);
    const { window } = this;
    if (!window) return;
    const focus = window.handle?.isFocused() ?? false;
    this.hide?.();
    this.show(() => window, focus);
  }

  close(): void {
    this.window?.stop();
    this.hide?.();
    this.window = undefined;
    this.hide = undefined;
  }

  private open(focus: boolean): void {
    const options = {
      ...this.options,
      tellAgent: this.tellAgent,
      onTellAgent: (change: Partial<TellAgent>) => this.setTellAgent(change),
    };
    this.show(
      (tui, theme, keybindings) =>
        new DevloopWindow(tui, theme, keybindings, this.actions, options, {
          resizeTo: (width) => this.setWidth(width),
          handleDockKey: (data) => this.handleKey(data),
          showOutput: (title, text) => this.showOutput(title, text),
        }),
      focus,
    );
  }

  private setTellAgent(change: Partial<TellAgent>): void {
    this.tellAgent = { ...this.tellAgent, ...change };
    this.options.onTellAgent(change);
  }

  private handleKey(data: string): boolean {
    const { keys } = this.options;
    if (matchesKey(data, keys.toggle)) this.close();
    else if (matchesKey(data, keys.focus)) this.focus();
    else if (matchesKey(data, keys.narrower)) this.narrower();
    else if (matchesKey(data, keys.wider)) this.wider();
    else if (matchesKey(data, keys.lazygit)) this.options.lazygit();
    else return false;
    return true;
  }

  private showOutput(title: string, text: string): void {
    this.ui.custom<void>(
      (tui, theme, keybindings, done) => {
        const rows = () => Math.max(Math.floor((tui.terminal.rows * OUTPUT_HEIGHT) / 100) - 2, 1);
        return new OutputView(theme, keybindings, title, text, rows, () => done(undefined));
      },
      { overlay: true, overlayOptions: { anchor: "center", width: "80%", maxHeight: `${OUTPUT_HEIGHT}%` } },
    );
  }

  private show(makeWindow: MakeWindow, focus: boolean): void {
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
