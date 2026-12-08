export type KeyboardReach = { focus(): void; unfocus(): void; isFocused(): boolean };

export class Keyboard {
  private reach?: KeyboardReach;

  reachedThrough(reach: KeyboardReach, { take }: { take: boolean }): void {
    this.reach = reach;
    if (take) this.take();
  }

  reachedThroughNothing(): void {
    this.reach = undefined;
  }

  isHeld(): boolean {
    return this.reach?.isFocused() ?? false;
  }

  take(): void {
    this.reach?.focus();
  }

  giveBack(): void {
    if (this.isHeld()) this.reach?.unfocus();
  }
}
