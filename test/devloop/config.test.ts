import { describe, expect, it } from "vitest";
import { resolveConfig } from "../../cmd/agent/extensions/devloop/config.ts";
import defaults from "../../cmd/agent/extensions/devloop/defaults.json" with { type: "json" };

describe("resolveConfig", () => {
  it("names the file and field that is wrong, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([
      { path: "~/.shannon/agent/devloop.json", text: JSON.stringify({ poll: { idleSeconds: "soon" } }) },
    ]);

    expect(problems).toEqual(["~/.shannon/agent/devloop.json: /poll/idleSeconds must be number"]);
    expect(config).toEqual(defaults);
  });

  it("names each setting it does not know, at any depth, and keeps the defaults", () => {
    const text = JSON.stringify({ openOnstart: true, poll: { idleSecs: 5 }, prs: { fields: { name: "title" } } });

    const { config, problems } = resolveConfig([{ path: "p", text }]);

    expect(problems).toEqual([
      "p: /openOnstart is not a setting devloop knows",
      "p: /poll/idleSecs is not a setting devloop knows",
      "p: /prs/fields/name is not a setting devloop knows",
    ]);
    expect(config).toEqual(defaults);
  });

  it("names a dock width that is not a percentage from 20% to 80%", () => {
    const problemsWith = (width: string) =>
      resolveConfig([{ path: "p", text: JSON.stringify({ dock: { width } }) }]).problems;
    const outside = ["p: /dock/width must be from 20% to 80%"];

    expect(problemsWith("wide")).toHaveLength(1);
    expect(problemsWith("wide")[0]).toMatch(/^p: \/dock\/width /);
    expect(["5%", "200%", "20%", "80%"].map(problemsWith)).toEqual([outside, outside, [], []]);
  });

  it("names each key that is not one the terminal can send, and keeps the defaults", () => {
    const keys = { toggle: "alt+oo", focus: "meta+n", narrower: "ctrl+shift+,", wider: "f5", lazygit: "alt+pageUp" };

    const { config, problems } = resolveConfig([{ path: "p", text: JSON.stringify({ keys }) }]);

    expect(problems).toEqual(["p: /keys/toggle is not a key: alt+oo", "p: /keys/focus is not a key: meta+n"]);
    expect(config).toEqual(defaults);
  });

  it("names a file that is not JSON, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([{ path: ".pi/devloop.json", text: "{ poll: " }]);

    expect(problems).toEqual([".pi/devloop.json: is not valid JSON"]);
    expect(config).toEqual(defaults);
  });

  it("names a chosen provider that no file defines, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([
      { path: ".pi/devloop.json", text: JSON.stringify({ runs: { provider: "ccloud" } }) },
    ]);

    expect(problems).toEqual([".pi/devloop.json: /runs/provider names no provider in providers: ccloud"]);
    expect(config).toEqual(defaults);
  });

  it("takes a provider of the project's own whose runs have no url and whose status can be empty", () => {
    const cloud = {
      list: ["cloud", "runs", "--branch", "{branch}", "-o", "json"],
      fields: { id: "id", name: "flow", status: ["status"] },
      status: { "": "running", succeeded: "pass", failed: "fail" },
    };
    const text = JSON.stringify({ runs: { provider: "cloud" }, providers: { cloud } });

    const { config, problems } = resolveConfig([{ path: ".pi/devloop.json", text }]);

    expect(problems).toEqual([]);
    expect(config.providers[config.runs.provider]).toEqual(cloud);
  });

  it("names a PR scope that no file defines, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([
      { path: ".pi/devloop.json", text: JSON.stringify({ prs: { scope: "team" } }) },
    ]);

    expect(problems).toEqual([".pi/devloop.json: /prs/scope names no scope in prs.scopes: team"]);
    expect(config).toEqual(defaults);
  });

  it("names a watch interval under a second", () => {
    const { problems } = resolveConfig([{ path: "p", text: JSON.stringify({ poll: { watchSeconds: 0 } }) }]);

    expect(problems).toEqual(["p: /poll/watchSeconds must be >= 1"]);
  });

  it("names a lazygit tmux layout other than a split or a popup", () => {
    const { problems } = resolveConfig([{ path: "p", text: JSON.stringify({ lazygit: { tmux: "window" } }) }]);

    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]).toMatch(/^p: \/lazygit\/tmux /);
  });

  it("lets the project's file win over the user's, key by key, skipping files that don't exist", () => {
    const { config, problems } = resolveConfig([
      { path: "user", text: JSON.stringify({ poll: { idleSeconds: 30 }, dock: { width: "40%" } }) },
      { path: "missing" },
      { path: "project", text: JSON.stringify({ dock: { width: "25%" } }) },
    ]);

    expect(problems).toEqual([]);
    expect(config).toEqual({ ...defaults, poll: { ...defaults.poll, idleSeconds: 30 }, dock: { width: "25%" } });
  });
});
