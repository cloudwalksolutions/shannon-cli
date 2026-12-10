import type { Prompts } from "./ask.ts";
import type { Delivery } from "./report-dialog.ts";

type World = {
  send(content: string, delivery: Delivery): void;
  saveAutoTell(isOn: boolean): void;
};

export class AgentReports {
  constructor(
    private isOn: boolean,
    private readonly world: World,
  ) {}

  isAutoTelling(): boolean {
    return this.isOn;
  }

  toggleAutoTell(): void {
    this.isOn = !this.isOn;
    this.world.saveAutoTell(this.isOn);
  }

  reportFinish(report: string): void {
    if (this.isOn) this.world.send(report, "whenFree");
  }

  async tell(report: string, prompts: Pick<Prompts, "askToTell">): Promise<void> {
    const told = await prompts.askToTell(report);
    if (!told) return;
    const context = told.context.trim();
    this.world.send(context ? `${context}\n\n${report}` : report, told.delivery);
  }
}
