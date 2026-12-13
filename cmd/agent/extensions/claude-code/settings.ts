import { join } from "node:path";
import { Type } from "typebox";
import { defineStrictObject, listSchemaProblems, type Validated } from "../devloop/schema.ts";
import { SettingsFile } from "../devloop/settings-file.ts";
import defaults from "./defaults.json" with { type: "json" };

export const LEVELS = ["off", "research", "max"] as const;

export type Level = (typeof LEVELS)[number];

export type Change = { level?: Level; writes?: boolean };

export type ProjectSetting = { name: string; path: string };

export type ChangeResult = { setByProject?: ProjectSetting; saveProblem?: string };

export type Folders = { cwd: string; agentDir: string };

const FILE_NAME = "claude-code";

const ChangeSchema = Type.Partial(
  defineStrictObject({
    level: Type.Union(LEVELS.map((level) => Type.Literal(level))),
    writes: Type.Boolean(),
  }),
);

function validate(value: unknown): Validated<Change> {
  const problems = listSchemaProblems(ChangeSchema, value);
  return problems.length ? { problems } : { loaded: value as Change };
}

export class Settings {
  private constructor(
    private readonly userFile: SettingsFile,
    private readonly projectFile: SettingsFile,
    private readonly setByProject: Change,
    private chosen: Required<Change>,
    readonly problems: string[],
  ) {}

  static load({ cwd, agentDir }: Folders): Settings {
    const userFile = SettingsFile.find(agentDir, FILE_NAME);
    const projectFile = SettingsFile.find(join(cwd, ".shannon"), FILE_NAME);
    const user = userFile.validate(validate);
    const project = projectFile.validate(validate);
    const shipped = { level: defaults.level as Level, writes: defaults.writes };
    const chosen = { ...shipped, ...user.loaded, ...project.loaded };
    return new Settings(userFile, projectFile, project.loaded ?? {}, chosen, [...user.problems, ...project.problems]);
  }

  get level(): Level {
    return this.chosen.level;
  }

  get writes(): boolean {
    return this.chosen.writes;
  }

  change(change: Change): ChangeResult {
    const name = Object.keys(change).find((each) => each in this.setByProject);
    if (name) return { setByProject: { name, path: this.projectFile.path } };
    this.chosen = { ...this.chosen, ...change };
    return { saveProblem: this.save(change) };
  }

  private save(change: Change): string | undefined {
    return this.userFile.replace(validate, { ...this.userFile.validate(validate).loaded, ...change });
  }
}
