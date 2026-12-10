import type { Prompts } from "./ask.ts";

export class OutsideChange {
  constructor(
    private readonly question: string,
    private readonly make: () => Promise<string | undefined>,
  ) {}

  async makeOnceConfirmed(prompts: Pick<Prompts, "confirm">): Promise<string | undefined> {
    if (!(await prompts.confirm(this.question))) return undefined;
    return this.make();
  }
}
