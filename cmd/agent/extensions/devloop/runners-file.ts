import { Type } from "typebox";
import { Value } from "typebox/value";
import { type Runner, RunnerSchema, validateRunner } from "./runners.ts";
import { closed, problemsIn, type Validated } from "./schema.ts";
import { SettingsFile } from "./settings-file.ts";

const Schema = closed({ runners: Type.Array(RunnerSchema) });

function validateRunners(runners: Runner[]): string[] {
  return runners.flatMap((runner, at) => {
    const invalid = validateRunner(runner, runners.slice(0, at));
    return invalid ? [`runners.${at}: ${invalid}`] : [];
  });
}

function validateWrittenRunners(written: unknown): Validated<Runner[]> {
  if (!Value.Check(Schema, written)) return { problems: problemsIn(Schema, written) };
  const problems = validateRunners(written.runners);
  return problems.length ? { problems } : { held: written.runners };
}

export class RunnersFile {
  private readonly file: SettingsFile;

  constructor(at: string | SettingsFile) {
    this.file = typeof at === "string" ? new SettingsFile(at) : at;
  }

  load(): { runners?: Runner[]; problems: string[] } {
    const { held, problems } = this.file.validate(validateWrittenRunners);
    return problems.length ? { runners: [], problems } : { runners: held, problems };
  }

  save(runners: Runner[]): string | undefined {
    return this.file.replace(validateWrittenRunners, { runners });
  }
}
