import type { Exec } from "./command.ts";
import { loadRunsView } from "./feed.ts";
import { type Provider, type Run, type RunsView, runLogs } from "./runs.ts";

export type Commands = (signal?: AbortSignal) => Exec;

export class Pipeline {
  constructor(
    private readonly provider: Provider,
    private readonly commands: Commands,
  ) {}

  get hasLogs(): boolean {
    return this.provider.logs !== undefined;
  }

  runsOn(branch: string | undefined, signal?: AbortSignal): Promise<RunsView> {
    return loadRunsView(this.commands(signal), this.provider, branch);
  }

  logsOf(run: Run, signal?: AbortSignal): Promise<string> {
    const { logs = [] } = this.provider;
    return runLogs(this.commands(signal), logs, run.id).catch((error: Error) => error.message);
  }
}
