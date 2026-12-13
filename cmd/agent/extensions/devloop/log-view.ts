import type { AgentReports } from "./agent-reports.ts";
import type { Output, ShowOutput } from "./output.ts";
import { type Polling, poll } from "./poll.ts";
import type { Run } from "./runs.ts";

type LogsResult = { logs: string } | { error: string };

type World = {
  readLogs(run: Run, signal: AbortSignal): Promise<string>;
  showOutput: ShowOutput;
  reports: Pick<AgentReports, "tellAgent">;
  isRunning(run: Run): boolean;
  intervalMs: number;
};

export class LogView {
  private logs?: string;
  private readonly output: Output;
  private readonly polling: Polling;

  constructor(run: Run, world: World) {
    this.output = world.showOutput(
      `${run.name} logs`,
      "Loading logs…",
      () => this.stop(),
      world.reports,
    );
    this.polling = poll(
      (signal): Promise<LogsResult> =>
        world.readLogs(run, signal).then(
          (logs) => ({ logs }),
          (error: Error) => ({ error: error.message }),
        ),
      (result) => {
        this.show(result);
        if (!world.isRunning(run)) this.stop();
      },
      () => world.intervalMs,
    );
  }

  stop(): void {
    this.polling.stop();
  }

  private show(result: LogsResult): void {
    if ("logs" in result) this.logs = result.logs;
    this.output.setText(this.formatText(result));
  }

  private formatText(result: LogsResult): string {
    if ("logs" in result) return result.logs;
    if (this.logs === undefined) return result.error;
    return `${this.logs}\n\nCouldn't load the logs again: ${result.error}`;
  }
}
