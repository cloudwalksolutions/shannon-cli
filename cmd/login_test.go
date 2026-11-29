package cmd_test

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
	"github.com/onsi/gomega/types"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

var _ = Describe("shannon login", func() {
	var (
		home     string
		bin      string
		url      string
		stdout   *bytes.Buffer
		launched bool
	)

	run := func(args ...string) error {
		return cmd.Run(args, cmd.Env{
			Home:    home,
			Shannon: url,
			Stdout:  stdout,
			Stderr:  GinkgoWriter,
			Exec: func(string, []string, []string) error {
				launched = true
				return nil
			},
		})
	}

	BeforeEach(func() {
		home = GinkgoT().TempDir()
		bin = GinkgoT().TempDir()
		launched = false
		url = "http://shannon.invalid"
		stdout = &bytes.Buffer{}
		Expect(os.WriteFile(filepath.Join(bin, "pi"), []byte("#!/bin/sh\n"), 0o755)).To(Succeed())
		GinkgoT().Setenv("PATH", bin)
	})

	When("cloudflared is not installed", func() {
		It("says to reinstall shannon, and starts nothing", func() {
			err := run("login")

			Expect(err).To(MatchError(ContainSubstring("brew reinstall --cask cloudwalksolutions/tap/shannon-cli")))
			Expect(launched).To(BeFalse())
		})
	})

	When("cloudflared is installed", func() {
		BeforeEach(func() {
			script := "#!/bin/sh\necho \"$*\" >> " + filepath.Join(bin, "calls") + "\n" +
				"[ \"$1 $2\" = \"access token\" ] && echo cf-token\nexit 0\n"
			Expect(os.WriteFile(filepath.Join(bin, "cloudflared"), []byte(script), 0o755)).To(Succeed())
		})

		It("says why Shannon refused, and keeps no session", func() {
			shannon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusForbidden)
				fmt.Fprint(w, `{"detail":"You do not have permission to access this resource."}`)
			}))
			DeferCleanup(shannon.Close)
			url = shannon.URL

			err := run("login")

			Expect(err).To(MatchError(And(
				ContainSubstring("403"),
				ContainSubstring("You do not have permission to access this resource."),
			)))
			Expect(filepath.Join(home, ".shannon", "session.json")).NotTo(BeAnExistingFile())
		})

		It("stops when the browser sign-in does not finish", func() {
			script := "#!/bin/sh\necho \"$*\" >> " + filepath.Join(bin, "calls") + "\n" +
				"[ \"$1 $2\" = \"access login\" ] && exit 1\necho cf-token\n"
			Expect(os.WriteFile(filepath.Join(bin, "cloudflared"), []byte(script), 0o755)).To(Succeed())

			Expect(run("login")).NotTo(Succeed())

			Expect(os.ReadFile(filepath.Join(bin, "calls"))).NotTo(ContainSubstring("access token"))
		})

		DescribeTable("says why it could not sign in, and keeps no session",
			func(arrange func(), reason types.GomegaMatcher) {
				arrange()

				Expect(run("login")).To(MatchError(reason))
				Expect(filepath.Join(home, ".shannon", "session.json")).NotTo(BeAnExistingFile())
			},
			Entry("when Shannon cannot be reached", func() {
				shannon := httptest.NewServer(http.NotFoundHandler())
				url = shannon.URL
				shannon.Close()
			}, ContainSubstring("connection refused")),
			Entry("when Shannon's address is not one", func() {
				url = "http://shannon\x7f"
			}, ContainSubstring("invalid")),
			Entry("when Cloudflare Access answers with its login page", func() {
				shannon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					fmt.Fprint(w, "<html>Sign in with Cloudflare Access</html>")
				}))
				DeferCleanup(shannon.Close)
				url = shannon.URL
			}, ContainSubstring("run: shannon login")),
			Entry("when home is read-only", func() {
				shannon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					fmt.Fprint(w, `{"token":"shannon-session","expires_at":4102444800,"email":"dev@example.com"}`)
				}))
				DeferCleanup(shannon.Close)
				url = shannon.URL
				Expect(os.Chmod(home, 0o500)).To(Succeed())
				DeferCleanup(os.Chmod, home, os.FileMode(0o700))
			}, ContainSubstring("permission denied")),
		)

		It("signs in to Cloudflare Access in the browser, then to Shannon as that identity", func() {
			var accessToken string
			shannon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				accessToken = r.Header.Get("cf-access-token")
				fmt.Fprint(w, `{"token":"shannon-session","expires_at":4102444800,"email":"dev@example.com"}`)
			}))
			DeferCleanup(shannon.Close)
			url = shannon.URL

			Expect(run("login")).To(Succeed())

			Expect(os.ReadFile(filepath.Join(bin, "calls"))).To(HavePrefix("access login " + url + "\n"))
			Expect(accessToken).To(Equal("cf-token"))
			Expect(stdout.String()).To(Equal("Signed in to Shannon as dev@example.com\n"))
			Expect(launched).To(BeFalse())
		})

		It("hands out the session it signed in with, without asking Shannon again", func() {
			signIns := 0
			shannon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				signIns++
				fmt.Fprintf(w, `{"token":"shannon-session-%d","expires_at":4102444800,"email":"dev@example.com"}`, signIns)
			}))
			DeferCleanup(shannon.Close)
			url = shannon.URL
			Expect(run("login")).To(Succeed())
			stdout.Reset()

			Expect(run("token")).To(Succeed())

			Expect(stdout.String()).To(Equal("shannon-session-1\n"))
		})

		It("signs in again without the browser once Shannon's session has expired", func() {
			shannon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				fmt.Fprint(w, `{"token":"renewed-session","expires_at":4102444800,"email":"dev@example.com"}`)
			}))
			DeferCleanup(shannon.Close)
			url = shannon.URL
			Expect(os.MkdirAll(filepath.Join(home, ".shannon"), 0o700)).To(Succeed())
			Expect(os.WriteFile(filepath.Join(home, ".shannon", "session.json"),
				[]byte(`{"token":"expired-session","expires_at":946684800}`), 0o600)).To(Succeed())

			Expect(run("token")).To(Succeed())

			Expect(stdout.String()).To(Equal("renewed-session\n"))
			Expect(os.ReadFile(filepath.Join(bin, "calls"))).NotTo(ContainSubstring("access login"))
		})

		When("Cloudflare Access has no session either", func() {
			BeforeEach(func() {
				script := "#!/bin/sh\n[ \"$1 $2\" = \"access token\" ] && exit 1\nexit 0\n"
				Expect(os.WriteFile(filepath.Join(bin, "cloudflared"), []byte(script), 0o755)).To(Succeed())
			})

			It("asks for shannon login, and hands out no token", func() {
				err := run("token")

				Expect(err).To(MatchError(ContainSubstring("run: shannon login")))
				Expect(stdout.String()).To(BeEmpty())
				Expect(launched).To(BeFalse())
			})
		})
	})
})
