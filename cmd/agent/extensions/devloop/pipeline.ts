import { Checkout, listOn } from "./checkout.ts";
import {
  type Commands,
  type Exec,
  newest,
  type Row,
  readField,
  readRequiredField,
  runFilled,
  runList,
} from "./command.ts";
import { isPlainObject, parseJson } from "./json-file.ts";
import type { Provider, Run, RunsView } from "./runs.ts";

export class Pipeline {
  constructor(
    private readonly provider: Provider,
    private readonly commands: Commands,
  ) {}

  async runsOn(asked: string | undefined, signal?: AbortSignal): Promise<RunsView> {
    const exec = this.commands(signal);
    const list = (branch: string) => this.list(exec, branch);
    return asked === undefined ? new Checkout(exec).listOnCurrentBranch(list) : listOn({ name: asked }, list);
  }

  async lookUp(run: Run, signal?: AbortSignal): Promise<Run | undefined> {
    const { view } = this.provider;
    if (!view) return undefined;
    const row = parseJson(await runFilled(this.commands(signal), view, { id: run.id }));
    if (!isPlainObject(row)) throw new Error(`${view[0]} did not print a JSON object`);
    return this.toRun(row);
  }

  async logsOf(run: Run, signal?: AbortSignal): Promise<string> {
    const { logs } = this.provider;
    if (!logs) throw new Error("This provider has no logs command");
    return newest(await runFilled(this.commands(signal), logs, { id: run.id }));
  }

  private async list(exec: Exec, branch: string): Promise<Run[]> {
    return (await runList(exec, this.provider.list, { branch })).map((row) => this.toRun(row));
  }

  private toRun(row: Row): Run {
    const { list, fields, status } = this.provider;
    const word = String(fields.status.map((field) => row[field]).find((value) => value) ?? "");
    const printed = { by: list[0], a: "a run" };
    return {
      id: readRequiredField(row, fields.id, printed),
      name: readRequiredField(row, fields.name, printed),
      url: fields.url ? readField(row, fields.url) : "",
      status: Object.hasOwn(status, word) ? status[word] : "unknown",
      title: fields.title ? readField(row, fields.title) : undefined,
      started: fields.age ? Date.parse(String(row[fields.age])) || undefined : undefined,
    };
  }
}
