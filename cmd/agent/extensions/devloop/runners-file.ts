import { basename } from "node:path";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { parseJson } from "./json.ts";
import { type Runner, RunnerSchema, validateRunner } from "./runners.ts";
import { closed, inFile, problemsIn } from "./schema.ts";
import { SettingsFile } from "./settings-file.ts";

const Schema = closed({ runners: Type.Array(RunnerSchema) });

function validateRunners(runners: Runner[]): string[] {
  return runners.flatMap((runner, at) => {
    const invalid = validateRunner(runner, runners.slice(0, at));
    return invalid ? [`runners.${at}: ${invalid}`] : [];
  });
}

export class RunnersFile {
  private readonly file: SettingsFile;

  constructor(path: string) {
    this.file = new SettingsFile(path);
  }

  load(): { runners?: Runner[]; problems: string[] } {
    const { text, unreadable } = this.file.read();
    if (text === undefined && unreadable === undefined) return { problems: [] };
    const problems = unreadable ? [`The file could not be read: ${unreadable}`] : this.problemsOr(text ?? "");
    return Array.isArray(problems)
      ? { runners: [], problems: problems.map(inFile(this.file.path)) }
      : { runners: problems.runners, problems: [] };
  }

  private problemsOr(text: string): string[] | { runners: Runner[] } {
    const parsed = parseJson(text);
    if (!Value.Check(Schema, parsed)) return problemsIn(Schema, parsed);
    const problems = validateRunners(parsed.runners);
    return problems.length ? problems : parsed;
  }

  save(runners: Runner[]): string | undefined {
    if (this.load().problems.length > 0) return `${basename(this.file.path)} could not be read; fix it first`;
    return this.file.write({ runners });
  }
}
