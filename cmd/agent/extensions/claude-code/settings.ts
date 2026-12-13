import { join } from "node:path";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { defineStrictObject, listSchemaProblems, type Validated } from "../devloop/schema.ts";
import { SettingsFile, type ValidatedFile } from "../devloop/settings-file.ts";
import defaults from "./defaults.json" with { type: "json" };
import { LEVELS, type Level, type Usage } from "./policy.ts";

export type SettingsUpdate = Partial<Usage>;

export type UpdateProblem =
  | { kind: "setByProject"; name: string; path: string }
  | { kind: "notSaved"; reason: string };

export type Folders = { cwd: string; agentDir: string };

type Files = { user: ValidatedFile<SettingsUpdate>; project: ValidatedFile<SettingsUpdate> };

const FILE_NAME = "claude-code";

const PROJECT_FOLDER = ".shannon";

const UsageSchema = defineStrictObject({
  level: Type.Union(LEVELS.map((level) => Type.Literal(level))),
  writes: Type.Boolean(),
});

const UpdateSchema = Type.Partial(UsageSchema);

const SHIPPED: Usage = Value.Parse(UsageSchema, {
  level: defaults.level,
  writes: defaults.writes,
});

function validate(value: unknown): Validated<SettingsUpdate> {
  if (!Value.Check(UpdateSchema, value)) {
    return { problems: listSchemaProblems(UpdateSchema, value) };
  }

  return { loaded: value };
}

export class Settings implements Usage {
  readonly problems: string[];
  private readonly projectSettings: SettingsUpdate;
  private usage: Usage;

  private constructor(private readonly files: Files) {
    const user = files.user.load();
    const project = files.project.load();

    this.projectSettings = project.loaded ?? {};
    this.usage = { ...SHIPPED, ...user.loaded, ...project.loaded };
    this.problems = [...user.problems, ...project.problems];
  }

  static findFiles({ cwd, agentDir }: Folders): Files {
    return {
      user: SettingsFile.find(agentDir, FILE_NAME).validatedBy(validate),
      project: SettingsFile.find(join(cwd, PROJECT_FOLDER), FILE_NAME).validatedBy(validate),
    };
  }

  static load(folders: Folders): Settings {
    return new Settings(Settings.findFiles(folders));
  }

  get level(): Level {
    return this.usage.level;
  }

  get writes(): boolean {
    return this.usage.writes;
  }

  update(update: SettingsUpdate): UpdateProblem | undefined {
    const name = this.findProjectSetting(update);
    if (name) return { kind: "setByProject", name, path: this.files.project.path };

    this.usage = { ...this.usage, ...update };

    const reason = this.save(update);
    if (reason) return { kind: "notSaved", reason };

    return undefined;
  }

  private findProjectSetting(update: SettingsUpdate): string | undefined {
    return Object.keys(update).find((name) => name in this.projectSettings);
  }

  private save(update: SettingsUpdate): string | undefined {
    const saved = this.files.user.load().loaded;

    return this.files.user.save({ ...saved, ...update });
  }
}
