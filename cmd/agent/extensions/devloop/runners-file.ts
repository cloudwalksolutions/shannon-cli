import { Type } from "typebox";
import { Value } from "typebox/value";
import { type RunnerDefinition, RunnerSchema, validateRunner } from "./runners.ts";
import { defineStrictObject, listSchemaProblems, type Validated } from "./schema.ts";
import type { SettingsFile, ValidatedFile } from "./settings-file.ts";

const Schema = defineStrictObject({ runners: Type.Array(RunnerSchema) });

function validateRunners(runners: RunnerDefinition[]): string[] {
  return runners.flatMap((runner, index) => {
    const problem = validateRunner(runner, runners.slice(0, index));
    return problem ? [`runners.${index}: ${problem}`] : [];
  });
}

function validateRunnersFile(value: unknown): Validated<RunnerDefinition[]> {
  if (!Value.Check(Schema, value)) return { problems: listSchemaProblems(Schema, value) };
  const problems = validateRunners(value.runners);
  return problems.length ? { problems } : { loaded: value.runners };
}

export class RunnersFile {
  private readonly file: ValidatedFile<RunnerDefinition[]>;

  constructor(file: SettingsFile) {
    this.file = file.validatedBy(validateRunnersFile);
  }

  load(): { definitions?: RunnerDefinition[]; problems: string[] } {
    const { loaded, problems } = this.file.load();
    return problems.length ? { definitions: [], problems } : { definitions: loaded, problems };
  }

  save(runners: RunnerDefinition[]): string | undefined {
    return this.file.save({ runners });
  }
}
