import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";

export type Ask = {
  for(question: string, filledIn?: string): Promise<string | undefined>;
  whether(question: string): Promise<boolean>;
};

export function askThrough(ui: Pick<ExtensionUIContext, "input" | "confirm">): Ask {
  return {
    for: (question) => ui.input(question),
    whether: (question) => ui.confirm(question, ""),
  };
}
