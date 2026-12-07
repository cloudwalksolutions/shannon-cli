import { readFileSync, writeFileSync } from "node:fs";
import { type Static, type TObject, Type } from "typebox";
import { Value } from "typebox/value";
import { type Config, ModeSchema } from "./config.ts";
import { parseJson } from "./schema.ts";
import { percentOf } from "./width.ts";

const ToldSchema = Type.Object({ tests: Type.Optional(Type.Boolean()), runs: Type.Optional(Type.Boolean()) });

const RememberedSchema = Type.Object({
  width: Type.Optional(Type.Number()),
  mode: Type.Optional(ModeSchema),
  tellAgent: Type.Optional(ToldSchema),
});

type Remembered = Static<typeof RememberedSchema>;

type Mode = Config["dock"]["mode"];

type ToldPanel = "tests" | "runs";

export class Preferences {
  private remembered: Remembered;

  constructor(
    private readonly path: string,
    private readonly config: Config,
  ) {
    this.remembered = this.read();
  }

  get width(): number {
    return this.remembered.width ?? percentOf(this.config.dock.width);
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
    try {
      writeFileSync(this.path, `${JSON.stringify(this.remembered)}\n`);
    } catch {
      return;
    }
  }

  private read(): Remembered {
    const written = asWritten(parseJson(readWhatItCan(this.path)));
    const told = keepWhatFits(ToldSchema, asWritten(written.tellAgent));
    const { tellAgent: _checkedPartByPart, ...rest } = keepWhatFits(RememberedSchema, written);
    return { ...rest, ...(Object.keys(told).length > 0 && { tellAgent: told }) };
  }
}

const asWritten = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

function readWhatItCan(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

function keepWhatFits<Schema extends TObject>(schema: Schema, written: Record<string, unknown>): Static<Schema> {
  const fitting = Object.entries(schema.properties).filter(
    ([name, expected]) => written[name] !== undefined && Value.Check(expected, written[name]),
  );
  return Object.fromEntries(fitting.map(([name]) => [name, written[name]])) as Static<Schema>;
}
