import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";
import { type Exec, whyItFailed } from "./command.ts";
import { closed } from "./json.ts";

export const LazygitSchema = closed({
  command: Type.Array(Type.String(), { minItems: 1 }),
  tmux: Type.Union([Type.Literal("split"), Type.Literal("popup")]),
});

type Lazygit = Static<typeof LazygitSchema>;

export type Terminal = {
  inTmux: boolean;
  cwd: string;
  exec: Exec;
  pause(run: () => Error | undefined): Promise<Error | undefined>;
  spawn(command: string, args: string[]): Error | undefined;
  notify(message: string): void;
};

export async function openLazygit(lazygit: Lazygit, terminal: Terminal): Promise<void> {
  const error = terminal.inTmux ? await inTmux(lazygit, terminal) : await pausing(lazygit, terminal);
  if (error) terminal.notify(`Couldn't start lazygit: ${error}`);
}

const TMUX = {
  split: (cwd: string) => ["split-window", "-h", "-c", cwd],
  popup: (cwd: string) => ["display-popup", "-E", "-w", "90%", "-h", "90%", "-d", cwd],
};

async function inTmux(lazygit: Lazygit, terminal: Terminal): Promise<string | undefined> {
  const result = await terminal.exec("tmux", [...TMUX[lazygit.tmux](terminal.cwd), ...lazygit.command]);
  return result.code === 0 ? undefined : whyItFailed("tmux", result);
}

async function pausing(lazygit: Lazygit, terminal: Terminal): Promise<string | undefined> {
  const [command, ...args] = lazygit.command;
  return (await terminal.pause(() => terminal.spawn(command, args)))?.message;
}

export function pauseScreen(ui: Pick<ExtensionUIContext, "custom">): Terminal["pause"] {
  return (run) =>
    ui.custom<Error | undefined>((tui, _theme, _keybindings, done) => {
      tui.stop();
      const error = run();
      tui.start();
      tui.requestRender(true);
      done(error);
      return { render: () => [], invalidate: () => {} };
    });
}
