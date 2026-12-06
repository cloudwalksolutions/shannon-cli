package cmd_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
	"github.com/onsi/gomega/types"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var _ = Describe("shannon, before its agent is installed", func() {
	var (
		home        string
		agent       string
		shell       string
		installer   *httptest.Server
		fetched     int
		interactive bool
		missing     bool
		launched    *launch
	)

	launcher := func() string {
		if runtime.GOOS == "windows" {
			return filepath.Join(agent, "bin", "pi.cmd")
		}
		return filepath.Join(agent, "bin", "pi")
	}

	run := func() error {
		return cmd.Run(nil, cmd.Env{
			Home:           home,
			OS:             runtime.GOOS,
			Agent:          agent,
			AgentInstaller: installer.URL + "/install",
			Shell:          []string{shell},
			Interactive:    interactive,
			Deployment:     example,
			Stdin:          bytes.NewReader(nil),
			Stdout:         GinkgoWriter,
			Stderr:         GinkgoWriter,
			Exec: func(argv0 string, argv, env []string) error {
				launched = &launch{argv0, argv, env}
				return nil
			},
		})
	}

	answerInstall := func(installs string, exit int) {
		script, _ := json.Marshal(map[string]any{
			"Log":     filepath.Join(home, "installer-runs"),
			"LogEnv":  "PI_CODING_AGENT_DIR",
			"Replies": []map[string]any{{"Prefix": "", "Install": installs, "Exit": exit}},
		})
		path := filepath.Join(home, "script.json")
		Expect(os.WriteFile(path, script, 0o600)).To(Succeed())
		GinkgoT().Setenv("SPY_SCRIPT", path)
	}

	BeforeEach(func() {
		home = GinkgoT().TempDir()
		agent = filepath.Join(home, ".pi", "agent")
		shell = filepath.Join(GinkgoT().TempDir(), nameExecutable("shell"))
		Expect(os.WriteFile(shell, scriptedSpy, 0o755)).To(Succeed())
		installSpyCloudflared(home)
		fetched, interactive, missing, launched = 0, true, false, nil
		installer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fetched++
			if missing {
				http.NotFound(w, r)
				return
			}
			fmt.Fprint(w, "install the agent")
		}))
		DeferCleanup(installer.Close)
		GinkgoT().Setenv("PI_CODING_AGENT_DIR", filepath.Join(home, ".shannon", "agent"))
	})

	It("installs it with its own installer, in the terminal, for this user, then starts it", func() {
		answerInstall(launcher(), 0)

		Expect(run()).To(Succeed())

		Expect(os.ReadFile(filepath.Join(home, "installer-runs"))).To(HaveSuffix(" PI_CODING_AGENT_DIR=\n"))
		Expect(launched).NotTo(BeNil())
		Expect(launched.argv0).To(Equal(launcher()))
	})

	It("does not install it again once it is installed", func() {
		Expect(os.MkdirAll(filepath.Dir(launcher()), 0o700)).To(Succeed())
		Expect(os.WriteFile(launcher(), scriptedSpy, 0o755)).To(Succeed())

		Expect(run()).To(Succeed())

		Expect(fetched).To(BeZero())
		Expect(launched).NotTo(BeNil())
	})

	DescribeTable("says why it could not install it, and starts nothing",
		func(arrange func(), reason types.GomegaMatcher) {
			arrange()

			Expect(run()).To(MatchError(reason))
			Expect(launched).To(BeNil())
		},
		Entry("when nobody is at the terminal to finish setting up", func() {
			interactive = false
		}, ContainSubstring("run shannon in a terminal once to finish setting up")),
		Entry("when its installer cannot be fetched", func() {
			installer.Close()
		}, ContainSubstring("/install")),
		Entry("when its installer is not there", func() {
			missing = true
		}, ContainSubstring("404")),
		Entry("when a directory sits where its installer is saved", func() {
			Expect(os.MkdirAll(filepath.Join(home, ".shannon", "installer"), 0o700)).To(Succeed())
		}, ContainSubstring("installer")),
		Entry("when its installer fails", func() {
			answerInstall(launcher(), 1)
		}, ContainSubstring("exit status 1")),
		Entry("when its installer finishes without installing it", func() {
			answerInstall(filepath.Join(home, "elsewhere"), 0)
		}, ContainSubstring("the agent's installer finished without installing it")),
	)
})
