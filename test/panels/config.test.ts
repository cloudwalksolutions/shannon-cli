import { describe, expect, it } from "vitest";
import { resolveConfig } from "../../cmd/agent/extensions/panels/config.ts";
import defaults from "../../cmd/agent/extensions/panels/defaults.json" with { type: "json" };

describe("resolveConfig", () => {
  it("names the file and field that is wrong, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([
      { path: "~/.shannon/agent/panels.json", text: JSON.stringify({ poll: { idleSeconds: "soon" } }) },
    ]);

    expect(problems).toEqual(["~/.shannon/agent/panels.json: /poll/idleSeconds must be number"]);
    expect(config).toEqual(defaults);
  });

  it("names a dock width that is not a percentage", () => {
    const { problems } = resolveConfig([{ path: "p", text: JSON.stringify({ dock: { width: "wide" } }) }]);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^p: \/dock\/width /);
  });

  it("names a file that is not JSON, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([{ path: ".pi/panels.json", text: "{ poll: " }]);

    expect(problems).toEqual([".pi/panels.json: is not valid JSON"]);
    expect(config).toEqual(defaults);
  });

  it("names a chosen provider that no file defines, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([
      { path: ".pi/panels.json", text: JSON.stringify({ runs: { provider: "ccloud" } }) },
    ]);

    expect(problems).toEqual([".pi/panels.json: /runs/provider names no provider in providers: ccloud"]);
    expect(config).toEqual(defaults);
  });

  it("lets the project's file win over the user's, key by key, skipping files that don't exist", () => {
    const { config, problems } = resolveConfig([
      { path: "user", text: JSON.stringify({ poll: { idleSeconds: 30 }, dock: { width: "40%" } }) },
      { path: "missing" },
      { path: "project", text: JSON.stringify({ dock: { width: "25%" } }) },
    ]);

    expect(problems).toEqual([]);
    expect(config).toEqual({ ...defaults, poll: { idleSeconds: 30 }, dock: { width: "25%" } });
  });
});
