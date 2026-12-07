import type { Output } from "./output.ts";
import { type Polling, poll } from "./poll.ts";
import type { Run } from "./runs.ts";

type Loaded = { logs: string } | { error: string };

type World = {
  logsOf(run: Run, signal: AbortSignal): Promise<string>;
  showOutput(title: string, text: string, onClose: () => void): Output;
  isRunning(run: Run): boolean;
  everyMs: number;
};

export class LogView {
  private logs?: string;
  private readonly output: Output;
  private readonly reloading: Polling;

  constructor(run: Run, world: World) {
    this.output = world.showOutput(`${run.name} logs`, "Loading logs…", () => this.stop());
    this.reloading = poll(
      (signal): Promise<Loaded> =>
        world.logsOf(run, signal).then(
          (logs) => ({ logs }),
          (error: Error) => ({ error: error.message }),
        ),
      (loaded) => {
        this.show(loaded);
        if (!world.isRunning(run)) this.stop();
      },
      () => world.everyMs,
    );
  }

  stop(): void {
    this.reloading.stop();
  }

  private show(loaded: Loaded): void {
    if ("logs" in loaded) this.logs = loaded.logs;
    this.output.setText(this.textAfter(loaded));
  }

  private textAfter(loaded: Loaded): string {
    if ("logs" in loaded) return loaded.logs;
    if (this.logs === undefined) return loaded.error;
    return `${this.logs}\n\nCouldn't load the logs again: ${loaded.error}`;
  }
}
