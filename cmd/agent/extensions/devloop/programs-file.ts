import { Type } from "typebox";
import { Value } from "typebox/value";
import { JobSchema, type ProgramDefinitions, ServerSchema, validatePrograms } from "./programs.ts";
import { closed, problemsIn, type Validated } from "./schema.ts";
import type { SettingsFile } from "./settings-file.ts";

const Schema = closed({
  servers: Type.Optional(Type.Array(ServerSchema)),
  jobs: Type.Optional(Type.Array(JobSchema)),
});

function validateWrittenPrograms(written: unknown): Validated<ProgramDefinitions> {
  if (!Value.Check(Schema, written)) return { problems: problemsIn(Schema, written) };
  const programs = { servers: written.servers ?? [], jobs: written.jobs ?? [] };
  const problems = validatePrograms(programs);
  return problems.length ? { problems } : { held: programs };
}

export class ProgramsFile {
  constructor(private readonly file: SettingsFile) {}

  load(): { definitions?: ProgramDefinitions; problems: string[] } {
    const { held, problems } = this.file.validate(validateWrittenPrograms);
    if (problems.length) return { definitions: { servers: [], jobs: [] }, problems };
    return { definitions: held, problems };
  }

  save({ servers, jobs }: ProgramDefinitions): string | undefined {
    const nonEmptyLists = { ...(servers.length && { servers }), ...(jobs.length && { jobs }) };
    return this.file.replace(validateWrittenPrograms, nonEmptyLists);
  }
}
