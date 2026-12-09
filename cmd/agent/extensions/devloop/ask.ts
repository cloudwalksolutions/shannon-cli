import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { TellBox, type Told } from "./tell-box.ts";

export type Prompts = {
  askText(question: string, initialText?: string): Promise<string | undefined>;
  askToTell(report: string): Promise<Told | undefined>;
  confirm(question: string): Promise<boolean>;
};

export function buildPrompts(ui: Pick<ExtensionUIContext, "input" | "editor" | "confirm" | "custom">): Prompts {
  return {
    askText: (question, initialText) =>
      initialText === undefined ? ui.input(question) : ui.editor(question, initialText),
    askToTell: (report) =>
      ui.custom<Told | undefined>((_tui, theme, keybindings, done) => new TellBox(theme, keybindings, report, done), {
        overlay: true,
        overlayOptions: { anchor: "center", width: "80%" },
      }),
    confirm: (question) => ui.confirm(question, ""),
  };
}
