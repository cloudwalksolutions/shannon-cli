import { Checkout, listOn } from "./checkout.ts";
import type { Commands } from "./command.ts";
import { listRuns, type Provider, type Run, type RunsView, runLogs } from "./runs.ts";

export class Pipeline {
  constructor(
    private readonly provider: Provider,
    private readonly commands: Commands,
  ) {}

  get hasLogs(): boolean {
    return this.provider.logs !== undefined;
  }

  async runsOn(asked: string | undefined, signal?: AbortSignal): Promise<RunsView> {
    const exec = this.commands(signal);
    const on = asked === undefined ? await new Checkout(exec).currentBranch() : { name: asked };
    const { branch, rows, error } = await listOn(on, (name) => listRuns(exec, this.provider, name));
    return { branch, runs: rows, error };
  }

  logsOf(run: Run, signal?: AbortSignal): Promise<string> {
    const { logs = [] } = this.provider;
    return runLogs(this.commands(signal), logs, run.id).catch((error: Error) => error.message);
  }
}
