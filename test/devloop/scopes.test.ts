import { describe, expect, it } from "vitest";
import { Scopes, type ScopesByName } from "../../cmd/agent/extensions/devloop/scopes.ts";
import { fakeScopesFile } from "./doubles.ts";

const shipped = { mine: ["author:@me"], all: ["is:open"] };

function scopes(held: ScopesByName = {}, first = "mine", projects: ScopesByName = {}) {
  const yours = fakeScopesFile(held);
  return { scopes: new Scopes(first, { shipped, yours, projects }), yours };
}

describe("Scopes", () => {
  it("names the one shown first, then the rest, yours after the ones that came with it", () => {
    const { scopes: listed } = scopes({ team: ["team:web"] }, "all");

    expect({ names: listed.names(), team: listed.searchesOf("team"), all: listed.searchesOf("all") }).toEqual({
      names: ["all", "mine", "team"],
      team: ["team:web"],
      all: ["is:open"],
    });
  });

  it("names the scope after another, going round to the first after the last", () => {
    const { scopes: listed } = scopes({ team: ["team:web"] });

    expect(["mine", "all", "team"].map((name) => listed.after(name))).toEqual(["all", "team", "mine"]);
  });

  it("stands in the first scope for one that is not there", () => {
    const { scopes: listed } = scopes();

    expect([listed.orFirst("all"), listed.orFirst("gone"), listed.orFirst(undefined)]).toEqual(["all", "mine", "mine"]);
  });

  it("takes a name every object has for an ordinary free name, and stands in the first scope for it until it is added", () => {
    const { scopes: listed } = scopes();

    expect({
      before: listed.orFirst("constructor"),
      added: listed.add("toString", ["is:open"]),
      changed: listed.change("valueOf", ["is:open"]),
      names: listed.names(),
    }).toEqual({ before: "mine", added: undefined, changed: undefined, names: ["mine", "all", "toString", "valueOf"] });
  });

  it("refuses a name that is not plain text on one line, saying so", () => {
    const { scopes: listed, yours } = scopes();

    expect({
      refused: ["\u001b[2Jteam", "team\nweb", "team\tweb"].map((name) => listed.add(name, ["is:open"])),
      kept: yours.scopes(),
    }).toEqual({ refused: Array(3).fill("A scope's name must be plain text on one line"), kept: {} });
  });

  it("adds a scope as one of yours and keeps it, refusing one with no name, no searches or a name in use", () => {
    const { scopes: listed, yours } = scopes();

    const refusals = [
      listed.add("team", ["team:web"]),
      listed.add("", ["is:draft"]),
      listed.add("drafts", []),
      listed.add("mine", ["is:draft"]),
    ];

    expect({ refused: refusals.map((why) => typeof why), names: listed.names(), kept: yours.scopes() }).toEqual({
      refused: ["undefined", "string", "string", "string"],
      names: ["mine", "all", "team"],
      kept: { team: ["team:web"] },
    });
  });

  it("changes a scope's searches, keeping the change as yours even for one that came with it, but not to none", () => {
    const { scopes: listed, yours } = scopes();

    const refusals = [listed.change("mine", ["author:@me", "assignee:@me"]), listed.change("all", [])];

    expect({
      refused: refusals.map((why) => typeof why),
      mine: listed.searchesOf("mine"),
      kept: yours.scopes(),
    }).toEqual({
      refused: ["undefined", "string"],
      mine: ["author:@me", "assignee:@me"],
      kept: { mine: ["author:@me", "assignee:@me"] },
    });
  });

  it("lets the project's scopes win over yours, and refuses to change one the project sets", () => {
    const { scopes: listed, yours } = scopes({ team: ["team:web"] }, "mine", { team: ["team:platform"] });

    const refused = listed.change("team", ["team:mobile"]);

    expect({ refused: typeof refused, team: listed.searchesOf("team"), kept: yours.scopes() }).toEqual({
      refused: "string",
      team: ["team:platform"],
      kept: { team: ["team:web"] },
    });
  });

  it("removes a scope of yours, putting back the one it replaced, and refuses the rest", () => {
    const { scopes: listed, yours } = scopes(
      { team: ["team:web"], all: ["is:open", "draft:false"], first: ["x"] },
      "first",
    );

    const refusals = [listed.remove("team"), listed.remove("all"), listed.remove("mine"), listed.remove("first")];

    expect({
      refused: refusals.map((why) => typeof why),
      names: listed.names(),
      all: listed.searchesOf("all"),
      kept: yours.scopes(),
    }).toEqual({
      refused: ["undefined", "undefined", "string", "string"],
      names: ["first", "mine", "all"],
      all: ["is:open"],
      kept: { first: ["x"] },
    });
  });

  it("lists a scope another session has saved since it started, and keeps that one when it adds its own", () => {
    const { scopes: listed, yours } = scopes();
    yours.set("urgent", ["label:urgent"]);

    listed.add("team", ["team:web"]);

    expect({ names: listed.names(), kept: yours.scopes() }).toEqual({
      names: ["mine", "all", "urgent", "team"],
      kept: { urgent: ["label:urgent"], team: ["team:web"] },
    });
  });

  it("changes nothing, and says why, when the change cannot be saved", () => {
    const yours = { ...fakeScopesFile(), set: () => "Couldn't save devloop.json" };
    const listed = new Scopes("mine", { shipped, yours, projects: {} });

    const refused = listed.add("team", ["team:web"]);

    expect({ refused, names: listed.names() }).toEqual({
      refused: "Couldn't save devloop.json",
      names: ["mine", "all"],
    });
  });
});
