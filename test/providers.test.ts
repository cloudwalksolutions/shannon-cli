import { describe, expect, it } from "vitest";
import providers from "../cmd/agent/extensions/providers.ts";
import { loadExtension } from "./extension.ts";

function readStartNotes(connected: string[], mode = "tui") {
  const notes: string[] = [];
  loadExtension(providers).startSession({
    mode,
    modelRegistry: { getAvailable: () => connected.map((provider) => ({ provider })) },
    ui: { notify: (note: string) => notes.push(note) },
  });
  return notes;
}

describe("the providers connected beyond Shannon's own", () => {
  it("names the providers connected beyond Shannon's own, each once, when a session starts", () => {
    const notes = readStartNotes(["shannon", "local", "anthropic", "anthropic", "openai"]);

    expect(notes).toEqual([expect.stringContaining("anthropic, openai")]);
  });

  it("says nothing when only Shannon's own and the local models are connected", () => {
    expect(readStartNotes(["shannon", "local"])).toEqual([]);
  });

  it("says nothing outside the interactive UI", () => {
    expect(readStartNotes(["anthropic"], "rpc")).toEqual([]);
  });
});
