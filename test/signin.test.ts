import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import signin, { LAPSED } from "../cmd/agent/extensions/signin.ts";

type Ended = { role: string; errorMessage?: string };

function endMessage(message: Ended) {
  let onEnd: ((event: { message: Ended }) => { message: Ended } | undefined) | undefined;
  signin({ on: (_event: string, handler: typeof onEnd) => (onEnd = handler) } as unknown as ExtensionAPI);
  return onEnd?.({ message })?.message ?? message;
}

describe("signin", () => {
  it("leaves errors that are not about signing in to Shannon as they are", () => {
    const refused = '403 "This authentication method does not have sufficient permissions"';

    expect(endMessage({ role: "assistant", errorMessage: refused }).errorMessage).toBe(refused);
  });

  it("tells the user to sign in again when Shannon's credentials cannot be had", () => {
    const lapsed =
      'API key auth failed for provider shannon: Failed to resolve provider "shannon" header "cf-access-token"';

    expect(endMessage({ role: "assistant", errorMessage: lapsed }).errorMessage).toBe(LAPSED);
  });
});
