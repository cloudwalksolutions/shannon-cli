it("says goodbye", () => {
  cy.visit("cypress-e2e/index.html");
  cy.contains("h1", "Goodbye, world", { timeout: 100 });
});
