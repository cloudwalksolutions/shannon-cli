package cmd_test

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"time"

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
		timeouts cmd.Timeouts
	)

	run := func(args ...string) error {
		return cmd.Run(args, cmd.Env{
			Timeouts:   timeouts,
			Home:       home,
			OS:         runtime.GOOS,
			Deployment: buildDeployment(url),
			Stdout:     stdout,
			Stderr:     GinkgoWriter,
			Exec: func(string, []string, []string) error {
				launched = true
				return nil
			},
		})
	}

	BeforeEach(func() {
		home, timeouts = GinkgoT().TempDir(), cmd.Timeouts{}
		launched = false
		url = "http://shannon.invalid"
		stdout = &bytes.Buffer{}
	})

	When("cloudflared is installed", func() {
		BeforeEach(func() {
			bin = GinkgoT().TempDir()
			installSpyCloudflared(home)
			scriptSpyTools(bin, reply{Prefix: "access token", Out: "cf-token"})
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
			scriptSpyTools(bin, reply{Prefix: "access login", Exit: 1}, reply{Prefix: "access token", Out: "cf-token"})

			Expect(run("login")).To(MatchError(ContainSubstring("signing in to Cloudflare Access did not finish")))

			Expect(os.ReadFile(filepath.Join(bin, "calls"))).NotTo(ContainSubstring("access token"))
		})

		DescribeTable("says why it could not sign in, and keeps no session",
			func(arrange func(), reason types.GomegaMatcher) {
				arrange()

				Expect(run("login")).To(MatchError(reason))
				_, err := os.ReadFile(filepath.Join(home, ".shannon", "session.json"))
				Expect(err).To(HaveOccurred())
			},
			Entry("when Shannon cannot be reached", func() {
				shannon := httptest.NewServer(http.NotFoundHandler())
				url = shannon.URL
				shannon.Close()
			}, ContainSubstring("/api/v1/auths/signin")),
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
			Entry("when Shannon answers yes but gives no token", func() {
				shannon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					fmt.Fprint(w, `{"detail": "ok", "token": ""}`)
				}))
				DeferCleanup(shannon.Close)
				url = shannon.URL
			}, ContainSubstring("run: shannon login")),
			Entry("when a directory sits where its session belongs", func() {
				shannon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					fmt.Fprint(w, `{"token":"shannon-session","expires_at":4102444800,"email":"dev@example.com"}`)
				}))
				DeferCleanup(shannon.Close)
				url = shannon.URL
				Expect(os.MkdirAll(filepath.Join(home, ".shannon", "session.json"), 0o700)).To(Succeed())
			}, ContainSubstring("session.json")),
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

		DescribeTable("signs in again without the browser, and keeps the new session to the user alone, when the one it holds",
			func(held string) {
				shannon := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					fmt.Fprint(w, `{"token":"renewed-session","expires_at":4102444800,"email":"dev@example.com"}`)
				}))
				DeferCleanup(shannon.Close)
				url = shannon.URL
				session := filepath.Join(home, ".shannon", "session.json")
				Expect(os.MkdirAll(filepath.Dir(session), 0o700)).To(Succeed())
				Expect(os.WriteFile(session, []byte(held), 0o644)).To(Succeed())

				Expect(run("token")).To(Succeed())

				Expect(stdout.String()).To(Equal("renewed-session\n"))
				Expect(os.ReadFile(filepath.Join(bin, "calls"))).NotTo(ContainSubstring("access login"))
				kept, err := os.Stat(session)
				Expect(err).NotTo(HaveOccurred())
				if runtime.GOOS != "windows" {
					Expect(kept.Mode().Perm()).To(Equal(os.FileMode(0o600)))
				}
			},
			Entry("has expired", `{"token":"expired-session","expires_at":946684800}`),
			Entry("has a date still to come but no token", `{"expires_at":4102444800}`),
			Entry("was cut short", `{"token":"half`),
			Entry("is empty", ``),
		)

		DescribeTable("gives up, hands out no token and says who did not answer, when",
			func(arrange func(), wantError string) {
				arrange()
				timeouts.Download = 400 * time.Millisecond
				started := time.Now()

				Expect(run("token")).To(MatchError(ContainSubstring(wantError)))

				Expect(time.Since(started)).To(BeNumerically("<", 4*time.Second))
				Expect(stdout.String()).To(BeEmpty())
			},
			Entry("Shannon accepts the sign-in and never answers", func() {
				unblock := make(chan struct{})
				shannon := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
					select {
					case <-unblock:
					case <-time.After(5 * time.Second):
					}
				}))
				DeferCleanup(shannon.Close)
				DeferCleanup(func() { close(unblock) })
				url = shannon.URL
			}, "/api/v1/auths/signin"),
			Entry("cloudflared never says who the user is", func() {
				scriptSpyTools(bin, reply{Prefix: "access token", Out: "cf-token", SleepMs: 5000})
			}, "cloudflared did not answer"),
		)

		When("Cloudflare Access has no session either", func() {
			BeforeEach(func() {
				scriptSpyTools(bin, reply{Prefix: "access token", Exit: 1})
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
