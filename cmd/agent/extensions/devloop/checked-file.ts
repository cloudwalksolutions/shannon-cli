import { basename } from "node:path";
import { inFile } from "./schema.ts";
import { SettingsFile } from "./settings-file.ts";

export type Checked<Held> = { held: Held } | { problems: string[] };

export class CheckedFile<Held> {
  private readonly file: SettingsFile;

  constructor(
    path: string,
    private readonly check: (written: unknown) => Checked<Held>,
  ) {
    this.file = new SettingsFile(path);
  }

  load(): { held?: Held; problems: string[] } {
    const { value, problem } = this.file.load();
    if (value === undefined && problem === undefined) return { problems: [] };
    const checked = problem ? { problems: [problem] } : this.check(value);
    if ("held" in checked) return { held: checked.held, problems: [] };
    return { problems: checked.problems.map(inFile(this.file.path)) };
  }

  save(value: unknown): string | undefined {
    if (this.load().problems.length > 0) return `${basename(this.file.path)} could not be read; fix it first`;
    return this.file.write(value);
  }
}
