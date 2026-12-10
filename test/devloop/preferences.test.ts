import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveConfig } from "../../cmd/agent/extensions/devloop/config.ts";
import { Preferences } from "../../cmd/agent/extensions/devloop/preferences.ts";

const { config } = resolveConfig([]);

const defaults = { width: 35, mode: "float", tests: config.tests.autoTell, runs: config.runs.autoTell };

const otherThanDefault = !config.runs.autoTell;

const buildStatePath = () => join(mkdtempSync(join(tmpdir(), "devloop-")), "devloop-state.json");

const readPreferences = (preferences: Preferences) => ({
  width: preferences.width,
  mode: preferences.mode,
  tests: preferences.isAutoTelling("tests"),
  runs: preferences.isAutoTelling("runs"),
});

describe("Preferences", () => {
  it("starts from the settings, then from what you last did, at once and in the next session too", () => {
    const path = buildStatePath();
    const first = new Preferences(path, config);
    const atFirst = readPreferences(first);

    first.saveWidth(45);
    first.saveMode("horizontal");
    first.saveAutoTell("runs", otherThanDefault);

    const saved = { width: 45, mode: "horizontal", tests: defaults.tests, runs: otherThanDefault };
    expect([atFirst, readPreferences(first), readPreferences(new Preferences(path, config))]).toEqual([
      defaults,
      saved,
      saved,
    ]);
  });

  it("writes to its file only what you changed", () => {
    const path = buildStatePath();

    new Preferences(path, config).saveMode("horizontal");

    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ mode: "horizontal" });
  });

  it("remembers automatic telling for each panel apart", () => {
    const path = buildStatePath();
    const preferences = new Preferences(path, config);

    preferences.saveAutoTell("tests", otherThanDefault);
    preferences.saveAutoTell("runs", otherThanDefault);
    preferences.saveAutoTell("tests", defaults.tests);

    expect(readPreferences(new Preferences(path, config))).toEqual({ ...defaults, runs: otherThanDefault });
  });

  it("keeps each row's choice to tell the agent by itself for its own project only, into the next session", () => {
    const path = buildStatePath();
    const preferences = new Preferences(path, config);

    preferences.saveAutoTellChoice("/work/api", "tests", "jest", true);
    preferences.saveAutoTellChoice("/work/api", "tests", "lint", false);
    preferences.saveAutoTellChoice("/work/web", "tests", "jest", false);
    const next = new Preferences(path, config);

    expect({
      api: next.readAutoTellChoices("/work/api", "tests"),
      web: next.readAutoTellChoices("/work/web", "tests"),
      programs: next.readAutoTellChoices("/work/api", "programs"),
    }).toEqual({ api: { jest: true, lint: false }, web: { jest: false }, programs: {} });
  });

  it("keeps what you did for this session when its file cannot be written", () => {
    const blockingFile = buildStatePath();
    writeFileSync(blockingFile, "");
    const preferences = new Preferences(join(blockingFile, "devloop-state.json"), config);

    preferences.saveWidth(45);
    preferences.saveMode("horizontal");

    expect({ width: preferences.width, mode: preferences.mode }).toEqual({ width: 45, mode: "horizontal" });
  });

  it("keeps what it can read when one thing in its file is not something it wrote", () => {
    const path = buildStatePath();
    const saved = { width: 45, mode: "sideways", autoTell: { runs: otherThanDefault, tests: "often" } };
    writeFileSync(path, JSON.stringify(saved));

    expect(readPreferences(new Preferences(path, config))).toEqual({ ...defaults, width: 45, runs: otherThanDefault });
  });

  it("ignores telling the agent saved under its old name, which only ever added to your next message", () => {
    const path = buildStatePath();
    writeFileSync(path, JSON.stringify({ tellAgent: { runs: otherThanDefault } }));

    expect(readPreferences(new Preferences(path, config))).toEqual(defaults);
  });

  it("starts from the settings, and keeps what you do for the session, when a folder sits where its file belongs", () => {
    const path = buildStatePath();
    mkdirSync(path);
    const preferences = new Preferences(path, config);
    const atFirst = readPreferences(preferences);

    preferences.saveWidth(45);

    expect([atFirst, readPreferences(preferences)]).toEqual([defaults, { ...defaults, width: 45 }]);
  });

  it.each([
    ["is not JSON", "{ width"],
    ["holds something it did not write", '{"width":"wide"}'],
  ])("starts from the settings when its file %s", (_how, text) => {
    const path = buildStatePath();
    writeFileSync(path, text);

    expect(readPreferences(new Preferences(path, config))).toEqual(defaults);
  });
});
