import { Type } from "typebox";
import { Value } from "typebox/value";
import { type Checked, CheckedFile } from "./checked-file.ts";
import { type Runner, RunnerSchema, validateRunner } from "./runners.ts";
import { closed, problemsIn } from "./schema.ts";

const Schema = closed({ runners: Type.Array(RunnerSchema) });

function validateRunners(runners: Runner[]): string[] {
  return runners.flatMap((runner, at) => {
    const invalid = validateRunner(runner, runners.slice(0, at));
    return invalid ? [`runners.${at}: ${invalid}`] : [];
  });
}

function checkRunners(written: unknown): Checked<Runner[]> {
  if (!Value.Check(Schema, written)) return { problems: problemsIn(Schema, written) };
  const problems = validateRunners(written.runners);
  return problems.length ? { problems } : { held: written.runners };
}

export class RunnersFile {
  private readonly file: CheckedFile<Runner[]>;

  constructor(path: string) {
    this.file = new CheckedFile(path, checkRunners);
  }

  load(): { runners?: Runner[]; problems: string[] } {
    const { held, problems } = this.file.load();
    return problems.length ? { runners: [], problems } : { runners: held, problems };
  }

  save(runners: Runner[]): string | undefined {
    return this.file.save({ runners });
  }
}
