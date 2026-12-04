import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { poll } from "./feed.ts";
import { frame } from "./frame.ts";
import { RunsPanel, type RunsView } from "./panel.ts";

const SPIN_MS = 80;

export type DockUi = Pick<ExtensionUIContext, "custom">;

export type DockOptions = { everyMs: number; width: `${number}%` };

export class RunsDock {
  private closeOpen?: () => void;

  constructor(
    private readonly ui: DockUi,
    private readonly load: () => Promise<RunsView>,
    private readonly options: DockOptions,
  ) {}

  toggle(): void {
    if (this.closeOpen) this.close();
    else this.open();
  }

  close(): void {
    this.closeOpen?.();
    this.closeOpen = undefined;
  }

  private open(): void {
    this.ui.custom<void>(
      (tui, theme, _keybindings, done) => {
        const panel = new RunsPanel(theme);
        let title = "Runs";
        let running = false;
        const stopPolling = poll(this.load, (view) => {
          panel.show(view);
          title = view.branch ? `Runs · ${view.branch}` : "Runs";
          running = view.runs?.some((run) => run.status === "running") ?? false;
          tui.requestRender();
        }, this.options.everyMs);
        const spinner = setInterval(() => {
          if (!running) return;
          panel.tick();
          tui.requestRender();
        }, SPIN_MS);
        this.closeOpen = () => {
          stopPolling();
          clearInterval(spinner);
          done(undefined);
        };
        return {
          render: (width) => frame(theme, title, panel.render(width - 4), width),
          invalidate: () => panel.invalidate(),
        };
      },
      { overlay: true, overlayOptions: { anchor: "top-right", width: this.options.width, nonCapturing: true } },
    );
  }
}
