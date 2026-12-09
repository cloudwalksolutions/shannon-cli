import type { Validate } from "./schema.ts";
import { SettingsFile } from "./settings-file.ts";

export class WrittenFile<Held> {
  private readonly file: SettingsFile;

  constructor(
    at: string | SettingsFile,
    private readonly rules: Validate<Held>,
    private readonly whenItIsBroken: Held,
    private readonly write: (held: Held) => unknown,
  ) {
    this.file = typeof at === "string" ? new SettingsFile(at) : at;
  }

  load(): { held?: Held; problems: string[] } {
    const { held, problems } = this.file.validate(this.rules);
    return problems.length ? { held: this.whenItIsBroken, problems } : { held, problems };
  }

  save(held: Held): string | undefined {
    return this.file.replace(this.rules, this.write(held));
  }
}
