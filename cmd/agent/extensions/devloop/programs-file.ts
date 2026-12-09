import { Type } from "typebox";
import { Value } from "typebox/value";
import { JobSchema, type ProgramDefinitions, ServerSchema, validatePrograms } from "./programs.ts";
import { closed, problemsIn, type Validated } from "./schema.ts";
import type { SettingsFile } from "./settings-file.ts";
import { WrittenFile } from "./written-file.ts";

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

const leaveOutWhatIsEmpty = ({ servers, jobs }: ProgramDefinitions) => ({
  ...(servers.length && { servers }),
  ...(jobs.length && { jobs }),
});

export class ProgramsFile extends WrittenFile<ProgramDefinitions> {
  constructor(at: string | SettingsFile) {
    super(at, validateWrittenPrograms, { servers: [], jobs: [] }, leaveOutWhatIsEmpty);
  }
}
