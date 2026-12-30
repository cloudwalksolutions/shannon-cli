package cmd_test

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
)

const ginkgoFile = `package shop_test

import . "github.com/onsi/ginkgo/v2"
`

var _ = Describe("shannon specs", func() {
	var (
		shannon *machine
		notices *bytes.Buffer
	)

	writeFile := func(name, contents string) {
		path := filepath.Join(shannon.Project, name)
		Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
		Expect(os.WriteFile(path, []byte(contents), 0o600)).To(Succeed())
	}

	BeforeEach(func() {
		shannon = newMachine()
		shannon.Project = GinkgoT().TempDir()
		notices = &bytes.Buffer{}
		shannon.Stderr = notices
	})

	Describe("what it refuses", func() {
		It("refuses a path that is not there, naming it", func() {
			Expect(shannon.Run("specs", "nowhere")).To(MatchError(ContainSubstring("nowhere")))

			Expect(shannon.launched).To(BeNil())
			Expect(shannon.output.String()).To(BeEmpty())
		})

		It("refuses a path outside the project", func() {
			Expect(shannon.Run("specs", "..")).To(MatchError(ContainSubstring("outside the project")))

			Expect(shannon.output.String()).To(BeEmpty())
		})

		It("refuses a second path", func() {
			writeFile("shop/cart_test.go", "package shop\n")
			writeFile("till/till_test.go", "package till\n")

			Expect(shannon.Run("specs", "shop", "till")).To(MatchError(ContainSubstring("one path")))

			Expect(shannon.output.String()).To(BeEmpty())
		})

		It("refuses a flag it does not know, naming it", func() {
			Expect(shannon.Run("specs", "--colour")).To(MatchError(SatisfyAll(ContainSubstring("flag"), ContainSubstring("colour"))))

			Expect(shannon.output.String()).To(BeEmpty())
		})
	})

	It("says so when the project has no specs", func() {
		Expect(shannon.Run("specs")).To(MatchError(ContainSubstring("no specs")))

		Expect(shannon.output.String()).To(BeEmpty())
	})

	Describe("a Ginkgo file", func() {
		It("lists a Ginkgo suite as its containers and specs", func() {
			writeFile("go.mod", "module example.test/shop\n")
			writeFile("cart_test.go", `package shop_test

import . "github.com/onsi/ginkgo/v2"

var _ = Describe("a cart", func() {
	Context("with one item", func() {
		It("costs what the item costs", func() {})
	})
	It("starts empty", func() {})
})
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(Equal(`.
  unit
    a cart
      starts empty
      with one item
        costs what the item costs
`))
		})

		It("marks a Ginkgo spec that is pending", func() {
			writeFile("cart_test.go", ginkgoFile+`
var _ = Describe("a cart", func() {
	PIt("takes a coupon", func() {})
	It("holds a gift", Pending, func() {})
})
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(SatisfyAll(
				ContainSubstring("takes a coupon [pending]\n"),
				ContainSubstring("holds a gift [pending]\n"),
			))
		})

		It("leaves out Ginkgo setup and containers that hold no spec", func() {
			writeFile("cart_test.go", ginkgoFile+`
var _ = Describe("a cart", func() {
	BeforeEach(func() {})
	Context("abroad", func() {})
	It("starts empty", func() {})
})
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(HaveSuffix("a cart\n      starts empty\n"))
		})

		It("words a Ginkgo When and its table entries as Ginkgo does", func() {
			writeFile("cart_test.go", ginkgoFile+`
var _ = When("the cart is full", func() {
	DescribeTable("refuses", func(item string) {},
		Entry("a book", "book"),
	)
})
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(HaveSuffix("when the cart is full\n      refuses\n        a book\n"))
		})

		It("shows a Ginkgo name built at run time as it is written", func() {
			writeFile("cart_test.go", ginkgoFile+`
var _ = Describe("a cart", func() {
	It(fmt.Sprintf("holds %d items", limit), func() {})
})
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(HaveSuffix("a cart\n      fmt.Sprintf(\"holds %d items\", limit)\n"))
		})
	})

	Describe("a feature file", func() {
		It("names a feature file it cannot parse and lists the rest", func() {
			writeFile("features/broken.feature", "Scenario: nothing above me\n  Given a feature is missing\n  Bogus line\n")
			writeFile("features/cart.feature", "Feature: Cart\n  Scenario: Add an item\n    Given an empty cart\n")

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(notices.String()).To(ContainSubstring("broken.feature"))
			Expect(shannon.output.String()).To(ContainSubstring("Add an item"))
		})

		It("lists nothing for a feature file that states no feature", func() {
			writeFile("features/empty.feature", "# nothing yet\n")
			writeFile("features/cart.feature", "Feature: Cart\n  Scenario: Add an item\n    Given an empty cart\n")

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(HaveSuffix("\n    Cart\n      Add an item\n"))
		})

		It("lists a feature as its rules and scenarios", func() {
			writeFile("features/cart.feature", `Feature: Cart
  Background:
    Given an empty cart

  Scenario: Start empty
    Then the cart holds nothing

  Rule: Quantities are positive
    Scenario Outline: Add <count> items
      When I add <count> items
      Examples:
        | count |
        | 2     |
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(HaveSuffix(`
    Cart
      Start empty
      Quantities are positive
        Add <count> items
`))
		})
	})

	Describe("a Go test file", func() {
		It("lists plain Go tests and their named subtests under the package", func() {
			writeFile("cart_test.go", `package shop

import "testing"

func TestRefund(t *testing.T) {}

func TestCart(t *testing.T) {
	t.Run("starts empty", func(t *testing.T) {
		t.Run("and costs nothing", func(t *testing.T) {})
	})
}

func helpTest(t *testing.T) {}
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(HaveSuffix(`unit
    shop
      TestRefund
      TestCart
        starts empty
          and costs nothing
`))
		})

		DescribeTable("lists the cases of a table-driven Go test",
			func(test string) {
				writeFile("refund_test.go", "package shop\n\nimport \"testing\"\n\n"+test)

				Expect(shannon.Run("specs")).To(Succeed())

				Expect(shannon.output.String()).To(HaveSuffix("TestRefund\n        refuses a negative amount\n        refunds in full\n"))
			},
			Entry("named by a field of each case", `
func TestRefund(t *testing.T) {
	cases := []struct {
		name   string
		amount int
	}{
		{name: "refuses a negative amount", amount: -1},
		{name: "refunds in full", amount: 5},
	}
	for _, each := range cases {
		t.Run(each.name, func(t *testing.T) {})
	}
}
`),
			Entry("named by position in each case", `
func TestRefund(t *testing.T) {
	for _, each := range []struct {
		amount int
		name   string
	}{
		{-1, "refuses a negative amount"},
		{5, "refunds in full"},
	} {
		t.Run(each.name, func(t *testing.T) {})
	}
}
`),
			Entry("of a named type, one case unnamed", `
func TestRefund(t *testing.T) {
	cases := []refund{
		{name: "refuses a negative amount", amount: -1},
		{amount: 3},
		{name: "refunds in full", amount: 5},
	}
	for _, each := range cases {
		t.Run(each.name, func(t *testing.T) {})
	}
}
`),
			Entry("named by the key of each case", `
func TestRefund(t *testing.T) {
	var cases = map[string]int{
		"refuses a negative amount": -1,
		"refunds in full":           5,
	}
	for name, amount := range cases {
		t.Run(name, func(t *testing.T) { _ = amount })
	}
}
`),
		)

		It("shows a Go subtest name it cannot work out as it is written", func() {
			writeFile("refund_test.go", `package shop

import "testing"

func TestRefund(t *testing.T) {
	for _, each := range loadCases() {
		t.Run(each.name, func(t *testing.T) {})
	}
	for _, each := range []struct{ name string }{{name: prefix + "in full"}} {
		t.Run(each.name, func(t *testing.T) {})
	}
	t.Run(fmt.Sprintf("attempt %d", attempt), func(t *testing.T) {})
	for range []string{"once", "twice"} {
		t.Run(pickName(), func(t *testing.T) {})
	}
	retry.Run(t, refundTwice)
}
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(HaveSuffix(`TestRefund
        each.name
        prefix + "in full"
        fmt.Sprintf("attempt %d", attempt)
        pickName()
`))
		})
	})

	It("leaves out a file that holds no spec", func() {
		writeFile("helpers_test.go", "package shop\n\nfunc buildCart() {}\n")
		writeFile("cart_test.go", "package shop\n\nimport \"testing\"\n\nfunc TestCart(t *testing.T) {}\n")

		Expect(shannon.Run("specs")).To(Succeed())

		Expect(shannon.output.String()).To(Equal(".\n  unit\n    shop\n      TestCart\n"))
	})

	Describe("a JavaScript file", func() {
		It("lists a JavaScript file as its describes and tests", func() {
			writeFile("src/cart.test.js", "describe('Cart', () => {\n"+
				"  it('starts empty', () => {})\n"+
				"  describe(\"adding\", () => {\n"+
				"    test(`holds ${count} items`, () => {})\n"+
				"  })\n"+
				"})\n"+
				"test('loads', () => {})\n")

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(HaveSuffix(`unit
    cart.test
      loads
    Cart
      starts empty
      adding
        holds ${count} items
`))
		})

		It("marks JavaScript tests that are skipped or still to do", func() {
			writeFile("src/cart.test.js", `describe('Cart', () => {
  it.skip('takes a coupon', () => {})
  xit('takes a gift card', () => {})
  it.todo('splits a bill')
  describe.skip('abroad', () => {
    it('converts currency', () => {})
  })
  it('starts empty', () => {})
})
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(HaveSuffix(`    Cart
      takes a coupon [skipped]
      takes a gift card [skipped]
      splits a bill [pending]
      starts empty
      abroad
        converts currency [skipped]
`))
		})

		It("lists JavaScript suites and tests that run only on a condition under their own names", func() {
			writeFile("src/cart.test.js", `describe.skipIf(onWindows)('Cart', () => {
  it.runIf(online)('takes a coupon', () => {})
  it('starts empty', () => {})
})
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(HaveSuffix(`    Cart
      takes a coupon
      starts empty
`))
		})

		DescribeTable("reads each kind of JavaScript and TypeScript test file",
			func(file, body string) {
				writeFile(file, "describe('Cart', () => {\n  it('starts empty', "+body+")\n})\n")

				Expect(shannon.Run("specs")).To(Succeed())

				Expect(notices.String()).To(BeEmpty())
				Expect(shannon.output.String()).To(HaveSuffix("    Cart\n      starts empty\n"))
			},
			Entry("TypeScript", "src/cart.test.ts", "async (): Promise<void> => { const count = <number>total }"),
			Entry("TypeScript with JSX", "src/cart.spec.tsx", "(): void => { render(<Cart<Item> items={[]} />) }"),
			Entry("JavaScript with JSX", "src/cart.test.jsx", "() => { render(<Cart items={[]} />) }"),
			Entry("a JavaScript module", "src/cart.spec.mjs", "async () => { await import('./cart.mjs') }"),
			Entry("a CommonJS file", "src/cart.test.cjs", "() => { require('./cart.cjs') }"),
			Entry("a TypeScript module", "src/cart.test.mts", "(): void => {}"),
			Entry("a file under __tests__", "src/__tests__/cart.js", "() => {}"),
		)

		It("names a JavaScript file with a syntax error and lists what it could read", func() {
			writeFile("src/cart.test.js", "describe('Cart', () => {\n  it('starts empty', () => {})\n})\ndescribe('Till', () => {{{\n")

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(notices.String()).To(ContainSubstring("src/cart.test.js"))
			Expect(shannon.output.String()).To(ContainSubstring("starts empty"))
		})
	})

	It("lists a pytest file as its test classes and functions", func() {
		writeFile("tests/test_cart.py", `import pytest


class TestCart:
    def test_starts_empty(self):
        pass

    @pytest.mark.skip(reason="later")
    def test_takes_a_coupon(self):
        pass

    class TestAbroad:
        def test_converts_currency(self):
            pass

    def build(self):
        pass


def test_loads():
    pass


def build_cart():
    pass
`)

		Expect(shannon.Run("specs")).To(Succeed())

		Expect(notices.String()).To(BeEmpty())
		Expect(shannon.output.String()).To(HaveSuffix(`unit
    test_cart
      test_loads
    TestCart
      test_starts_empty
      test_takes_a_coupon [skipped]
      TestAbroad
        test_converts_currency
`))
	})

	Describe("grouping", func() {
		Describe("by layer", func() {
			const goTest = "package shop\n\nimport \"testing\"\n\nfunc TestCart(t *testing.T) {}\n"

			It("puts a spec in the layer its framework usually tests", func() {
				writeFile("cart_test.go", goTest)
				writeFile("features/cart.feature", "Feature: Cart\n  Scenario: Add an item\n    Given an empty cart\n")

				Expect(shannon.Run("specs")).To(Succeed())

				Expect(shannon.output.String()).To(Equal(`.
  unit
    shop
      TestCart
  acceptance
    Cart
      Add an item
`))
			})

			DescribeTable("puts a spec in the layer its path names",
				func(file, layer string) {
					writeFile(file, goTest)

					Expect(shannon.Run("specs")).To(Succeed())

					Expect(shannon.output.String()).To(Equal(".\n  " + layer + "\n    shop\n      TestCart\n"))
				},
				Entry("an e2e folder", "e2e/cart_test.go", "e2e"),
				Entry("an integration folder", "internal/integration/cart_test.go", "integration"),
				Entry("an integration file", "cart_integration_test.go", "integration"),
				Entry("an acceptance folder", "test/acceptance/cart_test.go", "acceptance"),
			)

			It("refuses a layer it does not know, naming the ones it does", func() {
				writeFile("cart_test.go", goTest)

				Expect(shannon.Run("specs", "--layer", "smoke")).To(MatchError(SatisfyAll(
					ContainSubstring("smoke"),
					ContainSubstring("unit, component, integration, acceptance, e2e"),
				)))

				Expect(shannon.output.String()).To(BeEmpty())
			})

			DescribeTable("lists only the layer asked for",
				func(typed ...string) {
					writeFile("shop/cart_test.go", goTest)
					writeFile("shop/e2e/cart_test.go", goTest)

					Expect(shannon.Run(typed...)).To(Succeed())

					Expect(shannon.output.String()).To(Equal(".\n  e2e\n    shop\n      TestCart\n"))
				},
				Entry("before the path", "specs", "--layer", "e2e", "shop"),
				Entry("after the path", "specs", "shop", "--layer", "e2e"),
			)

			It("says so when the layer asked for has no specs", func() {
				writeFile("cart_test.go", goTest)

				Expect(shannon.Run("specs", "--layer", "e2e")).To(MatchError(ContainSubstring("no e2e specs")))

				Expect(shannon.output.String()).To(BeEmpty())
			})

			It("puts a suite in the layer it is tagged with", func() {
				writeFile("features/cart.feature", "@e2e\nFeature: Cart\n  Scenario: Add an item\n    Given an empty cart\n")
				writeFile("cart_test.go", ginkgoFile+`
var _ = Describe("a cart", Label("integration"), func() {
	It("starts empty", func() {})
})

var _ = Describe("a till", func() {
	It("starts closed", func() {})
})
`)

				Expect(shannon.Run("specs")).To(Succeed())

				Expect(shannon.output.String()).To(Equal(`.
  unit
    a till
      starts closed
  integration
    a cart
      starts empty
  e2e
    Cart
      Add an item
`))
			})
		})

		It("groups specs by the service they belong to", func() {
			writeFile("tools_test.go", "package tools\n\nimport \"testing\"\n\nfunc TestTool(t *testing.T) {}\n")
			writeFile("services/billing/go.mod", "module example.test/billing\n")
			writeFile("services/billing/charge/charge_test.go", "package charge\n\nimport \"testing\"\n\nfunc TestCharge(t *testing.T) {}\n")
			writeFile("web/package.json", "{}\n")
			writeFile("web/src/cart.test.js", "describe('Cart', () => {\n  it('starts empty', () => {})\n})\n")

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(Equal(`.
  unit
    tools
      TestTool
services/billing
  unit
    charge
      TestCharge
web
  unit
    Cart
      starts empty
`))
		})

		It("lists suites of one name in a layer as one", func() {
			writeFile("cart_test.go", ginkgoFile+`
var _ = Describe("a cart", func() {
	Context("abroad", func() {
		It("converts currency", func() {})
	})
})
`)
			writeFile("coupon_test.go", ginkgoFile+`
var _ = Describe("a cart", func() {
	It("takes a coupon", func() {})
	Context("abroad", func() {
		It("refuses a coupon", func() {})
	})
})
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(Equal(`.
  unit
    a cart
      takes a coupon
      abroad
        converts currency
        refuses a coupon
`))
		})
	})

	Describe("with --verbose", func() {
		It("shows each file with its framework, and the line of each spec", func() {
			writeFile("services/billing/go.mod", "module example.test/billing\n")
			writeFile("services/billing/charge/charge_test.go", ginkgoFile+`
var _ = Describe("a charge", func() {
	It("is declined on an expired card", func() {})
	PIt("is retried once", func() {})
})
`)

			Expect(shannon.Run("specs", "--verbose")).To(Succeed())

			Expect(shannon.output.String()).To(Equal(`services/billing
  unit
    charge/charge_test.go (ginkgo)
      a charge
        is declined on an expired card :6
        is retried once [pending] :7
`))
		})

		DescribeTable("shows what the default leaves out: focus, generated cases and tags",
			func(file, contents, plain, detailed string) {
				writeFile(file, contents)

				Expect(shannon.Run("specs")).To(Succeed())
				Expect(shannon.output.String()).To(HaveSuffix("  " + plain + "\n"))
				shannon.output.Reset()

				Expect(shannon.Run("specs", "--verbose")).To(Succeed())
				Expect(shannon.output.String()).To(HaveSuffix("  " + detailed + "\n"))
			},
			Entry("a focused Ginkgo spec", "cart_test.go",
				ginkgoFile+"\nvar _ = Describe(\"a cart\", func() {\n\tFIt(\"starts empty\", func() {})\n})\n",
				"starts empty", "starts empty [focused] :6"),
			Entry("a labelled Ginkgo spec", "cart_test.go",
				ginkgoFile+"\nvar _ = Describe(\"a cart\", func() {\n\tIt(\"starts empty\", Label(\"slow\", \"db\"), func() {})\n})\n",
				"starts empty", "starts empty :6 #slow #db"),
			Entry("a tagged scenario", "features/cart.feature",
				"Feature: Cart\n\n  @smoke @fast\n  Scenario: Add an item\n    Given an empty cart\n",
				"Add an item", "Add an item :4 @smoke @fast"),
			Entry("a focused JavaScript test", "src/cart.test.js",
				"describe('Cart', () => {\n  it.only('starts empty', () => {})\n})\n",
				"starts empty", "starts empty [focused] :2"),
			Entry("a JavaScript suite focused as a whole", "src/cart.test.js",
				"describe.only('Cart', () => {\n  it('starts empty', () => {})\n})\n",
				"starts empty", "starts empty [focused] :2"),
			Entry("a JavaScript test run once per row", "src/cart.test.js",
				"describe('Cart', () => {\n  it.each([1, 2])('holds %i items', (count) => {})\n})\n",
				"holds %i items [each]", "holds %i items [each] :2"),
			Entry("a JavaScript test run once per row of a template", "src/cart.test.js",
				"describe('Cart', () => {\n  test.each`\n    count\n    ${1}\n  `('holds $count items', ({ count }) => {})\n})\n",
				"holds $count items [each]", "holds $count items [each] :2"),
			Entry("a pytest test run once per parameter", "tests/test_cart.py",
				"import pytest\n\n\n@pytest.mark.parametrize(\"count\", [1, 2])\ndef test_holds(count):\n    pass\n",
				"test_holds [each]", "test_holds [each] :5"),
			Entry("a marked pytest test", "tests/test_cart.py",
				"import pytest\n\n\n@pytest.mark.slow\n@pytest.mark.db(\"orders\")\n@pytest.mark.skip\ndef test_holds():\n    pass\n",
				"test_holds [skipped]", "test_holds [skipped] :7 #slow #db"),
		)

		DescribeTable("names the JavaScript framework a file is written for, under its usual layer",
			func(file, imports, layer, heading string) {
				writeFile(file, imports+"describe('Cart', () => {\n  it('starts empty', () => {})\n})\n")

				Expect(shannon.Run("specs", "--verbose")).To(Succeed())

				Expect(shannon.output.String()).To(HavePrefix(".\n  " + layer + "\n    " + heading + "\n"))
			},
			Entry("Cypress", "cypress/tests/cart.cy.ts", "", "e2e", "cypress/tests/cart.cy.ts (cypress)"),
			Entry("a Cypress component test", "src/Cart.cy.tsx", "", "component", "src/Cart.cy.tsx (cypress)"),
			Entry("Vitest", "src/cart.test.ts", "import { describe, it } from 'vitest'\n", "unit", "src/cart.test.ts (vitest)"),
			Entry("Jest", "src/cart.test.ts", "", "unit", "src/cart.test.ts (jest)"),
			Entry("Mocha", "test/cart.js", "", "unit", "test/cart.js (mocha)"),
		)

		DescribeTable("shows the line of a spec in each framework",
			func(file, contents, heading, listed string) {
				writeFile(file, contents)

				Expect(shannon.Run("specs", "--verbose")).To(Succeed())

				Expect(shannon.output.String()).To(SatisfyAll(ContainSubstring(heading+"\n"), ContainSubstring(listed+"\n")))
			},
			Entry("plain Go", "cart_test.go",
				"package shop\n\nimport \"testing\"\n\nfunc TestCart(t *testing.T) {\n\tt.Run(\"starts empty\", func(t *testing.T) {})\n}\n",
				"cart_test.go (go)", "starts empty :6"),
			Entry("a feature file", "features/cart.feature",
				"Feature: Cart\n\n  Scenario: Add an item\n    Given an empty cart\n",
				"features/cart.feature (gherkin)", "Add an item :3"),
			Entry("JavaScript", "src/cart.test.js",
				"describe('Cart', () => {\n  it('starts empty', () => {})\n})\n",
				"src/cart.test.js (jest)", "starts empty :2"),
			Entry("pytest", "tests/test_cart.py",
				"import pytest\n\n\n@pytest.mark.skip\ndef test_starts_empty():\n    pass\n",
				"tests/test_cart.py (pytest)", "test_starts_empty [skipped] :5"),
		)
	})

	Describe("with --json", func() {
		It("prints nothing but the error when there is nothing to list", func() {
			Expect(shannon.Run("specs", "--json")).To(MatchError(ContainSubstring("no specs")))

			Expect(shannon.output.String()).To(BeEmpty())
		})

		It("prints every service, layer, file, suite and spec with all that is known of each", func() {
			writeFile("billing/go.mod", "module example.test/billing\n")
			writeFile("billing/charge_test.go", ginkgoFile+`
var _ = Describe("a charge", Label("payments"), func() {
	When("the card is expired", func() {
		It("is declined", func() {})
	})
	PIt("is retried once", Label("slow"), func() {})
})
`)

			Expect(shannon.Run("specs", "--json")).To(Succeed())

			Expect(shannon.output.String()).To(MatchJSON(`[{
				"service": "billing",
				"layers": [{
					"layer": "unit",
					"files": [{
						"file": "billing/charge_test.go",
						"framework": "ginkgo",
						"suites": [{
							"name": "a charge",
							"line": 5,
							"tags": ["payments"],
							"specs": [{"name": "is retried once", "line": 9, "state": "pending", "tags": ["slow"]}],
							"suites": [{
								"name": "when the card is expired",
								"line": 6,
								"specs": [{"name": "is declined", "line": 7}]
							}]
						}]
					}]
				}]
			}]`))
		})

		It("says with --json where a feature and each of its rules is written, and how each is tagged", func() {
			writeFile("features/cart.feature", "@checkout\nFeature: Cart\n\n  @members\n  Rule: Members pay less\n\n    Scenario: A member pays\n      Given a member\n")

			Expect(shannon.Run("specs", "--json")).To(Succeed())

			Expect(shannon.output.String()).To(MatchJSON(`[{"service": ".", "layers": [{"layer": "acceptance", "files": [{
			"file": "features/cart.feature",
			"framework": "gherkin",
			"suites": [{
				"name": "Cart",
				"line": 2,
				"tags": ["@checkout"],
				"suites": [{
					"name": "Members pay less",
					"line": 5,
					"tags": ["@members"],
					"specs": [{"name": "A member pays", "line": 7}]
				}]
			}]
		}]}]}]`))
		})
	})

	Describe("with --exact", func() {
		const cartSuite = `
var _ = Describe("a cart", func() {
	for _, item := range items {
		It("holds "+item, func() {})
	}
})
`
		const listedAsWritten = ".\n  unit\n    a cart\n      \"holds \"+item\n"

		BeforeEach(func() {
			writeFile("shop/cart_test.go", ginkgoFile+cartSuite)
		})

		DescribeTable("lists the names as written, saying why, when the framework's runner",
			func(runner ...reply) {
				if len(runner) > 0 {
					installSpyTool("go")
					scriptSpyTools(GinkgoT().TempDir(), runner...)
				}

				Expect(shannon.Run("specs", "--exact")).To(Succeed())

				Expect(notices.String()).To(SatisfyAll(ContainSubstring("ginkgo"), ContainSubstring("shop"), ContainSubstring("as written")))
				Expect(shannon.output.String()).To(Equal(listedAsWritten))
			},
			Entry("is not installed"),
			Entry("fails", reply{Prefix: "test", Exit: 1}),
			Entry("reports what cannot be read", reply{Prefix: "test", OutToFileIn: "-ginkgo.json-report=", Out: "not a report"}),
		)

		DescribeTable("asks Ginkgo with the build tags a spec file needs",
			func(constraint, tags string) {
				writeFile("shop/cart_test.go", "//go:build "+constraint+"\n\n"+ginkgoFile+cartSuite)
				installSpyTool("go")
				runner := GinkgoT().TempDir()
				scriptSpyTools(runner, reply{Prefix: "test", OutToFileIn: "-ginkgo.json-report=", Out: "[]"})

				Expect(shannon.Run("specs", "--exact")).To(Succeed())

				calls, err := os.ReadFile(filepath.Join(runner, "calls"))
				Expect(err).NotTo(HaveOccurred())
				Expect(string(calls)).To(HaveSuffix(" " + tags + "\n"))
			},
			Entry("one tag", "e2e", "-tags=e2e"),
			Entry("several, leaving out one that must be absent", "slow && (e2e || !windows)", "-tags=e2e,slow"),
		)

		It("says what a runner that fails printed about why", func() {
			installSpyTool("go")
			scriptSpyTools(GinkgoT().TempDir(), reply{Prefix: "test", Exit: 1, Err: "build constraints exclude all Go files"})

			Expect(shannon.Run("specs", "--exact")).To(Succeed())

			Expect(notices.String()).To(ContainSubstring("build constraints exclude all Go files"))
		})

		It("lists the names Vitest gives its tests, keeping what only the source says of each", func() {
			writeFile("web/package.json", "{}\n")
			writeFile("web/src/cart.test.ts", `import { describe, it } from 'vitest'

it('loads', () => {})

describe('Cart', () => {
  it.each([[1, 2]])('adds %i to get %i', () => {})
  it.skip('takes a coupon', () => {})
})
`)
			installSpyTool("npx")
			scriptSpyTools(GinkgoT().TempDir(), reply{Prefix: "vitest list", Out: fmt.Sprintf(`[
				{"name": "loads", "file": %[1]q, "location": {"line": 3, "column": 1}},
				{"name": "Cart > adds 1 to get 2", "file": %[1]q, "location": {"line": 6, "column": 3}},
				{"name": "Cart > takes a coupon", "file": %[1]q, "location": {"line": 7, "column": 3}}
			]`, filepath.Join(shannon.Project, "web", "src", "cart.test.ts"))})

			Expect(shannon.Run("specs", "web", "--exact", "--verbose")).To(Succeed())

			Expect(shannon.output.String()).To(Equal(`web
  unit
    src/cart.test.ts (vitest)
      cart.test
        loads :3
      Cart
        adds 1 to get 2 :6
        takes a coupon [skipped] :7
`))
		})

		It("lists each parameter pytest runs a test with, on the line the source gives the test", func() {
			writeFile("api/pyproject.toml", "[project]\nname = \"api\"\n")
			writeFile("api/tests/test_orders.py", `import pytest


@pytest.mark.parametrize("count", [1, 2])
def test_holds(count):
    pass


class TestCancelling:
    @pytest.mark.skip
    def test_refunds(self):
        pass
`)
			installSpyTool("pytest")
			scriptSpyTools(GinkgoT().TempDir(), reply{Prefix: "--collect-only", Out: `tests/test_orders.py::test_holds[1]
tests/test_orders.py::test_holds[2]
tests/test_orders.py::TestCancelling::test_refunds

3 tests collected in 0.01s`})

			Expect(shannon.Run("specs", "api", "--exact", "--verbose")).To(Succeed())

			Expect(shannon.output.String()).To(Equal(`api
  unit
    tests/test_orders.py (pytest)
      test_orders
        test_holds[1] :5
        test_holds[2] :5
      TestCancelling
        test_refunds [skipped] :11
`))
		})

		It("lists the tests as written when what Vitest lists cannot be read", func() {
			writeFile("web/package.json", "{}\n")
			writeFile("web/cart.test.ts", "import { it } from 'vitest'\n\nit('loads', () => {})\n")
			installSpyTool("npx")
			scriptSpyTools(GinkgoT().TempDir(), reply{Prefix: "vitest list", Out: "not a list"})

			Expect(shannon.Run("specs", "web", "--exact")).To(Succeed())

			Expect(notices.String()).To(ContainSubstring("vitest"))
			Expect(shannon.output.String()).To(Equal("web\n  unit\n    cart.test\n      loads\n"))
		})

		It("asks a runner once for a folder, and leaves as written what no runner lists", func() {
			writeFile("shop/till_test.go", ginkgoFile+"\nvar _ = Describe(\"a till\", func() {\n\tIt(\"starts \"+state, func() {})\n})\n")
			writeFile("shop/refund_test.go", "package shop\n\nimport \"testing\"\n\nfunc TestRefund(t *testing.T) {}\n")
			installSpyTool("go")
			runner := GinkgoT().TempDir()
			scriptSpyTools(runner, reply{Prefix: "test", OutToFileIn: "-ginkgo.json-report=", Out: fmt.Sprintf(`[{"SpecReports": [
				{"LeafNodeType": "It", "LeafNodeText": "holds a book", "State": "passed",
					"LeafNodeLocation": {"FileName": %q, "LineNumber": 30},
					"ContainerHierarchyTexts": [], "ContainerHierarchyLabels": [], "ContainerHierarchyLocations": []},
				{"LeafNodeType": "It", "LeafNodeText": "is shared from another package", "State": "passed",
					"LeafNodeLocation": {"FileName": "/elsewhere/shared_test.go", "LineNumber": 4},
					"ContainerHierarchyTexts": [], "ContainerHierarchyLabels": [], "ContainerHierarchyLocations": []}
			]}]`, filepath.Join(shannon.Project, "shop", "cart_test.go"))})

			Expect(shannon.Run("specs", "--exact")).To(Succeed())

			calls, err := os.ReadFile(filepath.Join(runner, "calls"))
			Expect(err).NotTo(HaveOccurred())
			Expect(strings.Count(string(calls), "\n")).To(Equal(1), string(calls))
			Expect(shannon.output.String()).To(Equal(`.
  unit
    cart_test
      holds a book
    shop
      TestRefund
    a till
      "starts "+state
`))
		})

		It("lists the names Ginkgo gives its specs when it runs them", func() {
			installSpyTool("go")
			scriptSpyTools(GinkgoT().TempDir(), reply{Prefix: "test", OutToFileIn: "-ginkgo.json-report=", Out: fmt.Sprintf(`[{"SpecReports": [
				{"LeafNodeType": "BeforeSuite", "LeafNodeLocation": {"FileName": %[1]q, "LineNumber": 3}},
				{"LeafNodeType": "It", "LeafNodeText": "holds a book", "State": "passed", "LeafNodeLabels": ["slow"],
					"LeafNodeLocation": {"FileName": %[1]q, "LineNumber": 7},
					"ContainerHierarchyTexts": ["a cart"], "ContainerHierarchyLabels": [[]],
					"ContainerHierarchyLocations": [{"FileName": %[1]q, "LineNumber": 5}]},
				{"LeafNodeType": "It", "LeafNodeText": "holds a pen", "State": "pending", "LeafNodeLabels": [],
					"LeafNodeLocation": {"FileName": %[1]q, "LineNumber": 7},
					"ContainerHierarchyTexts": ["a cart"], "ContainerHierarchyLabels": [[]],
					"ContainerHierarchyLocations": [{"FileName": %[1]q, "LineNumber": 5}]}
			]}]`, filepath.Join(shannon.Project, "shop", "cart_test.go"))})

			Expect(shannon.Run("specs", "--exact", "--verbose")).To(Succeed())

			Expect(notices.String()).To(BeEmpty())
			Expect(shannon.output.String()).To(Equal(`.
  unit
    shop/cart_test.go (ginkgo)
      a cart
        holds a book :7 #slow
        holds a pen [pending] :7
`))
		})
	})

	DescribeTable("leaves out folders whose tests are not the project's own",
		func(folder string) {
			const goTest = "package %s\n\nimport \"testing\"\n\nfunc TestCart(t *testing.T) {}\n"
			writeFile(folder+"/dep_test.go", fmt.Sprintf(goTest, "dep"))
			writeFile("cart_test.go", fmt.Sprintf(goTest, "shop"))

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(shannon.output.String()).To(Equal(".\n  unit\n    shop\n      TestCart\n"))
		},
		Entry("installed packages", "web/node_modules/dep"),
		Entry("vendored packages", "vendor/dep"),
		Entry("a hidden folder", ".cache/dep"),
		Entry("build output", "dist"),
		Entry("fixtures", "test/fixtures/dep"),
		Entry("Go's test data", "shop/testdata"),
	)

	Describe("files it cannot read", func() {
		It("names a file it cannot parse and lists the rest", func() {
			writeFile("go.mod", "module example.test/shop\n")
			writeFile("broken_test.go", ginkgoFile+"\nvar _ = Describe(\n")
			writeFile("cart_test.go", `package shop_test

import . "github.com/onsi/ginkgo/v2"

var _ = Describe("a cart", func() {
	It("starts empty", func() {})
})
`)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(notices.String()).To(ContainSubstring("broken_test.go"))
			Expect(shannon.output.String()).To(ContainSubstring("starts empty"))
		})

		DescribeTable("names a Go test file it cannot read and lists the rest",
			func(unread string) {
				writeFile("broken_test.go", unread)
				writeFile("cart_test.go", "package shop\n\nimport \"testing\"\n\nfunc TestCart(t *testing.T) {}\n")

				Expect(shannon.Run("specs")).To(Succeed())

				Expect(notices.String()).To(ContainSubstring("broken_test.go"))
				Expect(shannon.output.String()).To(Equal(".\n  unit\n    shop\n      TestCart\n"))
			},
			Entry("a plain test that does not parse", "package shop\n\nfunc TestTill(\n"),
			Entry("a test that names Ginkgo without importing it",
				"package shop\n\nconst framework = \"github.com/onsi/ginkgo/v2\"\n"),
		)

		DescribeTable("names what it is not allowed to read and lists the rest",
			func(locked string) {
				if runtime.GOOS == "windows" {
					Skip("Windows does not lock a file or folder by its mode")
				}
				const goTest = "package %s\n\nimport \"testing\"\n\nfunc TestCart(t *testing.T) {}\n"
				writeFile("locked/secret_test.go", fmt.Sprintf(goTest, "secret"))
				writeFile("cart_test.go", fmt.Sprintf(goTest, "shop"))
				Expect(os.Chmod(filepath.Join(shannon.Project, locked), 0o000)).To(Succeed())
				DeferCleanup(os.Chmod, filepath.Join(shannon.Project, locked), os.FileMode(0o700))

				Expect(shannon.Run("specs")).To(Succeed())

				Expect(notices.String()).To(ContainSubstring(locked))
				Expect(shannon.output.String()).To(Equal(".\n  unit\n    shop\n      TestCart\n"))
			},
			Entry("a file", "locked/secret_test.go"),
			Entry("a folder", "locked"),
		)

		It("names a file too large to be a hand-written test and lists the rest", func() {
			const test = "describe('Cart', () => {\n  it('starts empty', () => {})\n})\n"
			writeFile("src/bundle.test.js", "// "+strings.Repeat("x", 2<<20)+"\n"+test)
			writeFile("src/cart.test.js", test)

			Expect(shannon.Run("specs", "--verbose")).To(Succeed())

			Expect(notices.String()).To(ContainSubstring("src/bundle.test.js"))
			Expect(shannon.output.String()).NotTo(ContainSubstring("bundle"))
			Expect(shannon.output.String()).To(ContainSubstring("src/cart.test.js"))
		})

		It("lists each spec once in a project whose links loop or lead nowhere", func() {
			if runtime.GOOS == "windows" {
				Skip("making a link on Windows needs a privilege CI does not have")
			}
			writeFile("shop/cart_test.go", "package shop\n\nimport \"testing\"\n\nfunc TestCart(t *testing.T) {}\n")
			Expect(os.Symlink(shannon.Project, filepath.Join(shannon.Project, "shop", "loop"))).To(Succeed())
			Expect(os.Symlink("gone_test.go", filepath.Join(shannon.Project, "shop", "lost_test.go"))).To(Succeed())

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(notices.String()).To(ContainSubstring("shop/lost_test.go"))
			Expect(shannon.output.String()).To(Equal(".\n  unit\n    shop\n      TestCart\n"))
		})

		It("names a file that is not text and lists the rest", func() {
			const test = "describe('Cart', () => {\n  it('starts empty', () => {})\n})\n"
			writeFile("src/image.test.js", "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\xff\xfe(((")
			writeFile("src/cart.test.js", test)

			Expect(shannon.Run("specs")).To(Succeed())

			Expect(notices.String()).To(ContainSubstring("src/image.test.js"))
			Expect(shannon.output.String()).To(HaveSuffix("    Cart\n      starts empty\n"))
		})
	})

	Describe("with settings of the user's own", func() {
		const check = "describe('Cart', () => {\n  it('starts empty', () => {})\n})\n"

		writeUserSettings := func(contents string) {
			Expect(os.MkdirAll(shannon.shannonPath("agent"), 0o700)).To(Succeed())
			Expect(os.WriteFile(shannon.shannonPath("agent", "specs.json"), []byte(contents), 0o600)).To(Succeed())
		}

		It("reads the files a project's settings add a framework for", func() {
			writeFile(".shannon/specs.yaml", `frameworks:
  - name: checks
    reader: treesitter
    options: {query: describe-it}
    files: ["*.check.js"]
    layer: e2e
`)
			writeFile("cart.check.js", check)

			Expect(shannon.Run("specs", "--verbose")).To(Succeed())

			Expect(notices.String()).To(BeEmpty())
			Expect(shannon.output.String()).To(Equal(`.
  e2e
    cart.check.js (checks)
      Cart
        starts empty :2
`))
		})

		It("reads the files the user's settings add a framework for", func() {
			writeUserSettings(`{"frameworks": [{"name": "checks", "reader": "treesitter", "options": {"query": "describe-it"}, "files": ["*.check.js"]}]}`)
			writeFile("cart.check.js", check)

			Expect(shannon.Run("specs", "--verbose")).To(Succeed())

			Expect(notices.String()).To(BeEmpty())
			Expect(shannon.output.String()).To(HavePrefix(".\n  unit\n    cart.check.js (checks)\n"))
		})

		It("lets a project replace a framework the user or Shannon set", func() {
			writeUserSettings(`{"frameworks": [{"name": "checks", "reader": "treesitter", "options": {"query": "describe-it"}, "files": ["*.check.js"]}]}`)
			writeFile(".shannon/specs.yaml", `frameworks:
  - name: checks
    reader: treesitter
    options: {query: describe-it}
    files: ["*.verify.js"]
  - name: jest
    reader: treesitter
    options: {query: describe-it}
    files: ["*.jest.js"]
`)
			writeFile("cart.check.js", check)
			writeFile("cart.test.js", check)

			Expect(shannon.Run("specs")).To(MatchError(ContainSubstring("no specs")))
		})

		DescribeTable("names what is wrong in a settings file and carries on without it",
			func(settings string, named ...string) {
				writeFile(".shannon/specs.yaml", settings)
				writeFile("cart.check", check)
				writeFile("src/cart.test.js", "describe('Till', () => {\n  it('starts closed', () => {})\n})\n")

				Expect(shannon.Run("specs")).To(Succeed())

				for _, each := range named {
					Expect(notices.String()).To(ContainSubstring(each))
				}
				Expect(shannon.output.String()).To(Equal(".\n  unit\n    Till\n      starts closed\n"))
			},
			Entry("a file that is not YAML", "frameworks: [\n", ".shannon/specs.yaml"),
			Entry("a pattern that does not close", "skipped: [\"{src\"]\n", ".shannon/specs.yaml"),
			Entry("a reader Shannon does not have",
				"frameworks:\n  - {name: checks, reader: mystery, files: [\"*.check\"]}\n", "checks", "mystery"),
			Entry("a query nothing defines",
				"plugins: {treesitter: {grammars: {\".check\": javascript}}}\nframeworks:\n  - {name: checks, reader: treesitter, options: {query: mystery}, files: [\"*.check\"]}\n",
				"checks", "mystery"),
			Entry("a query no grammar can read",
				"plugins: {treesitter: {grammars: {\".check\": javascript}, queries: {broken: \"(((\"}}}\nframeworks:\n  - {name: checks, reader: treesitter, options: {query: broken}, files: [\"*.check\"]}\n",
				"Settings", "checks"),
			Entry("options its reader cannot read",
				"plugins: {treesitter: {grammars: {\".check\": javascript}}}\nframeworks:\n  - {name: checks, reader: treesitter, options: {query: [describe-it]}, files: [\"*.check\"]}\n",
				"Settings", "checks"),
			Entry("plugin settings the plugin cannot read",
				"plugins: {treesitter: {grammars: [javascript]}}\n",
				".shannon/specs.yaml"),
			Entry("an exact listing by a lister Shannon does not have",
				"plugins: {treesitter: {grammars: {\".check\": javascript}}}\nframeworks:\n  - name: checks\n    reader: treesitter\n    options: {query: describe-it}\n    files: [\"*.check\"]\n    exact: {command: [checks, list], lister: mystery}\n",
				"checks", "mystery"),
			Entry("a grammar Shannon does not have",
				"plugins: {treesitter: {grammars: {\".check\": cobol}}}\nframeworks:\n  - {name: checks, reader: treesitter, options: {query: describe-it}, files: [\"*.check\"]}\n",
				"cart.check", "cobol"),
			Entry("a query written for another grammar",
				"plugins: {treesitter: {grammars: {\".check\": javascript}}}\nframeworks:\n  - {name: checks, reader: treesitter, options: {query: pytest}, files: [\"*.check\"]}\n",
				"cart.check"),
		)

		DescribeTable("applies each setting a project gives",
			func(settings, file, listed string, typed ...string) {
				writeFile(".shannon/specs.yaml", settings)
				writeFile(file, check)
				writeFile("src/cart.test.js", "describe('Till', () => {\n  it('starts closed', () => {})\n})\n")

				Expect(shannon.Run(append([]string{"specs"}, typed...)...)).To(Succeed())

				Expect(shannon.output.String()).To(Equal(listed))
			},
			Entry("a layer of its own",
				"layers:\n  - name: smoke\n    files: [\"**/smoke/**\"]\n",
				"smoke/cart.test.js", ".\n  smoke\n    Cart\n      starts empty\n", "--layer", "smoke"),
			Entry("a grammar and a query of its own",
				`plugins:
  treesitter:
    grammars: {".check": javascript}
    queries:
      only-it: |
        (call_expression
          function: (identifier) @_function
          arguments: (arguments . (_) @name)
          (#eq? @_function "it")) @spec
frameworks:
  - {name: checks, reader: treesitter, options: {query: only-it}, files: ["*.check"]}
`,
				"cart.check", ".\n  unit\n    cart\n      starts empty\n    Till\n      starts closed\n"),
			Entry("the folders to leave out",
				"skipped: [src]\n",
				"lib/cart.test.js", ".\n  unit\n    Cart\n      starts empty\n"),
			Entry("the files that mark a service",
				"manifests: [cart.test.js]\n",
				"billing/cart.test.js", "billing\n  unit\n    Cart\n      starts empty\nsrc\n  unit\n    Till\n      starts closed\n"),
			Entry("the largest file to read",
				"largestFile: 59\n",
				"lib/cart.test.js", ".\n  unit\n    Cart\n      starts empty\n"),
			Entry("the layer for specs nothing else places",
				"fallbackLayer: acceptance\n",
				"lib/cart.test.js", ".\n  acceptance\n    Cart\n      starts empty\n    Till\n      starts closed\n"),
		)
	})
})
