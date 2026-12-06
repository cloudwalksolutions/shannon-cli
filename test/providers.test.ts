import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import providers from "../cmd/agent/extensions/providers.ts";

type Started = (event: unknown, ctx: unknown) => void;

function notesAtStartWith(connected: string[], mode = "tui") {
  const notes: string[] = [];
  let onStart: Started | undefined;
  providers({ on: (_event: string, handler: Started) => (onStart = handler) } as unknown as ExtensionAPI);
  onStart?.(
    {},
    {
      mode,
      modelRegistry: { getAvailable: () => connected.map((provider) => ({ provider })) },
      ui: { notify: (note: string) => notes.push(note) },
    },
  );
  return notes;
}

describe("providers", () => {
  it("names the providers connected beyond Shannon's own, each once, when a session starts", () => {
    const notes = notesAtStartWith(["shannon", "local", "anthropic", "anthropic", "openai"]);

    expect(notes).toEqual([expect.stringContaining("anthropic, openai")]);
  });

  it("says nothing when only Shannon's own and the local models are connected", () => {
    expect(notesAtStartWith(["shannon", "local"])).toEqual([]);
  });

  it("says nothing outside the interactive UI", () => {
    expect(notesAtStartWith(["anthropic"], "rpc")).toEqual([]);
  });
});
