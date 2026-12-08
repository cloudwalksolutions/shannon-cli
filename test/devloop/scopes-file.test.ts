import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveConfig } from "../../cmd/agent/extensions/devloop/config.ts";
import { ScopesFile } from "../../cmd/agent/extensions/devloop/scopes-file.ts";

function aSettingsFile(written?: string) {
  const path = join(mkdtempSync(join(tmpdir(), "agent-")), "nested", "devloop.json");
  const file = new ScopesFile(path);
  if (written !== undefined) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, written);
  }
  return { path, file, holds: () => JSON.parse(readFileSync(path, "utf8")) };
}

describe("ScopesFile", () => {
  it("lists the scopes it holds, leaving out one with no search", () => {
    const { file } = aSettingsFile(JSON.stringify({ prs: { scopes: { team: ["team:web"], empty: [] } } }));

    expect(file.scopes()).toEqual({ team: ["team:web"] });
  });

  it("holds no scopes while it does not exist, or is not JSON", () => {
    expect([aSettingsFile().file.scopes(), aSettingsFile("{ prs: ").file.scopes()]).toEqual([{}, {}]);
  });

  it("keeps scopes beside the settings it already holds, in a folder that was not there", () => {
    const { file, holds } = aSettingsFile(JSON.stringify({ poll: { idleSeconds: 30 }, prs: { scope: "all" } }));

    const refused = file.set("team", ["team:web"]);

    expect({ refused, holds: holds() }).toEqual({
      refused: undefined,
      holds: { poll: { idleSeconds: 30 }, prs: { scope: "all", scopes: { team: ["team:web"] } } },
    });
  });

  it("keeps a scope set through it beside one another session has saved since", () => {
    const { path, file, holds } = aSettingsFile("{}");
    const anotherSessions = new ScopesFile(path);

    file.set("team", ["team:web"]);
    anotherSessions.set("urgent", ["label:urgent"]);

    expect(holds().prs.scopes).toEqual({ team: ["team:web"], urgent: ["label:urgent"] });
  });

  it("removes one scope, leaving one another session has saved since", () => {
    const { path, file, holds } = aSettingsFile(JSON.stringify({ prs: { scopes: { team: ["team:web"] } } }));
    new ScopesFile(path).set("urgent", ["label:urgent"]);

    file.remove("team");

    expect(holds().prs.scopes).toEqual({ urgent: ["label:urgent"] });
  });

  it("stops naming a scope as the one shown first once that scope is removed, so the file stays one devloop accepts", () => {
    const yours = { keys: { toggle: "alt+r" }, prs: { scope: "team", scopes: { team: ["team:web"] } } };
    const { path, file } = aSettingsFile(JSON.stringify(yours));

    file.remove("team");

    const accepted = resolveConfig([{ path, text: readFileSync(path, "utf8") }]);
    expect({ problems: accepted.problems, toggle: accepted.config.keys.toggle }).toEqual({
      problems: [],
      toggle: "alt+r",
    });
  });

  it("keeps an entry it could not read as a scope when it saves another", () => {
    const { file, holds } = aSettingsFile(JSON.stringify({ prs: { scopes: { old: "is:open", team: ["team:web"] } } }));

    file.set("urgent", ["label:urgent"]);
    file.remove("team");

    expect(holds().prs.scopes).toEqual({ old: "is:open", urgent: ["label:urgent"] });
  });

  it("says why when it cannot be written", () => {
    const { path } = aSettingsFile("{}");
    const whereAFileIsInTheWay = new ScopesFile(join(path, "devloop.json"));

    expect(whereAFileIsInTheWay.set("team", ["team:web"])).toContain("devloop.json");
  });

  it("keeps a scope in settings written as YAML, beside their comments", () => {
    const path = join(mkdtempSync(join(tmpdir(), "agent-")), "devloop.yaml");
    writeFileSync(path, "# mine\ndock:\n  width: 40%\n");

    const refused = new ScopesFile(path).set("team", ["team:web"]);

    expect({ refused, left: readFileSync(path, "utf8"), scopes: new ScopesFile(path).scopes() }).toEqual({
      refused: undefined,
      left: "# mine\ndock:\n  width: 40%\nprs:\n  scopes:\n    team: [team:web]\n",
      scopes: { team: ["team:web"] },
    });
  });

  it("refuses to keep anything in settings written as YAML that are not YAML, saying so", () => {
    const path = join(mkdtempSync(join(tmpdir(), "agent-")), "devloop.yaml");
    writeFileSync(path, "prs: [unclosed");

    expect(new ScopesFile(path).set("team", ["team:web"])).toBe("devloop.yaml is not valid YAML; fix it first");
  });

  it("refuses to keep anything, saying why, while what it holds is not JSON, and leaves it as it is", () => {
    const { file, path } = aSettingsFile('{"keys": {},}');

    const refused = file.set("team", ["team:web"]);

    expect({ refused: typeof refused, left: readFileSync(path, "utf8") }).toEqual({
      refused: "string",
      left: '{"keys": {},}',
    });
  });
});
