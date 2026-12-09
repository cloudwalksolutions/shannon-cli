import { connect } from "node:net";

const LOCAL_HOSTS = ["127.0.0.1", "::1"];

const CONNECT_TIMEOUT_MS = 500;

function isHostPortOpen(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const finish = (isOpen: boolean) => {
      socket.destroy();
      resolve(isOpen);
    };
    socket.setTimeout(CONNECT_TIMEOUT_MS, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

export async function isPortOpen(port: number): Promise<boolean> {
  const results = await Promise.all(LOCAL_HOSTS.map((host) => isHostPortOpen(host, port)));
  return results.includes(true);
}
