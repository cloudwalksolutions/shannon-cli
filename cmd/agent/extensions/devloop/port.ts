import { connect } from "node:net";

const THIS_MACHINE = ["127.0.0.1", "::1"];

const GIVE_UP_AFTER_MS = 500;

function answersAt(host: string, port: number): Promise<boolean> {
  return new Promise((answered) => {
    const socket = connect({ host, port });
    const endWith = (answer: boolean) => {
      socket.destroy();
      answered(answer);
    };
    socket.setTimeout(GIVE_UP_AFTER_MS, () => endWith(false));
    socket.once("connect", () => endWith(true));
    socket.once("error", () => endWith(false));
  });
}

export async function answersOn(port: number): Promise<boolean> {
  const answers = await Promise.all(THIS_MACHINE.map((host) => answersAt(host, port)));
  return answers.includes(true);
}
