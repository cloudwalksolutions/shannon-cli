it("says hello", () => {
  cy.visit("cypress-e2e/index.html");
  cy.contains("h1", "Hello, world");
});
