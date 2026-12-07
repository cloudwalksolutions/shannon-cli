import { describe, expect, it } from "vitest";
import { Scopes } from "../../cmd/agent/extensions/devloop/scopes.ts";

const shipped = { mine: ["author:@me"], all: ["is:open"] };

function scopes(yours: Record<string, string[]> = {}, first = "mine") {
  const kept: Record<string, string[]>[] = [];
  return { scopes: new Scopes(first, shipped, yours, (own) => void kept.push(own)), kept };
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

  it("adds a scope as one of yours and keeps it, refusing one with no name, no searches or a name in use", () => {
    const { scopes: listed, kept } = scopes();

    const refusals = [
      listed.add("team", ["team:web"]),
      listed.add("", ["is:draft"]),
      listed.add("drafts", []),
      listed.add("mine", ["is:draft"]),
    ];

    expect({ refused: refusals.map((why) => typeof why), names: listed.names(), kept }).toEqual({
      refused: ["undefined", "string", "string", "string"],
      names: ["mine", "all", "team"],
      kept: [{ team: ["team:web"] }],
    });
  });

  it("changes a scope's searches, keeping the change as yours even for one that came with it, but not to none", () => {
    const { scopes: listed, kept } = scopes();

    const refusals = [listed.change("mine", ["author:@me", "assignee:@me"]), listed.change("all", [])];

    expect({ refused: refusals.map((why) => typeof why), mine: listed.searchesOf("mine"), kept }).toEqual({
      refused: ["undefined", "string"],
      mine: ["author:@me", "assignee:@me"],
      kept: [{ mine: ["author:@me", "assignee:@me"] }],
    });
  });

  it("lets the project's scopes win over yours, and refuses to change one the project sets", () => {
    const kept: unknown[] = [];
    const listed = new Scopes("mine", shipped, { team: ["team:web"] }, (own) => void kept.push(own), {
      team: ["team:platform"],
    });

    const refused = listed.change("team", ["team:mobile"]);

    expect({ refused: typeof refused, team: listed.searchesOf("team"), kept }).toEqual({
      refused: "string",
      team: ["team:platform"],
      kept: [],
    });
  });

  it("removes a scope of yours, putting back the one it replaced, and refuses the rest", () => {
    const { scopes: listed, kept } = scopes(
      { team: ["team:web"], all: ["is:open", "draft:false"], first: ["x"] },
      "first",
    );

    const refusals = [listed.remove("team"), listed.remove("all"), listed.remove("mine"), listed.remove("first")];

    expect({
      refused: refusals.map((why) => typeof why),
      names: listed.names(),
      all: listed.searchesOf("all"),
      kept: kept.at(-1),
    }).toEqual({
      refused: ["undefined", "undefined", "string", "string"],
      names: ["first", "mine", "all"],
      all: ["is:open"],
      kept: { first: ["x"] },
    });
  });
});
