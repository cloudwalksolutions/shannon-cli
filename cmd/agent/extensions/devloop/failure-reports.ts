type World = {
  send(failure: string): void;
  remember(on: boolean): void;
};

export class FailureReports {
  constructor(
    private on: boolean,
    private readonly world: World,
  ) {}

  isOn(): boolean {
    return this.on;
  }

  flip(): void {
    this.on = !this.on;
    this.world.remember(this.on);
  }

  report(failure: string): void {
    if (this.on) this.world.send(failure);
  }
}
