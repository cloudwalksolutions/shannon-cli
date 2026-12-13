import { Checkout, listForBranch } from "./checkout.ts";
import {
  type Exec,
  type ExecFactory,
  fillPlaceholders,
  type Row,
  readField,
  readRequiredField,
  runJsonList,
  runWithVars,
  truncateOutput,
} from "./command.ts";
import { isPlainObject, parseJson } from "./json.ts";
import type { Provider, Run, RunsView } from "./runs.ts";
import type { Failure } from "./test-runner.ts";

export class Pipeline {
  constructor(
    private readonly provider: Provider,
    private readonly buildExec: ExecFactory,
  ) {}

  async listRuns(branch: string | undefined, signal?: AbortSignal): Promise<RunsView> {
    const exec = this.buildExec(signal);
    const list = (name: string) => this.list(exec, name);
    if (branch !== undefined) return listForBranch({ name: branch }, list);
    const defaultBranch = await this.readDefaultBranch(exec);
    return defaultBranch
      ? listForBranch({ name: defaultBranch }, list)
      : new Checkout(exec).listForCurrentBranch(list);
  }

  private async readDefaultBranch(exec: Exec): Promise<string | undefined> {
    const { defaultBranch } = this.provider;
    if (!defaultBranch) return undefined;
    try {
      return (await runWithVars(exec, defaultBranch, {})).trim() || undefined;
    } catch {
      return undefined;
    }
  }

  async lookUp(run: Run, signal?: AbortSignal): Promise<Run | undefined> {
    const { view } = this.provider;
    if (!view) return undefined;
    const row = parseJson(await runWithVars(this.buildExec(signal), view, { id: run.id }));
    if (!isPlainObject(row)) throw new Error(`${view[0]} did not print a JSON object`);
    return this.parseRun(row);
  }

  buildFailure(runId: string, report: string): Failure {
    const command = fillPlaceholders(this.provider.logs ?? [], { id: runId });
    return { name: runId, command, report, isExpected: false };
  }

  async readLogs(run: Run, signal?: AbortSignal): Promise<string> {
    const { logs } = this.provider;
    if (!logs) throw new Error("This provider has no logs command");
    return truncateOutput(await runWithVars(this.buildExec(signal), logs, { id: run.id }));
  }

  private async list(exec: Exec, branch: string): Promise<Run[]> {
    return (await runJsonList(exec, this.provider.list, { branch })).map((row) =>
      this.parseRun(row),
    );
  }

  private parseRun(row: Row): Run {
    const { list, fields, status } = this.provider;
    const statusText = String(
      fields.status.map((field) => row[field]).find((value) => value) ?? "",
    );
    const source = { command: list[0], item: "a run" };
    return {
      id: readRequiredField(row, fields.id, source),
      name: readRequiredField(row, fields.name, source),
      url: fields.url ? readField(row, fields.url) : "",
      status: Object.hasOwn(status, statusText) ? status[statusText] : "unknown",
      title: fields.title ? readField(row, fields.title) : undefined,
      started: fields.age ? Date.parse(String(row[fields.age])) || undefined : undefined,
    };
  }
}
