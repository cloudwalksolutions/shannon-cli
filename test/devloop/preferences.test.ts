import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveConfig } from "../../cmd/agent/extensions/devloop/config.ts";
import { Preferences } from "../../cmd/agent/extensions/devloop/preferences.ts";

const { config } = resolveConfig([]);

const fromSettings = { width: 35, mode: "float", tests: true, runs: true };

const aFile = () => join(mkdtempSync(join(tmpdir(), "devloop-")), "devloop-state.json");

const seen = (preferences: Preferences) => ({
  width: preferences.width,
  mode: preferences.mode,
  tests: preferences.tellsAgentAbout("tests"),
  runs: preferences.tellsAgentAbout("runs"),
});

describe("Preferences", () => {
  it("starts from the settings, then from what you last did, at once and in the next session too", () => {
    const path = aFile();
    const first = new Preferences(path, config);
    const atFirst = seen(first);

    first.rememberWidth(45);
    first.rememberMode("horizontal");
    first.rememberTelling("runs", false);

    const whatYouLastDid = { width: 45, mode: "horizontal", tests: true, runs: false };
    expect([atFirst, seen(first), seen(new Preferences(path, config))]).toEqual([
      fromSettings,
      whatYouLastDid,
      whatYouLastDid,
    ]);
  });

  it("writes to its file only what you changed", () => {
    const path = aFile();

    new Preferences(path, config).rememberMode("horizontal");

    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ mode: "horizontal" });
  });

  it("remembers telling the agent for each panel apart", () => {
    const path = aFile();
    const preferences = new Preferences(path, config);

    preferences.rememberTelling("tests", false);
    preferences.rememberTelling("runs", false);
    preferences.rememberTelling("tests", true);

    expect(seen(new Preferences(path, config))).toEqual({ ...fromSettings, runs: false });
  });

  it("keeps what you did for this session when its file cannot be written", () => {
    const aFileWhereAFolderShouldBe = aFile();
    writeFileSync(aFileWhereAFolderShouldBe, "");
    const preferences = new Preferences(join(aFileWhereAFolderShouldBe, "devloop-state.json"), config);

    preferences.rememberWidth(45);
    preferences.rememberMode("horizontal");

    expect({ width: preferences.width, mode: preferences.mode }).toEqual({ width: 45, mode: "horizontal" });
  });

  it("keeps what it can read when one thing in its file is not something it wrote", () => {
    const path = aFile();
    writeFileSync(path, '{"width": 45, "mode": "sideways", "tellAgent": {"runs": false, "tests": "often"}}');

    expect(seen(new Preferences(path, config))).toEqual({ ...fromSettings, width: 45, runs: false });
  });

  it("starts from the settings, and keeps what you do for the session, when a folder sits where its file belongs", () => {
    const path = aFile();
    mkdirSync(path);
    const preferences = new Preferences(path, config);
    const atFirst = seen(preferences);

    preferences.rememberWidth(45);

    expect([atFirst, seen(preferences)]).toEqual([fromSettings, { ...fromSettings, width: 45 }]);
  });

  it.each([
    ["is not JSON", "{ width"],
    ["holds something it did not write", '{"width":"wide"}'],
  ])("starts from the settings when its file %s", (_how, text) => {
    const path = aFile();
    writeFileSync(path, text);

    expect(seen(new Preferences(path, config))).toEqual(fromSettings);
  });
});
