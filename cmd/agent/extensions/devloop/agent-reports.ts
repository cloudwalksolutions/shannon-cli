import type { Prompts } from "./ask.ts";
import type { TellAgent } from "./output.ts";
import type { Delivery } from "./report-dialog.ts";

type Start = { isOnByDefault: boolean; choices?: Record<string, boolean> };

type World = {
  send(content: string, delivery: Delivery): void;
  saveChoice(name: string, isOn: boolean): void;
};

export class AgentReports {
  private readonly choices: Map<string, boolean>;
  private readonly isOnByDefault: boolean;

  constructor(
    { isOnByDefault, choices = {} }: Start,
    private readonly world: World,
  ) {
    this.isOnByDefault = isOnByDefault;
    this.choices = new Map(Object.entries(choices));
  }

  isAutoTelling(name: string): boolean {
    return this.choices.get(name) ?? this.isOnByDefault;
  }

  toggleAutoTell(name: string): void {
    const isOn = !this.isAutoTelling(name);
    this.choices.set(name, isOn);
    this.world.saveChoice(name, isOn);
  }

  reportFinish(name: string, report: string): void {
    if (this.isAutoTelling(name)) this.world.send(report, "whenFree");
  }

  bindPrompts(prompts: Pick<Prompts, "askToTell">): TellAgent {
    return (report) => void this.tell(report, prompts);
  }

  async tell(report: string, prompts: Pick<Prompts, "askToTell">): Promise<void> {
    const told = await prompts.askToTell(report);
    if (!told) return;
    const context = told.context.trim();
    this.world.send(context ? `${context}\n\n${report}` : report, told.delivery);
  }
}
