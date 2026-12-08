import { type Static, type TObject, Type } from "typebox";
import { Value } from "typebox/value";
import { type Config, ModeSchema } from "./config.ts";
import { isPlainObject } from "./json.ts";
import { SettingsFile } from "./settings-file.ts";
import { parsePercent } from "./width.ts";

const ToldSchema = Type.Object({
  tests: Type.Optional(Type.Boolean()),
  runs: Type.Optional(Type.Boolean()),
  programs: Type.Optional(Type.Boolean()),
});

const RememberedSchema = Type.Object({
  width: Type.Optional(Type.Number()),
  mode: Type.Optional(ModeSchema),
  tellAgent: Type.Optional(ToldSchema),
});

type Remembered = Static<typeof RememberedSchema>;

type Mode = Config["dock"]["mode"];

export type ToldPanel = "tests" | "runs" | "programs";

export class Preferences {
  private remembered: Remembered;
  private readonly file: SettingsFile;

  constructor(
    path: string,
    private readonly config: Pick<Config, "dock" | ToldPanel>,
  ) {
    this.file = new SettingsFile(path);
    this.remembered = this.read();
  }

  get width(): number {
    return this.remembered.width ?? parsePercent(this.config.dock.width);
  }

  get mode(): Mode {
    return this.remembered.mode ?? this.config.dock.mode;
  }

  tellsAgentAbout(panel: ToldPanel): boolean {
    return this.remembered.tellAgent?.[panel] ?? this.config[panel].tellAgent;
  }

  rememberWidth(width: number): void {
    this.remember((now) => ({ ...now, width }));
  }

  rememberMode(mode: Mode): void {
    this.remember((now) => ({ ...now, mode }));
  }

  rememberTelling(panel: ToldPanel, on: boolean): void {
    this.remember((now) => ({ ...now, tellAgent: { ...now.tellAgent, [panel]: on } }));
  }

  private remember(change: (now: Remembered) => Remembered): void {
    this.remembered = change({ ...this.remembered, ...this.read() });
    this.file.write(this.remembered);
  }

  private read(): Remembered {
    const written = this.file.readValue();
    return isPlainObject(written) ? (keepWhatFits(RememberedSchema, written) as Remembered) : {};
  }
}

function keepWhatFits(schema: TObject, written: Record<string, unknown>): Record<string, unknown> {
  const kept = Object.entries(schema.properties).flatMap(([name, expected]) => {
    const value = written[name];
    if (isPlainObject(value) && "properties" in expected) {
      const inner = keepWhatFits(expected as TObject, value);
      return Object.keys(inner).length > 0 ? [[name, inner]] : [];
    }
    return value !== undefined && Value.Check(expected, value) ? [[name, value]] : [];
  });
  return Object.fromEntries(kept);
}
