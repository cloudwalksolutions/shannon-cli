package cmd_test

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"runtime"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

func readPinnedAgentVersion() string {
	data, err := os.ReadFile(filepath.Join("..", "package.json"))
	Expect(err).NotTo(HaveOccurred())
	var manifest struct {
		DevDependencies map[string]string `json:"devDependencies"`
		Dependencies    map[string]string `json:"dependencies"`
	}
	Expect(json.Unmarshal(data, &manifest)).To(Succeed())
	pinned := manifest.DevDependencies["@earendil-works/pi-coding-agent"] + manifest.Dependencies["@earendil-works/pi-coding-agent"]
	Expect(pinned).NotTo(BeEmpty())
	return pinned
}

var _ = Describe("shannon, with an agent already installed", func() {
	var (
		home     string
		agent    string
		launched *launch
		stderr   *bytes.Buffer
	)

	locateLauncher := func() string {
		return filepath.Join(agent, "bin", nameExecutable("pi"))
	}

	scriptAgent := func(replies ...map[string]any) {
		script, err := json.Marshal(map[string]any{"Log": filepath.Join(home, "agent-runs"), "Replies": replies})
		Expect(err).NotTo(HaveOccurred())
		Expect(os.WriteFile(locateLauncher()+".json", script, 0o600)).To(Succeed())
	}

	installVersion := func(version string) {
		folder := filepath.Join(agent, "install")
		Expect(os.MkdirAll(folder, 0o700)).To(Succeed())
		Expect(os.WriteFile(filepath.Join(folder, "current-version"), []byte(version+"\n"), 0o600)).To(Succeed())
	}

	readAgentRuns := func() string {
		runs, _ := os.ReadFile(filepath.Join(home, "agent-runs"))
		return string(runs)
	}

	run := func() error {
		return cmd.Run(nil, cmd.Env{
			Home:        home,
			OS:          runtime.GOOS,
			Agent:       agent,
			Shell:       []string{"sh"},
			Interactive: true,
			Deployment:  exampleDeployment,
			Stdin:       bytes.NewReader(nil),
			Stdout:      GinkgoWriter,
			Stderr:      io.MultiWriter(GinkgoWriter, stderr),
			Notify:      func(chan<- os.Signal, ...os.Signal) {},
			Exec: func(argv0 string, argv, env []string) error {
				launched = &launch{argv0, argv, env}
				return nil
			},
		})
	}

	BeforeEach(func() {
		home, launched, stderr = GinkgoT().TempDir(), nil, &bytes.Buffer{}
		agent = filepath.Join(home, ".pi", "agent")
		installSpyCloudflared(home)
		Expect(os.MkdirAll(filepath.Dir(locateLauncher()), 0o700)).To(Succeed())
		Expect(os.WriteFile(locateLauncher(), spyBinary, 0o755)).To(Succeed())
		GinkgoT().Setenv("SPY_SCRIPT", "")
	})

	It("updates an agent older than the one Shannon is built for, says so, then starts it", func() {
		installVersion("0.80.0")
		scriptAgent(map[string]any{"Prefix": "update", "Out": "Updated"})

		Expect(run()).To(Succeed())

		Expect(readAgentRuns()).To(Equal("update --self\n"))
		Expect(stderr.String()).To(ContainSubstring("Updating Shannon's agent from 0.80.0 to " + readPinnedAgentVersion() + " or newer"))
		Expect(launched).NotTo(BeNil())
	})

	It("says how updating an old agent failed, with what the update printed, and starts nothing", func() {
		installVersion("0.80.0")
		scriptAgent(map[string]any{"Prefix": "update", "Out": "npm: registry unreachable", "Exit": 1})

		Expect(run()).To(MatchError(SatisfyAll(
			ContainSubstring("pi update --self"),
			ContainSubstring("npm: registry unreachable"),
		)))
		Expect(launched).To(BeNil())
	})

	DescribeTable("starts the agent without updating it",
		func(arrange func()) {
			arrange()
			scriptAgent(map[string]any{"Prefix": "update", "Out": "Updated"})

			Expect(run()).To(Succeed())

			Expect(readAgentRuns()).To(BeEmpty())
			Expect(launched).NotTo(BeNil())
		},
		Entry("when it is the one Shannon is built for", func() { installVersion(readPinnedAgentVersion()) }),
		Entry("when it is newer", func() { installVersion("99.0.0") }),
		Entry("when its install does not say which version it is", func() {}),
		Entry("when what its install says is not a version", func() { installVersion("main") }),
		Entry("when a part of its version is not a number", func() { installVersion("0.80.x") }),
	)
})
