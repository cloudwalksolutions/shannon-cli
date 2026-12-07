import { Checkout, listOn } from "./checkout.ts";
import type { Commands } from "./command.ts";
import { listRuns, lookUpRun, type Provider, type Run, type RunsView, runLogs } from "./runs.ts";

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
    return listOn(on, (name) => listRuns(exec, this.provider, name));
  }

  get canLookUpRuns(): boolean {
    return this.provider.view !== undefined;
  }

  lookUp(run: Run, signal?: AbortSignal): Promise<Run> {
    return lookUpRun(this.commands(signal), this.provider, run.id);
  }

  logsOf(run: Run, signal?: AbortSignal): Promise<string> {
    const { logs = [] } = this.provider;
    return runLogs(this.commands(signal), logs, run.id);
  }
}
