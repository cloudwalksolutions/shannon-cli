import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { type Runner, RunnerSchema } from "./runners.ts";
import { inFile, parseJson, problemsIn } from "./schema.ts";

const Schema = Type.Object({ runners: Type.Array(RunnerSchema) });

export class RunnersFile {
  constructor(private readonly path: string) {}

  load(): { runners?: Runner[]; problems: string[] } {
    if (!existsSync(this.path)) return { problems: [] };
    const parsed = parseJson(readFileSync(this.path, "utf8"));
    if (Value.Check(Schema, parsed)) return { runners: parsed.runners, problems: [] };
    return { runners: [], problems: problemsIn(Schema, parsed).map(inFile(this.path)) };
  }

  save(runners: Runner[]): string | undefined {
    if (this.load().problems.length > 0) return `${basename(this.path)} could not be read; fix it first`;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify({ runners }, null, 2)}\n`);
    return undefined;
  }
}
