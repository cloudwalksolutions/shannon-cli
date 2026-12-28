package cmd_test

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
)

var _ = Describe("shannon skills", func() {
	var shannon *machine

	BeforeEach(func() {
		shannon = newMachine()
	})

	DescribeTable("refuses anything but install, naming it",
		func(typed ...string) {
			Expect(shannon.Run(typed...)).To(MatchError(ContainSubstring("shannon skills install")))
		},
		Entry("nothing after skills", "skills"),
		Entry("another word", "skills", "remove"),
		Entry("a word after install", "skills", "install", "everything"),
	)

	It("says so when it cannot write a skill, naming where", func() {
		Expect(os.WriteFile(filepath.Join(shannon.Home, ".agents"), nil, 0o600)).To(Succeed())

		Expect(shannon.Run("skills", "install")).To(MatchError(ContainSubstring(".agents")))
	})

	Describe("install", func() {
		const skill = "shannon-specs/SKILL.md"

		locate := func(agentHome string, name ...string) string {
			return filepath.Join(append([]string{shannon.Home, agentHome, "skills"}, name...)...)
		}

		readShipped := func() []byte {
			shipped, err := os.ReadFile(filepath.Join("skills", filepath.FromSlash(skill)))
			Expect(err).NotTo(HaveOccurred())
			return shipped
		}

		It("installs for agents that read ~/.agents, leaving alone a Claude Code that is not there", func() {
			Expect(shannon.Run("skills", "install")).To(Succeed())

			Expect(os.ReadFile(locate(".agents", skill))).To(Equal(readShipped()))
			Expect(filepath.Join(shannon.Home, ".claude")).NotTo(BeADirectory())
			Expect(shannon.output.String()).To(ContainSubstring(locate(".agents", "shannon-specs")))
		})

		It("installs for Claude Code too when it is there", func() {
			Expect(os.Mkdir(filepath.Join(shannon.Home, ".claude"), 0o700)).To(Succeed())

			Expect(shannon.Run("skills", "install")).To(Succeed())

			Expect(os.ReadFile(locate(".claude", skill))).To(Equal(readShipped()))
			Expect(os.ReadFile(locate(".agents", skill))).To(Equal(readShipped()))
		})

		It("replaces an older copy whole, keeping the user's other skills", func() {
			for _, older := range []string{skill, "shannon-specs/retired.md", "mine/SKILL.md"} {
				Expect(os.MkdirAll(filepath.Dir(locate(".agents", older)), 0o700)).To(Succeed())
				Expect(os.WriteFile(locate(".agents", older), []byte("older"), 0o600)).To(Succeed())
			}

			Expect(shannon.Run("skills", "install")).To(Succeed())

			Expect(os.ReadFile(locate(".agents", skill))).To(Equal(readShipped()))
			Expect(locate(".agents", "shannon-specs/retired.md")).NotTo(BeAnExistingFile())
			Expect(os.ReadFile(locate(".agents", "mine/SKILL.md"))).To(Equal([]byte("older")))
		})
	})

	It("ships a skill whose every shannon specs command works", func() {
		written, err := os.ReadFile("skills/shannon-specs/SKILL.md")
		Expect(err).NotTo(HaveOccurred())
		commands := regexp.MustCompile(`(?m)^shannon specs.*$`).FindAllString(string(written), -1)
		Expect(commands).NotTo(BeEmpty())
		shannon.Project = GinkgoT().TempDir()
		for _, file := range []string{"cart_test.go", "e2e/cart_test.go", "services/billing/cart_test.go"} {
			test := filepath.Join(shannon.Project, file)
			Expect(os.MkdirAll(filepath.Dir(test), 0o700)).To(Succeed())
			Expect(os.WriteFile(test, []byte("package shop\n\nimport \"testing\"\n\nfunc TestCart(t *testing.T) {}\n"), 0o600)).To(Succeed())
		}

		for _, command := range commands {
			Expect(shannon.Run(strings.Fields(command)[1:]...)).To(Succeed(), command)
		}
	})
})
