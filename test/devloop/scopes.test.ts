import { describe, expect, it } from "vitest";
import { Scopes, type ScopesByName } from "../../cmd/agent/extensions/devloop/scopes.ts";
import { fakeScopesFile } from "./doubles.ts";

const defaults = { mine: ["author:@me"], all: ["is:open"] };

function buildScopes(
  userScopes: ScopesByName = {},
  defaultName = "mine",
  project: ScopesByName = {},
) {
  const user = fakeScopesFile(userScopes);
  return { scopes: new Scopes(defaultName, { defaults, user, project }), user };
}

describe("the PR scopes", () => {
  it("names the one shown first, then the rest, yours after the ones that came with it", () => {
    const { scopes } = buildScopes({ team: ["team:web"] }, "all");

    expect({
      names: scopes.listNames(),
      team: scopes.listSearches("team"),
      all: scopes.listSearches("all"),
    }).toEqual({
      names: ["all", "mine", "team"],
      team: ["team:web"],
      all: ["is:open"],
    });
  });

  it("names the scope after another, going round to the first after the last", () => {
    const { scopes } = buildScopes({ team: ["team:web"] });

    expect(["mine", "all", "team"].map((name) => scopes.findNext(name))).toEqual([
      "all",
      "team",
      "mine",
    ]);
  });

  it("stands in the first scope for one that is not there", () => {
    const { scopes } = buildScopes();

    expect([
      scopes.resolveName("all"),
      scopes.resolveName("gone"),
      scopes.resolveName(undefined),
    ]).toEqual(["all", "mine", "mine"]);
  });

  it("takes a name every object has for an ordinary free name, and stands in the first scope for it until it is added", () => {
    const { scopes } = buildScopes();

    expect({
      before: scopes.resolveName("constructor"),
      added: scopes.add("toString", ["is:open"]),
      changed: scopes.change("valueOf", ["is:open"]),
      names: scopes.listNames(),
    }).toEqual({
      before: "mine",
      added: undefined,
      changed: undefined,
      names: ["mine", "all", "toString", "valueOf"],
    });
  });

  it("refuses a name that is not plain text on one line, saying so", () => {
    const { scopes, user } = buildScopes();

    expect({
      refused: ["\u001b[2Jteam", "team\nweb", "team\tweb"].map((name) =>
        scopes.add(name, ["is:open"]),
      ),
      kept: user.readScopes(),
    }).toEqual({
      refused: Array(3).fill("A scope's name must be plain text on one line"),
      kept: {},
    });
  });

  it("adds a scope as one of yours and keeps it, refusing one with no name, no searches or a name in use", () => {
    const { scopes, user } = buildScopes();

    const refusals = [
      scopes.add("team", ["team:web"]),
      scopes.add("", ["is:draft"]),
      scopes.add("drafts", []),
      scopes.add("mine", ["is:draft"]),
    ];

    expect({
      refused: refusals.map((why) => typeof why),
      names: scopes.listNames(),
      kept: user.readScopes(),
    }).toEqual({
      refused: ["undefined", "string", "string", "string"],
      names: ["mine", "all", "team"],
      kept: { team: ["team:web"] },
    });
  });

  it("changes a scope's searches, keeping the change as yours even for one that came with it, but not to none", () => {
    const { scopes, user } = buildScopes();

    const refusals = [
      scopes.change("mine", ["author:@me", "assignee:@me"]),
      scopes.change("all", []),
    ];

    expect({
      refused: refusals.map((why) => typeof why),
      mine: scopes.listSearches("mine"),
      kept: user.readScopes(),
    }).toEqual({
      refused: ["undefined", "string"],
      mine: ["author:@me", "assignee:@me"],
      kept: { mine: ["author:@me", "assignee:@me"] },
    });
  });

  it("lets the project's scopes win over yours, and refuses to change one the project sets", () => {
    const { scopes, user } = buildScopes({ team: ["team:web"] }, "mine", {
      team: ["team:platform"],
    });

    const refused = scopes.change("team", ["team:mobile"]);

    expect({
      refused: typeof refused,
      team: scopes.listSearches("team"),
      kept: user.readScopes(),
    }).toEqual({
      refused: "string",
      team: ["team:platform"],
      kept: { team: ["team:web"] },
    });
  });

  it("removes a scope of yours, putting back the one it replaced, and refuses the rest", () => {
    const { scopes, user } = buildScopes(
      { team: ["team:web"], all: ["is:open", "draft:false"], first: ["x"] },
      "first",
    );

    const refusals = [
      scopes.remove("team"),
      scopes.remove("all"),
      scopes.remove("mine"),
      scopes.remove("first"),
    ];

    expect({
      refused: refusals.map((why) => typeof why),
      names: scopes.listNames(),
      all: scopes.listSearches("all"),
      kept: user.readScopes(),
    }).toEqual({
      refused: ["undefined", "undefined", "string", "string"],
      names: ["first", "mine", "all"],
      all: ["is:open"],
      kept: { first: ["x"] },
    });
  });

  it("lists a scope another session has saved since it started, and keeps that one when it adds its own", () => {
    const { scopes, user } = buildScopes();
    user.set("urgent", ["label:urgent"]);

    scopes.add("team", ["team:web"]);

    expect({ names: scopes.listNames(), kept: user.readScopes() }).toEqual({
      names: ["mine", "all", "urgent", "team"],
      kept: { urgent: ["label:urgent"], team: ["team:web"] },
    });
  });

  it("changes nothing, and says why, when the change cannot be saved", () => {
    const user = { ...fakeScopesFile(), set: () => "Couldn't save devloop.json" };
    const scopes = new Scopes("mine", { defaults, user, project: {} });

    const refused = scopes.add("team", ["team:web"]);

    expect({ refused, names: scopes.listNames() }).toEqual({
      refused: "Couldn't save devloop.json",
      names: ["mine", "all"],
    });
  });
});
