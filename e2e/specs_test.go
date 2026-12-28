//go:build e2e

package e2e_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
)

var stackProject = map[string]string{
	"go.mod": "module example.test/shop\n",
	"internal/charge/charge_test.go": `package charge_test

import . "github.com/onsi/ginkgo/v2"

var _ = Describe("Charging a card", func() {
	When("the card is expired", func() {
		It("declines the charge", func() {})
		PIt("says why", func() {})
	})
})
`,
	"internal/charge/refund_test.go": `package charge

import "testing"

func TestRefund(t *testing.T) {
	for _, each := range []struct{ name string }{
		{name: "refuses a negative amount"},
		{name: "refunds in full"},
	} {
		t.Run(each.name, func(t *testing.T) {})
	}
}
`,
	"features/checkout.feature": `Feature: Checkout

  Scenario: Paying with a saved card
    Given a saved card
    When the customer pays
    Then the order is placed
`,
	"api/pyproject.toml": "[project]\nname = \"api\"\n",
	"api/tests/test_orders.py": `import pytest


def test_lists_orders():
    pass


class TestCancelling:
    @pytest.mark.skip
    def test_refunds_the_customer(self):
        pass
`,
	"web/package.json": "{}\n",
	"web/src/Cart.test.tsx": `import { render } from '@testing-library/react'

describe('Cart', () => {
  it('starts empty', () => {
    render(<Cart items={[]} />)
  })
})
`,
	"web/src/total.test.ts": `import { describe, it } from 'vitest'

describe('Total', () => {
  it.todo('adds tax')
})
`,
	"web/cypress/e2e/checkout.cy.ts": `describe('Checkout', () => {
  it('pays with a saved card', () => {
    cy.visit('/checkout')
  })
})
`,
}

var _ = Describe("shannon specs", func() {
	var (
		home, project string
		goCaches      []string
	)

	runShannon := func(typed ...string) string {
		shannon := exec.Command(filepath.Join(shannonBin, nameExecutable("shannon")), typed...)
		shannon.Dir = project
		shannon.Env = append(os.Environ(), "HOME="+home, "USERPROFILE="+home, "GOMODCACHE="+goCaches[0], "GOCACHE="+goCaches[1])
		shannon.Stderr = GinkgoWriter
		printed, err := shannon.Output()
		Expect(err).NotTo(HaveOccurred())
		return string(printed)
	}

	BeforeEach(func() {
		home, project = GinkgoT().TempDir(), GinkgoT().TempDir()
		printed, err := exec.Command("go", "env", "GOMODCACHE", "GOCACHE").Output()
		Expect(err).NotTo(HaveOccurred())
		goCaches = strings.Fields(string(printed))
		for file, contents := range stackProject {
			Expect(os.MkdirAll(filepath.Dir(filepath.Join(project, file)), 0o700)).To(Succeed())
			Expect(os.WriteFile(filepath.Join(project, file), []byte(contents), 0o600)).To(Succeed())
		}
	})

	It("lists what a project of every supported framework requires, by service and layer", func() {
		Expect(runShannon("specs")).To(Equal(`.
  unit
    Charging a card
      when the card is expired
        declines the charge
        says why [pending]
    charge
      TestRefund
        refuses a negative amount
        refunds in full
  acceptance
    Checkout
      Paying with a saved card
api
  unit
    test_orders
      test_lists_orders
    TestCancelling
      test_refunds_the_customer [skipped]
web
  unit
    Cart
      starts empty
    Total
      adds tax [pending]
  e2e
    Checkout
      pays with a saved card
`))
	})

	It("lists the names Ginkgo gives specs made in a loop, with --exact", func() {
		shannonModule, err := os.ReadFile("../go.mod")
		Expect(err).NotTo(HaveOccurred())
		_, requirements, _ := strings.Cut(string(shannonModule), "\n")
		checksums, err := os.ReadFile("../go.sum")
		Expect(err).NotTo(HaveOccurred())
		project = GinkgoT().TempDir()
		for file, contents := range map[string]string{
			"go.mod": "module example.test/shop\n" + requirements,
			"go.sum": string(checksums),
			"cart_test.go": `package shop_test

import (
	"testing"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
)

func TestShop(t *testing.T) {
	RegisterFailHandler(Fail)
	RunSpecs(t, "shop")
}

var _ = Describe("a cart", func() {
	for _, item := range []string{"a book", "a pen"} {
		It("holds "+item, func() {})
	}
})
`,
		} {
			Expect(os.WriteFile(filepath.Join(project, file), []byte(contents), 0o600)).To(Succeed())
		}

		Expect(runShannon("specs", "--exact")).To(Equal(`.
  unit
    a cart
      holds a book
      holds a pen
`))
	})

	It("installs its skill where other agents find it", func() {
		Expect(runShannon("skills", "install")).To(ContainSubstring("shannon-specs"))

		Expect(filepath.Join(home, ".agents", "skills", "shannon-specs", "SKILL.md")).To(BeARegularFile())
	})
})
