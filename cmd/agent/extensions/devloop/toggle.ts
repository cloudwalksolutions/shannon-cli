export type Toggle = { isOn(): boolean; flip(): void };

export function toggle(on: boolean, onFlip: (on: boolean) => void): Toggle {
  let now = on;
  return {
    isOn: () => now,
    flip: () => {
      now = !now;
      onFlip(now);
    },
  };
}
