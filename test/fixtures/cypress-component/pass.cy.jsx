import { mount } from "cypress/react";
import { Hello } from "./Hello";

it("says hello", () => {
  mount(<Hello />);
  cy.contains("h1", "Hello, world");
});
