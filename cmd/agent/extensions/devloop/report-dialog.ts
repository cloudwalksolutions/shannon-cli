import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, Input, matchesKey, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { drawFrame, innerWidth, type Paint } from "./frame.ts";

const DELIVERY_LABELS = {
  whenFree: "when free",
  interrupt: "interrupt",
  nextMessage: "next message",
} as const;

const DELIVERIES = Object.keys(DELIVERY_LABELS) as Delivery[];

export type Delivery = keyof typeof DELIVERY_LABELS;

export type Told = { context: string; delivery: Delivery };

const TITLE = "Tell the agent";

const HINTS = "enter send · tab change · esc cancel";

export class ReportDialog implements Component {
  private readonly input = new Input({ placeholder: "add context (optional)" });
  private chosen = 0;

  constructor(
    private readonly theme: Paint,
    private readonly keybindings: Pick<KeybindingsManager, "matches">,
    private readonly report: string,
    private readonly finish: (told: Told | undefined) => void,
  ) {}

  get focused(): boolean {
    return this.input.focused;
  }

  set focused(value: boolean) {
    this.input.focused = value;
  }

  render(width: number): string[] {
    const inner = Math.max(innerWidth(width), 1);
    const body = [
      ...this.report.split("\n").flatMap((line) => wrapTextWithAnsi(line, inner)),
      "",
      ...this.input.render(inner),
      "",
      this.formatDeliveries(),
    ];
    return drawFrame(this.theme, { title: TITLE, footer: HINTS, focused: true }, body, width);
  }

  handleInput(data: string): void {
    if (this.keybindings.matches(data, "tui.select.cancel")) this.finish(undefined);
    else if (this.keybindings.matches(data, "tui.select.confirm"))
      this.finish({ context: this.input.getValue(), delivery: DELIVERIES[this.chosen] });
    else if (matchesKey(data, "tab")) this.chosen = (this.chosen + 1) % DELIVERIES.length;
    else this.input.handleInput(data);
  }

  invalidate(): void {}

  private formatDeliveries(): string {
    const labels = DELIVERIES.map((delivery, index) => {
      const label = DELIVERY_LABELS[delivery];
      return index === this.chosen ? `[${label}]` : label;
    });
    return `Send: ${labels.join(" ")}`;
  }
}
