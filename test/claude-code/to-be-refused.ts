import { expect } from "vitest";

function isRefused(answer: unknown): boolean {
  if (typeof answer !== "object" || answer === null) return false;

  return "block" in answer && answer.block === true;
}

expect.extend({
  toBeRefused(answer: unknown) {
    const pass = isRefused(answer);
    const expected = pass ? "not to be refused" : "to be refused";
    const message = `expected the task ${expected}, and Shannon answered ${JSON.stringify(answer)}`;

    return { pass, message: () => message };
  },
});

declare module "vitest" {
  interface Matchers<T> {
    toBeRefused(): T;
  }
}
