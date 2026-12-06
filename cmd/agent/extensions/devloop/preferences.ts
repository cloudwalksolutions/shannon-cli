import type { Config } from "./config.ts";
import { loadState, type State, saveState } from "./state.ts";
import { percentOf } from "./width.ts";

export class Preferences {
  private saved: State;

  constructor(
    private readonly path: string,
    private readonly config: Config,
  ) {
    this.saved = loadState(path);
  }

  get width(): number {
    return this.saved.width ?? percentOf(this.config.dock.width);
  }

  get mode(): Config["dock"]["mode"] {
    return this.saved.mode ?? this.config.dock.mode;
  }

  tellsAgentAbout(panel: "tests" | "runs"): boolean {
    return this.saved.tellAgent?.[panel] ?? this.config[panel].tellAgent;
  }

  remember(change: State): void {
    saveState(this.path, change);
    this.saved = loadState(this.path);
  }
}
