import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveConfig } from "../../cmd/agent/extensions/devloop/config.ts";
import { Preferences } from "../../cmd/agent/extensions/devloop/preferences.ts";

describe("Preferences", () => {
  it("starts from the settings, then from what you last did, which the next session finds too", () => {
    const path = join(mkdtempSync(join(tmpdir(), "devloop-")), "devloop-state.json");
    const { config } = resolveConfig([]);
    const seen = (preferences: Preferences) => ({
      width: preferences.width,
      mode: preferences.mode,
      tests: preferences.tellsAgentAbout("tests"),
      runs: preferences.tellsAgentAbout("runs"),
    });
    const first = new Preferences(path, config);
    const fromSettings = seen(first);

    first.remember({ width: 45 });
    first.remember({ mode: "horizontal" });
    first.remember({ tellAgent: { runs: false } });

    expect([fromSettings, seen(new Preferences(path, config))]).toEqual([
      { width: 35, mode: "float", tests: true, runs: true },
      { width: 45, mode: "horizontal", tests: true, runs: false },
    ]);
  });
});
