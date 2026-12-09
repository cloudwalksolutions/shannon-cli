package cmd_test

import (
	"bytes"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var _ = Describe("shannon, on a machine without tars", func() {
	const suggestion = "Set up the rest of your machine with tars: curl -fsSL https://tars.example.test | sh\n"

	var (
		home       string
		goos       string
		stderr     *bytes.Buffer
		deployment cmd.Deployment
	)

	start := func() error {
		installSpyAgentFor(home, goos)
		installSpyCloudflaredFor(home, goos)
		return cmd.Run(nil, cmd.Env{
			Home:       home,
			OS:         goos,
			Agent:      locateAgentDir(home),
			Deployment: deployment,
			Stderr:     stderr,
			Exec:       func(string, []string, []string) error { return nil },
		})
	}

	BeforeEach(func() {
		home = GinkgoT().TempDir()
		goos = "linux"
		stderr = &bytes.Buffer{}
		deployment = exampleDeployment
		deployment.TarsInstallCommand = "curl -fsSL https://tars.example.test | sh"
		GinkgoT().Setenv("PATH", GinkgoT().TempDir())
	})

	It("suggests tars on the first start, and only then", func() {
		Expect(start()).To(Succeed())
		Expect(stderr.String()).To(Equal(suggestion))

		stderr.Reset()
		Expect(start()).To(Succeed())
		Expect(stderr.String()).To(BeEmpty())
	})

	DescribeTable("suggests nothing",
		func(arrange func()) {
			arrange()

			Expect(start()).To(Succeed())

			Expect(stderr.String()).To(BeEmpty())
		},
		Entry("when tars is installed", func() { installSpyTool("tars") }),
		Entry("on Windows, where tars doesn't run", func() { goos = "windows" }),
		Entry("when the deployment has no tars to offer", func() { deployment.TarsInstallCommand = "" }),
	)
})
