import type { Toggle } from "./toggle.ts";

export class FailureReports {
  constructor(
    private readonly on: Toggle,
    private readonly send: (failure: string) => void,
  ) {}

  isOn(): boolean {
    return this.on.isOn();
  }

  flip(): void {
    this.on.flip();
  }

  report(failure: string): void {
    if (this.isOn()) this.send(failure);
  }
}
