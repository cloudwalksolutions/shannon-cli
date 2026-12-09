type World = {
  send(failure: string): void;
  saveEnabled(enabled: boolean): void;
};

export class FailureReports {
  constructor(
    private enabled: boolean,
    private readonly world: World,
  ) {}

  isEnabled(): boolean {
    return this.enabled;
  }

  toggle(): void {
    this.enabled = !this.enabled;
    this.world.saveEnabled(this.enabled);
  }

  report(failure: string): void {
    if (this.enabled) this.world.send(failure);
  }
}
