import type { Prompts } from "./ask.ts";

export type OutsideOutcome =
  | { kind: "declined" }
  | { kind: "made" }
  | { kind: "failed"; reason: string };

export class OutsideChange {
  constructor(
    private readonly question: string,
    private readonly make: () => Promise<string | undefined>,
  ) {}

  async makeOnceConfirmed(prompts: Pick<Prompts, "confirm">): Promise<OutsideOutcome> {
    if (!(await prompts.confirm(this.question))) return { kind: "declined" };
    const failure = await this.make();
    return failure ? { kind: "failed", reason: failure } : { kind: "made" };
  }
}
