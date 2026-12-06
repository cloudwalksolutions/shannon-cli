export type KeyboardReach = { focus(): void; unfocus(): void; isFocused(): boolean };

export class Keyboard {
  private reach?: KeyboardReach;

  reachedThrough(reach: KeyboardReach): void {
    this.reach = reach;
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
    this.reach?.unfocus();
  }
}
