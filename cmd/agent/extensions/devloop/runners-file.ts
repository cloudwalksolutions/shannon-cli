import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { type Runner, RunnerSchema, validateRunner } from "./runners.ts";
import { closed, inFile, parseJson, problemsIn, saveJson } from "./schema.ts";

const Schema = closed({ runners: Type.Array(RunnerSchema) });

function validateRunners(runners: Runner[]): string[] {
  return runners.flatMap((runner, at) => {
    const invalid = validateRunner(runner, runners.slice(0, at));
    return invalid ? [`runners.${at}: ${invalid}`] : [];
  });
}

export class RunnersFile {
  constructor(private readonly path: string) {}

  load(): { runners?: Runner[]; problems: string[] } {
    if (!existsSync(this.path)) return { problems: [] };
    const problems = this.problemsOr();
    return Array.isArray(problems)
      ? { runners: [], problems: problems.map(inFile(this.path)) }
      : { runners: problems.runners, problems: [] };
  }

  private problemsOr(): string[] | { runners: Runner[] } {
    let text: string;
    try {
      text = readFileSync(this.path, "utf8");
    } catch (error) {
      return [`The file could not be read: ${(error as Error).message}`];
    }
    const parsed = parseJson(text);
    if (!Value.Check(Schema, parsed)) return problemsIn(Schema, parsed);
    const problems = validateRunners(parsed.runners);
    return problems.length ? problems : parsed;
  }

  save(runners: Runner[]): string | undefined {
    if (this.load().problems.length > 0) return `${basename(this.path)} could not be read; fix it first`;
    return saveJson(this.path, { runners });
  }
}
