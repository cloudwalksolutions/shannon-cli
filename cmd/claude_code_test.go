package cmd_test

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var _ = Describe("shannon, offering Claude Code", func() {
	const offer = "Install Claude Code so Shannon can hand tasks to it? [y/N] "

	var (
		home        string
		stderr      *bytes.Buffer
		installer   *httptest.Server
		shell       string
		interactive bool
		answer      string
		patience    cmd.Patience
	)

	start := func() error {
		return cmd.Run(nil, cmd.Env{
			Patience:        patience,
			Home:            home,
			OS:              runtime.GOOS,
			Agent:           locateAgentDir(home),
			Deployment:      example,
			ClaudeInstaller: installer.URL + "/install",
			Shell:           []string{shell},
			Interactive:     interactive,
			Stdin:           strings.NewReader(answer),
			Stdout:          GinkgoWriter,
			Stderr:          stderr,
			Exec:            func(string, []string, []string) error { return nil },
		})
	}

	theInstalledClaudeCodeAnswers := func(status string) {
		bin := GinkgoT().TempDir()
		Expect(os.WriteFile(filepath.Join(bin, nameExecutable("claude")), scriptedSpy, 0o755)).To(Succeed())
		GinkgoT().Setenv("PATH", bin)
		scriptSpyTools(bin, reply{Prefix: "auth status --json", Out: status})
	}

	BeforeEach(func() {
		home, patience = GinkgoT().TempDir(), cmd.Patience{}
		installSpyAgent(home)
		installSpyCloudflared(home)
		Expect(cmd.DeclineEveryOfferBut(home, "claude")).To(Succeed())
		stderr = &bytes.Buffer{}
		interactive, answer = true, "\n"
		shell = filepath.Join(GinkgoT().TempDir(), nameExecutable("shell"))
		Expect(os.WriteFile(shell, scriptedSpy, 0o755)).To(Succeed())
		installer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			fmt.Fprint(w, "install Claude Code")
		}))
		DeferCleanup(installer.Close)
		GinkgoT().Setenv("PATH", GinkgoT().TempDir())
	})

	It("offers once to install it when it is missing, and remembers a no", func() {
		Expect(start()).To(Succeed())
		Expect(stderr.String()).To(Equal(offer))

		stderr.Reset()
		Expect(start()).To(Succeed())
		Expect(stderr.String()).To(BeEmpty())
	})

	It("runs Claude Code's own installer on a yes, and asks again next time if that did not install it", func() {
		answer = "y\n"
		ran := filepath.Join(home, "installer-runs")
		script := filepath.Join(home, "script.json")
		Expect(os.WriteFile(script, []byte(`{"Log": "`+filepath.ToSlash(ran)+`"}`), 0o600)).To(Succeed())
		GinkgoT().Setenv("SPY_SCRIPT", script)

		Expect(start()).To(Succeed())
		Expect(start()).To(Succeed())

		Expect(os.ReadFile(ran)).To(HaveLen(2 * len(filepath.Join(home, ".shannon", "installer")+"\n")))
		Expect(stderr.String()).To(Equal(offer + offer))
	})

	It("says so and starts the session all the same when Claude Code cannot be installed", func() {
		answer = "y\n"
		installer.Close()

		Expect(start()).To(Succeed())

		Expect(stderr.String()).To(ContainSubstring("Claude Code could not be installed:"))
	})

	It("says how to sign in when Claude Code is installed but signed out", func() {
		theInstalledClaudeCodeAnswers(`{"loggedIn": false}`)

		Expect(start()).To(Succeed())

		Expect(stderr.String()).To(Equal("Claude Code is signed out; run: claude auth login\n"))
	})

	It("starts the session without waiting for a Claude Code that is slow to say whether it is signed in", func() {
		bin := GinkgoT().TempDir()
		Expect(os.WriteFile(filepath.Join(bin, nameExecutable("claude")), scriptedSpy, 0o755)).To(Succeed())
		GinkgoT().Setenv("PATH", bin)
		scriptSpyTools(bin, reply{Prefix: "auth status --json", Out: `{"loggedIn": false}`, SleepMs: 5000})
		patience.Quick = 50 * time.Millisecond
		started := time.Now()

		Expect(start()).To(Succeed())

		Expect(time.Since(started)).To(BeNumerically("<", 2*time.Second))
		Expect(stderr.String()).To(BeEmpty())
	})

	DescribeTable("says nothing about a Claude Code that is installed and",
		func(status string) {
			theInstalledClaudeCodeAnswers(status)

			Expect(start()).To(Succeed())

			Expect(stderr.String()).To(BeEmpty())
		},
		Entry("signed in", `{"loggedIn": true}`),
		Entry("silent about whether it is signed in", `{}`),
	)

	It("asks nothing when nobody is at the terminal", func() {
		interactive = false

		Expect(start()).To(Succeed())

		Expect(stderr.String()).To(BeEmpty())
	})
})
