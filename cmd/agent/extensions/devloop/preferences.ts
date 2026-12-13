import { type Static, type TObject, Type } from "typebox";
import { Value } from "typebox/value";
import { type Config, ModeSchema } from "./config.ts";
import { isPlainObject } from "./json.ts";
import { SettingsFile } from "./settings-file.ts";
import { parsePercent } from "./width.ts";

const ChoicesSchema = Type.Record(Type.String(), Type.Boolean());

const ProjectChoicesSchema = Type.Record(
  Type.String(),
  Type.Object({ tests: Type.Optional(ChoicesSchema), programs: Type.Optional(ChoicesSchema) }),
);

const SavedSchema = Type.Object({
  width: Type.Optional(Type.Number()),
  mode: Type.Optional(ModeSchema),
  hiddenPanels: Type.Optional(Type.Array(Type.String())),
  autoTell: Type.Optional(ProjectChoicesSchema),
});

export type SavingPanel = "tests" | "programs";

type Saved = Static<typeof SavedSchema>;

type Mode = Config["dock"]["mode"];

export class Preferences {
  private saved: Saved;
  private readonly file: SettingsFile;

  constructor(
    path: string,
    private readonly config: Pick<Config, "dock">,
  ) {
    this.file = new SettingsFile(path);
    this.saved = this.read();
  }

  get width(): number {
    return this.saved.width ?? parsePercent(this.config.dock.width);
  }

  get mode(): Mode {
    return this.saved.mode ?? this.config.dock.mode;
  }

  readAutoTellChoices(project: string, panel: SavingPanel): Record<string, boolean> {
    return this.saved.autoTell?.[project]?.[panel] ?? {};
  }

  saveAutoTellChoice(project: string, panel: SavingPanel, name: string, isOn: boolean): void {
    this.save((current) => {
      const projects = current.autoTell ?? {};
      const panels = projects[project] ?? {};
      const choices = { ...panels[panel], [name]: isOn };
      return { ...current, autoTell: { ...projects, [project]: { ...panels, [panel]: choices } } };
    });
  }

  get hiddenPanels(): string[] {
    return this.saved.hiddenPanels ?? [];
  }

  saveHiddenPanels(hiddenPanels: string[]): void {
    this.save((current) => ({ ...current, hiddenPanels }));
  }

  saveWidth(width: number): void {
    this.save((current) => ({ ...current, width }));
  }

  saveMode(mode: Mode): void {
    this.save((current) => ({ ...current, mode }));
  }

  private save(change: (current: Saved) => Saved): void {
    this.saved = change({ ...this.saved, ...this.read() });
    this.file.write(this.saved);
  }

  private read(): Saved {
    const value = this.file.readValue();
    return isPlainObject(value) ? (pickValidFields(SavedSchema, value) as Saved) : {};
  }
}

function pickValidFields(
  schema: TObject,
  source: Record<string, unknown>,
): Record<string, unknown> {
  const entries = Object.entries(schema.properties).flatMap(([name, expected]) => {
    const value = source[name];
    if (isPlainObject(value) && "properties" in expected) {
      const inner = pickValidFields(expected as TObject, value);
      return Object.keys(inner).length > 0 ? [[name, inner]] : [];
    }
    return value !== undefined && Value.Check(expected, value) ? [[name, value]] : [];
  });
  return Object.fromEntries(entries);
}
