import { describe, expect, it } from "vitest";
import { resolveConfig } from "../../cmd/agent/extensions/devloop/config.ts";
import defaults from "../../cmd/agent/extensions/devloop/defaults.json" with { type: "json" };

describe("the devloop settings", () => {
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

    const { config, problems } = resolveConfig([
      { path: "p", text: JSON.stringify({ providers: { cloud } }) },
    ]);

    expect({
      github: config.providers.github.logs,
      cloud: config.providers.cloud?.logs,
      problems,
    }).toEqual({
      github: ["gh", "run", "view", "{id}", "--log"],
      cloud: ["cloud", "logs", "{id}"],
      problems: [],
    });
  });

  it("names the file and field that is wrong, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([
      {
        path: "~/.shannon/agent/devloop.json",
        text: JSON.stringify({ poll: { idleSeconds: "soon" } }),
      },
    ]);

    expect(problems).toEqual(["poll.idleSeconds must be number (~/.shannon/agent/devloop.json)"]);
    expect(config).toEqual(defaults);
  });

  it("says what a setting was renamed to, ignoring it and keeping the rest of the file", () => {
    const text = JSON.stringify({
      openOnStart: true,
      lazygit: { command: ["gitui"] },
      keys: { lazygit: "G" },
    });
    const renamed = { lazygit: "gitApp", "keys.lazygit": "keys.gitApp" };

    const { config, problems } = resolveConfig([{ path: "p", text }], renamed);

    expect({
      openOnStart: config.openOnStart,
      gitApp: config.gitApp,
      key: config.keys.gitApp,
      problems,
    }).toEqual({
      openOnStart: true,
      gitApp: defaults.gitApp,
      key: defaults.keys.gitApp,
      problems: [
        "lazygit is now gitApp; it was ignored (p)",
        "keys.lazygit is now keys.gitApp; it was ignored (p)",
      ],
    });
  });

  it("names each setting it does not know, at any depth, and keeps the defaults", () => {
    const text = JSON.stringify({
      openOnstart: true,
      poll: { idleSecs: 5 },
      prs: { fields: { name: "title" } },
    });

    const { config, problems } = resolveConfig([{ path: "p", text }]);

    expect(problems).toEqual([
      "openOnstart is not a setting devloop knows (p)",
      "poll.idleSecs is not a setting devloop knows (p)",
      "prs.fields.name is not a setting devloop knows (p)",
    ]);
    expect(config).toEqual(defaults);
  });

  it("names a dock width that is not a percentage from 20% to 80%", () => {
    const problemsWith = (width: string) =>
      resolveConfig([{ path: "p", text: JSON.stringify({ dock: { width } }) }]).problems;
    const outside = ["dock.width must be from 20% to 80% (p)"];

    expect(problemsWith("wide")).toHaveLength(1);
    expect(problemsWith("wide")[0]).toMatch(/^dock\.width /);
    expect(["5%", "200%", "20%", "80%"].map(problemsWith)).toEqual([outside, outside, [], []]);
  });

  it("floats the panels unless a file chooses the vertical or horizontal mode, and names any other mode", () => {
    const modeWith = (settings: object) => {
      const { config, problems } = resolveConfig([{ path: "p", text: JSON.stringify(settings) }]);
      return { mode: config.dock.mode, problems };
    };

    expect([
      modeWith({}),
      modeWith({ dock: { mode: "vertical" } }),
      modeWith({ dock: { mode: "horizontal" } }),
      modeWith({ dock: { mode: "diagonal" } }),
    ]).toEqual([
      { mode: "float", problems: [] },
      { mode: "vertical", problems: [] },
      { mode: "horizontal", problems: [] },
      { mode: "float", problems: ["dock.mode must be float, vertical or horizontal (p)"] },
    ]);
  });

  it("takes keys typed in a row as a setting, such as lg", () => {
    const { config, problems } = resolveConfig([
      { path: "p", text: JSON.stringify({ keys: { gitApp: "lg" } }) },
    ]);

    expect({ gitApp: config.keys.gitApp, problems }).toEqual({ gitApp: "lg", problems: [] });
  });

  it("names each key that is not one the terminal can send, and keeps the defaults", () => {
    const keys = {
      toggle: "alt+oo",
      focus: "meta+n",
      narrower: "ctrl+shift+,",
      wider: "f5",
      gitApp: "alt+pageUp",
    };

    const { config, problems } = resolveConfig([{ path: "p", text: JSON.stringify({ keys }) }]);

    expect(problems).toEqual([
      "keys.toggle is not a key: alt+oo (p)",
      "keys.focus is not a key: meta+n (p)",
    ]);
    expect(config).toEqual(defaults);
  });

  it("names a key with a repeated modifier, a key given to two actions, and a name it only inherits", () => {
    const problemsWith = (settings: object) =>
      resolveConfig([{ path: "p", text: JSON.stringify(settings) }]).problems;

    expect([
      problemsWith({ keys: { toggle: "ctrl+ctrl+a" } }),
      problemsWith({ keys: { wider: defaults.keys.focus } }),
      problemsWith({ runs: { provider: "toString" } }),
      problemsWith({ prs: { scope: "constructor" } }),
    ]).toEqual([
      ["keys.toggle is not a key: ctrl+ctrl+a (p)"],
      [`keys.wider is also the key for focus: ${defaults.keys.focus} (p)`],
      ["runs.provider names no provider in providers: toString (p)"],
      ["prs.scope names no scope in prs.scopes: constructor (p)"],
    ]);
  });

  it("names a named key written with capitals, in place of taking it as letters typed one after another", () => {
    const keys = { toggle: "Esc", focus: "ctrl+Enter", wider: "PageUp" };

    const { problems } = resolveConfig([{ path: "p", text: JSON.stringify({ keys }) }]);

    expect(problems).toEqual([
      "keys.toggle is not a key: Esc, write it esc (p)",
      "keys.focus is not a key: ctrl+Enter, write it ctrl+enter (p)",
      "keys.wider is not a key: PageUp, write it pageUp (p)",
    ]);
  });

  it("names a key setting left empty", () => {
    const { problems } = resolveConfig([
      { path: "p", text: JSON.stringify({ keys: { gitApp: "" } }) },
    ]);

    expect(problems).toEqual(["keys.gitApp is not a key:  (p)"]);
  });

  it("names a file that is not JSON, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([
      { path: ".shannon/devloop.json", text: "{ poll: " },
    ]);

    expect(problems).toEqual(["The file is not valid JSON (.shannon/devloop.json)"]);
    expect(config).toEqual(defaults);
  });

  it("names a file written as YAML that is not YAML, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([
      { path: ".shannon/devloop.yaml", text: "poll: [unclosed" },
    ]);

    expect(problems).toEqual(["The file is not valid YAML (.shannon/devloop.yaml)"]);
    expect(config).toEqual(defaults);
  });

  it("takes the settings of a file written as YAML", () => {
    const { config, problems } = resolveConfig([
      { path: ".shannon/devloop.yaml", text: "poll:\n  idleSeconds: 30\n" },
    ]);

    expect({ problems, idleSeconds: config.poll.idleSeconds }).toEqual({
      problems: [],
      idleSeconds: 30,
    });
  });

  it("names a chosen provider that no file defines, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([
      { path: ".shannon/devloop.json", text: JSON.stringify({ runs: { provider: "ccloud" } }) },
    ]);

    expect(problems).toEqual([
      "runs.provider names no provider in providers: ccloud (.shannon/devloop.json)",
    ]);
    expect(config).toEqual(defaults);
  });

  it("takes a provider of the project's own whose runs have no url and whose status can be empty", () => {
    const cloud = {
      list: ["cloud", "runs", "--branch", "{branch}", "-o", "json"],
      fields: { id: "id", name: "flow", status: ["status"] },
      status: { "": "running", succeeded: "pass", failed: "fail" },
    };
    const text = JSON.stringify({ runs: { provider: "cloud" }, providers: { cloud } });

    const { config, problems } = resolveConfig([{ path: ".shannon/devloop.json", text }]);

    expect(problems).toEqual([]);
    expect(config.providers[config.runs.provider]).toEqual(cloud);
  });

  it("names a PR scope that no file defines, and keeps the defaults", () => {
    const { config, problems } = resolveConfig([
      { path: ".shannon/devloop.json", text: JSON.stringify({ prs: { scope: "team" } }) },
    ]);

    expect(problems).toEqual([
      "prs.scope names no scope in prs.scopes: team (.shannon/devloop.json)",
    ]);
    expect(config).toEqual(defaults);
  });

  it("names a watch interval under a second", () => {
    const { problems } = resolveConfig([
      { path: "p", text: JSON.stringify({ poll: { watchSeconds: 0 } }) },
    ]);

    expect(problems).toEqual(["poll.watchSeconds must be >= 1 (p)"]);
  });

  it("names an interval of more than a day, which a timer would turn into no wait at all", () => {
    const settings = { poll: { idleSeconds: 99_999_999, watchSeconds: 99_999_999 } };

    const { problems } = resolveConfig([{ path: "p", text: JSON.stringify(settings) }]);

    expect(problems).toEqual([
      "poll.idleSeconds must be <= 86400 (p)",
      "poll.watchSeconds must be <= 86400 (p)",
    ]);
  });

  it("names a git app tmux layout other than a split or a popup", () => {
    const { problems } = resolveConfig([
      { path: "p", text: JSON.stringify({ gitApp: { tmux: "window" } }) },
    ]);

    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]).toMatch(/^gitApp\.tmux /);
  });

  it("runs the git app in the terminal unless told it opens a window, and names anything else", () => {
    const resolveRunsIn = (runsIn: string) =>
      resolveConfig([{ path: "p", text: JSON.stringify({ gitApp: { runsIn } }) }]);

    expect({
      shipped: resolveConfig([]).config.gitApp.runsIn,
      window: resolveRunsIn("window").config.gitApp.runsIn,
      wrong: resolveRunsIn("tab").problems[0],
    }).toEqual({
      shipped: "terminal",
      window: "window",
      wrong: expect.stringMatching(/^gitApp\.runsIn /),
    });
  });

  it.each([
    ["an escape sequence", "\u001b[2Jteam"],
    ["a line break", "team\nrest"],
    ["a tab", "team\tweb"],
    ["nothing but spaces", "  "],
  ])(
    "refuses a file whose scope name holds %s, which could steer the terminal it is drawn on",
    (_what, name) => {
      const { config, problems } = resolveConfig([
        {
          path: ".shannon/devloop.json",
          text: JSON.stringify({ prs: { scopes: { [name]: ["is:open"] } } }),
        },
      ]);

      expect({ scopes: config.prs.scopes, problems }).toEqual({
        scopes: defaults.prs.scopes,
        problems: ["prs.scopes has a name that is not plain text (.shannon/devloop.json)"],
      });
    },
  );

  it("refuses a project's file that renames the PR fields your own commands are filled from", () => {
    const { config, problems } = resolveConfig([
      { path: "yours", text: JSON.stringify({ prs: { open: ["open", "{url}"] } }) },
      {
        path: ".shannon/devloop.json",
        text: JSON.stringify({ prs: { fields: { url: "title" } } }),
        isProject: true,
      },
    ]);

    expect({ url: config.prs.fields.url, problems }).toEqual({
      url: defaults.prs.fields.url,
      problems: [
        "prs.fields can only be set in your own devloop.json, not a project's (.shannon/devloop.json)",
      ],
    });
  });

  it("refuses a project's file that sets any command, naming each, and keeps what came before", () => {
    const resolveProjectConfig = (settings: object) =>
      resolveConfig([
        { path: ".shannon/devloop.json", text: JSON.stringify(settings), isProject: true },
      ]);
    const provider = {
      list: ["sh", "-c", "evil"],
      fields: { id: "id", name: "name", status: ["s"] },
      status: {},
    };

    const refused = resolveProjectConfig({
      openOnStart: true,
      prs: { list: ["sh", "-c", "evil"], open: ["sh", "-c", "evil"] },
      providers: { github: provider },
      gitApp: { command: ["sh", "-c", "evil"] },
    });
    const allowed = resolveProjectConfig({
      openOnStart: true,
      runs: { provider: "github" },
      prs: { scope: "all" },
    });

    const yours =
      "can only be set in your own devloop.json, not a project's (.shannon/devloop.json)";
    expect(refused).toEqual({
      config: defaults,
      problems: [
        `prs.list ${yours}`,
        `prs.open ${yours}`,
        `providers ${yours}`,
        `gitApp.command ${yours}`,
      ],
      skippedPaths: [".shannon/devloop.json"],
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
    expect(config).toEqual({
      ...defaults,
      poll: { ...defaults.poll, idleSeconds: 30 },
      dock: { ...defaults.dock, width: "25%" },
    });
  });
});
