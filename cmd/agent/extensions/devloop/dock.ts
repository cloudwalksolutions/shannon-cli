import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type { RunsView } from "./panel.ts";
import { RunsWindow } from "./window.ts";

export type DockUi = Pick<ExtensionUIContext, "custom">;

export type DockOptions = { everyMs: number; width: `${number}%` };

export class RunsDock {
  private window?: RunsWindow;
  private done?: () => void;

  constructor(
    private readonly ui: DockUi,
    private readonly load: () => Promise<RunsView>,
    private readonly options: DockOptions,
  ) {}

  toggle(): void {
    if (this.window) this.close();
    else this.open({ focus: false });
  }

  focus(): void {
    if (this.window?.handle) this.window.handle.focus();
    else this.open({ focus: true });
  }

  close(): void {
    this.window?.stop();
    this.done?.();
    this.window = undefined;
    this.done = undefined;
  }

  private open({ focus }: { focus: boolean }): void {
    this.ui.custom<void>(
      (tui, theme, keybindings, done) => {
        this.window = new RunsWindow(tui, theme, keybindings, this.load, this.options.everyMs);
        this.done = () => done(undefined);
        return this.window;
      },
      {
        overlay: true,
        overlayOptions: { anchor: "top-right", width: this.options.width, nonCapturing: true },
        onHandle: (handle) => {
          if (this.window) this.window.handle = handle;
          if (focus) handle.focus();
        },
      },
    );
  }
}
