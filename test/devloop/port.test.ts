import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { answersOn } from "../../cmd/agent/extensions/devloop/port.ts";

const listening: Server[] = [];

function listenOn(host: string): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer().listen(0, host, () => resolve((server.address() as { port: number }).port));
    listening.push(server);
  });
}

async function aPortNothingListensOn(): Promise<number> {
  const port = await listenOn("127.0.0.1");
  await new Promise((closed) => listening.pop()?.close(closed));
  return port;
}

describe("whether a port answers", () => {
  afterEach(() => {
    for (const server of listening.splice(0)) server.close();
  });

  it("is no while nothing listens on it", async () => {
    expect(await answersOn(await aPortNothingListensOn())).toBe(false);
  });

  it("is yes once something listens on it, on this machine's IPv4 address", async () => {
    expect(await answersOn(await listenOn("127.0.0.1"))).toBe(true);
  });
});
