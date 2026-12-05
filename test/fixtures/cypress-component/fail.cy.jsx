import { mount } from "cypress/react";
import { Hello } from "./Hello";

it("says goodbye", () => {
  mount(<Hello />);
  cy.contains("h1", "Goodbye, world", { timeout: 100 });
});
