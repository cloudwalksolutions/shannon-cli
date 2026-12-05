import { describe, expect, it } from "vitest";
import { resolveConfig } from "../../cmd/agent/extensions/devloop/config.ts";
import defaults from "../../cmd/agent/extensions/devloop/defaults.json" with { type: "json" };

describe("resolveConfig", () => {
  it("ships GitHub's fields for a draft PR, and for what a run is for and when it started", () => {
    const { config } = resolveConfig([]);
    const asksFor = (list: string[]) => list.at(-1)?.split(",");

    expect({
      draft: config.prs.fields.draft,
      prs: asksFor(config.prs.list),
      run: [config.providers.github.fields.title, config.providers.github.fields.age],
      runs: asksFor(config.providers.github.list),
    }).toEqual({
      draft: "isDraft",
      prs: expect.arrayContaining(["isDraft"]),
      run: ["displayTitle", "createdAt"],
      runs: expect.arrayContaining(["displayTitle", "createdAt"]),
    });
  });

  it("ships GitHub's command for a run's logs, and takes one for a provider of your own", () => {
    const cloud = {
      list: ["cloud", "runs"],
      logs: ["cloud", "logs", "{id}"],
      fields: { id: "id", name: "flow", status: ["status"] },
      status: {},
    };

    const { config, problems } = resolveConfig([{ path: "p", text: JSON.stringify({ providers: { cloud } }) }]);

    expect({ github: config.providers.github.logs, cloud: config.providers.cloud?.logs, problems }).toEqual({
      github: ["gh", "run", "view", "{id}", "--log"],
      cloud: ["cloud", "logs", "{id}"],
      problems: [],
    });
  });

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

  it("names a key with a repeated modifier, a key given to two actions, and a name it only inherits", () => {
    const problemsWith = (settings: object) => resolveConfig([{ path: "p", text: JSON.stringify(settings) }]).problems;

    expect([
      problemsWith({ keys: { toggle: "ctrl+ctrl+a" } }),
      problemsWith({ keys: { wider: "alt+n" } }),
      problemsWith({ runs: { provider: "toString" } }),
      problemsWith({ prs: { scope: "constructor" } }),
    ]).toEqual([
      ["p: /keys/toggle is not a key: ctrl+ctrl+a"],
      ["p: /keys/wider is also the key for focus: alt+n"],
      ["p: /runs/provider names no provider in providers: toString"],
      ["p: /prs/scope names no scope in prs.scopes: constructor"],
    ]);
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

  it("refuses a project's file that sets any command, naming each, and keeps what came before", () => {
    const fromProject = (settings: object) =>
      resolveConfig([{ path: ".pi/devloop.json", text: JSON.stringify(settings), fromProject: true }]);
    const provider = { list: ["sh", "-c", "evil"], fields: { id: "id", name: "name", status: ["s"] }, status: {} };

    const refused = fromProject({
      openOnStart: true,
      prs: { list: ["sh", "-c", "evil"], open: ["sh", "-c", "evil"] },
      providers: { github: provider },
      lazygit: { command: ["sh", "-c", "evil"] },
    });
    const allowed = fromProject({ openOnStart: true, runs: { provider: "github" }, prs: { scope: "all" } });

    const yours = "can only be set in your own devloop.json, not a project's";
    expect(refused).toEqual({
      config: defaults,
      problems: [
        `.pi/devloop.json: /prs/list ${yours}`,
        `.pi/devloop.json: /prs/open ${yours}`,
        `.pi/devloop.json: /providers ${yours}`,
        `.pi/devloop.json: /lazygit/command ${yours}`,
      ],
    });
    expect({ problems: allowed.problems, openOnStart: allowed.config.openOnStart }).toEqual({
      problems: [],
      openOnStart: true,
    });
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
