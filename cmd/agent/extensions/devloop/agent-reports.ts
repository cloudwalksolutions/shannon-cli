import type { Delivery, Told } from "./report-dialog.ts";
import type { Failure } from "./test-runner.ts";

export const FAILURE_CHANNEL = "devloop:failure";

type Start = { isOnByDefault: boolean; choices?: Record<string, boolean> };

type World = {
  send(content: string, delivery: Delivery): void;
  saveChoice(name: string, isOn: boolean): void;
  askToTell(report: string): Promise<Told | undefined>;
  announceFailure?(failure: Failure): void;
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

  reportFinish(name: string, report: string, failure?: Failure): void {
    if (!this.isAutoTelling(name)) return;
    this.world.send(report, "whenFree");
    if (failure) this.world.announceFailure?.(failure);
  }

  async tellAgent(report: string): Promise<void> {
    const told = await this.world.askToTell(report);
    if (!told) return;
    const context = told.context.trim();
    this.world.send(context ? `${context}\n\n${report}` : report, told.delivery);
  }
}
