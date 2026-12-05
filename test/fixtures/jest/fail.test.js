test("says goodbye", () => {
  expect(`Hello, ${"world"}`).toBe("Goodbye, world");
});
