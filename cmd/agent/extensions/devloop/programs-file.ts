import { Type } from "typebox";
import { Value } from "typebox/value";
import { type Checked, CheckedFile } from "./checked-file.ts";
import { JobSchema, type ProgramDefinitions, ServerSchema, validatePrograms } from "./programs.ts";
import { closed, problemsIn } from "./schema.ts";

const Schema = closed({
  servers: Type.Optional(Type.Array(ServerSchema)),
  jobs: Type.Optional(Type.Array(JobSchema)),
});

function checkPrograms(written: unknown): Checked<ProgramDefinitions> {
  if (!Value.Check(Schema, written)) return { problems: problemsIn(Schema, written) };
  const programs = { servers: written.servers ?? [], jobs: written.jobs ?? [] };
  const problems = validatePrograms(programs);
  return problems.length ? { problems } : { held: programs };
}

export class ProgramsFile {
  private readonly file: CheckedFile<ProgramDefinitions>;

  constructor(path: string) {
    this.file = new CheckedFile(path, checkPrograms);
  }

  load(): { programs?: ProgramDefinitions; problems: string[] } {
    const { held, problems } = this.file.load();
    if (problems.length) return { programs: { servers: [], jobs: [] }, problems };
    return { programs: held, problems };
  }

  save({ servers, jobs }: ProgramDefinitions): string | undefined {
    return this.file.save({ ...(servers.length && { servers }), ...(jobs.length && { jobs }) });
  }
}
