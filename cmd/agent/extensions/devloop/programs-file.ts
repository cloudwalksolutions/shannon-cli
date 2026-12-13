import { Type } from "typebox";
import { Value } from "typebox/value";
import { JobSchema, type ProgramDefinitions, ServerSchema, validatePrograms } from "./programs.ts";
import { defineStrictObject, listSchemaProblems, type Validated } from "./schema.ts";
import type { SettingsFile, ValidatedFile } from "./settings-file.ts";

const Schema = defineStrictObject({
  servers: Type.Optional(Type.Array(ServerSchema)),
  jobs: Type.Optional(Type.Array(JobSchema)),
});

function validateProgramsFile(value: unknown): Validated<ProgramDefinitions> {
  if (!Value.Check(Schema, value)) return { problems: listSchemaProblems(Schema, value) };
  const programs = { servers: value.servers ?? [], jobs: value.jobs ?? [] };
  const problems = validatePrograms(programs);
  return problems.length ? { problems } : { loaded: programs };
}

export class ProgramsFile {
  private readonly file: ValidatedFile<ProgramDefinitions>;

  constructor(file: SettingsFile) {
    this.file = file.validatedBy(validateProgramsFile);
  }

  load(): { definitions?: ProgramDefinitions; problems: string[] } {
    const { loaded, problems } = this.file.load();
    if (problems.length) return { definitions: { servers: [], jobs: [] }, problems };
    return { definitions: loaded, problems };
  }

  save({ servers, jobs }: ProgramDefinitions): string | undefined {
    const nonEmptyLists = { ...(servers.length && { servers }), ...(jobs.length && { jobs }) };
    return this.file.save(nonEmptyLists);
  }
}
