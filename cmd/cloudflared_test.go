package cmd_test

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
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
	"github.com/onsi/gomega/types"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

type asset struct {
	data   []byte
	digest string
	url    string
	gone   bool
}

type stubRelease struct {
	tag    string
	assets map[string]asset
}

const hangingGitHub = "a GitHub that accepts the call and never answers"

func serveReleases(releases map[string]stubRelease) *httptest.Server {
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, isHanging := releases[hangingGitHub]; isHanging {
			select {
			case <-r.Context().Done():
			case <-time.After(5 * time.Second):
			}
		}
		for repository, published := range releases {
			if r.URL.Path == "/repos/"+repository+"/releases/latest" {
				listed := []map[string]string{}
				for name, a := range published.assets {
					url := a.url
					if url == "" {
						url = server.URL + "/download/" + repository + "/" + name
					}
					listed = append(listed, map[string]string{"name": name, "digest": a.digest, "browser_download_url": url})
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"tag_name": published.tag, "assets": listed})
				return
			}
			if a, ok := published.assets[strings.TrimPrefix(r.URL.Path, "/download/"+repository+"/")]; ok && !a.gone {
				_, _ = w.Write(a.data)
				return
			}
		}
		http.NotFound(w, r)
	}))
	DeferCleanup(server.Close)
	return server
}

func serveRelease(assets map[string]asset) *httptest.Server {
	return serveReleases(map[string]stubRelease{"cloudflare/cloudflared": {assets: assets}})
}

func computeDigest(data []byte) string {
	sum := sha256.Sum256(data)
	return "sha256:" + hex.EncodeToString(sum[:])
}

func packTgz(name string, data []byte) []byte {
	var packed bytes.Buffer
	zipped := gzip.NewWriter(&packed)
	archive := tar.NewWriter(zipped)
	Expect(archive.WriteHeader(&tar.Header{Name: name, Mode: 0o755, Size: int64(len(data))})).To(Succeed())
	_, err := archive.Write(data)
	Expect(err).NotTo(HaveOccurred())
	Expect(archive.Close()).To(Succeed())
	Expect(zipped.Close()).To(Succeed())
	return packed.Bytes()
}

var _ = Describe("shannon, before cloudflared is installed", func() {
	var (
		home     string
		bin      string
		shannon  *httptest.Server
		releases *httptest.Server
		timeouts cmd.Timeouts
	)

	run := func(goos, goarch string, args ...string) error {
		return cmd.Run(args, cmd.Env{
			Timeouts:   timeouts,
			Home:       home,
			OS:         goos,
			Agent:      locateAgentDir(home),
			Arch:       goarch,
			Releases:   releases.URL,
			Deployment: buildDeployment(shannon.URL),
			Stdout:     GinkgoWriter,
			Stderr:     GinkgoWriter,
			Exec:       func(string, []string, []string) error { return nil },
		})
	}

	locateInstalled := func(goos string) string {
		name := "cloudflared"
		if goos == "windows" {
			name += ".exe"
		}
		return filepath.Join(home, ".shannon", "bin", name)
	}

	BeforeEach(func() {
		home, timeouts = GinkgoT().TempDir(), cmd.Timeouts{}
		bin = GinkgoT().TempDir()
		installSpyAgent(home)
		scriptSpyTools(bin, reply{Prefix: "access token", Out: "cf-token"})
		shannon = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprint(w, `{"token":"shannon-session","expires_at":4102444800,"email":"dev@example.com"}`)
		}))
		DeferCleanup(shannon.Close)
	})

	It("installs it on login, then signs in with it", func() {
		name := "cloudflared-" + runtime.GOOS + "-" + runtime.GOARCH
		data := spyBinary
		switch runtime.GOOS {
		case "darwin":
			name, data = name+".tgz", packTgz("cloudflared", spyBinary)
		case "windows":
			name = "cloudflared-windows-amd64.exe"
		}
		releases = serveRelease(map[string]asset{name: {data: data, digest: computeDigest(data)}})

		Expect(run(runtime.GOOS, runtime.GOARCH, "login")).To(Succeed())

		Expect(os.ReadFile(filepath.Join(bin, "calls"))).To(HavePrefix("access login " + shannon.URL + "\n"))
	})

	DescribeTable("installs the release built for each machine",
		func(goos, goarch, name string, pack func([]byte) []byte) {
			releases = serveRelease(map[string]asset{
				name:                      {data: pack(spyBinary), digest: computeDigest(pack(spyBinary))},
				"cloudflared-plan9-amd64": {data: []byte("wrong machine"), digest: computeDigest([]byte("wrong machine"))},
			})
			installSpyAgentFor(home, goos)

			Expect(run(goos, goarch)).To(Succeed())

			Expect(os.ReadFile(locateInstalled(goos))).To(Equal(spyBinary))
		},
		Entry("macOS, from its archive", "darwin", runtime.GOARCH, "cloudflared-darwin-"+runtime.GOARCH+".tgz",
			func(data []byte) []byte { return packTgz("cloudflared", data) }),
		Entry("Linux", "linux", "arm64", "cloudflared-linux-arm64", func(data []byte) []byte { return data }),
		Entry("Windows on arm64, which runs the amd64 build", "windows", "arm64", "cloudflared-windows-amd64.exe",
			func(data []byte) []byte { return data }),
	)

	It("does not download it again once it is installed", func() {
		releases = serveRelease(map[string]asset{})
		Expect(os.MkdirAll(filepath.Dir(locateInstalled(runtime.GOOS)), 0o700)).To(Succeed())
		Expect(os.WriteFile(locateInstalled(runtime.GOOS), spyBinary, 0o755)).To(Succeed())

		Expect(run(runtime.GOOS, runtime.GOARCH, "login")).To(Succeed())
	})

	It("gives up on a GitHub that accepts the call and never answers, instead of waiting on it", func() {
		releases = serveReleases(map[string]stubRelease{hangingGitHub: {}})
		timeouts.Download = 100 * time.Millisecond
		installSpyAgentFor(home, "darwin")
		started := time.Now()

		Expect(run("darwin", "arm64")).To(MatchError(ContainSubstring("finding the latest cloudflared")))

		Expect(time.Since(started)).To(BeNumerically("<", 2*time.Second))
	})

	DescribeTable("says why it could not install cloudflared, and neither starts nor signs in",
		func(arrange func(), reason types.GomegaMatcher) {
			installSpyAgentFor(home, "darwin")
			arrange()

			Expect(run("darwin", "arm64")).To(MatchError(reason))
			Expect(run("darwin", "arm64", "login")).To(MatchError(reason))
			_, err := os.ReadFile(locateInstalled("darwin"))
			Expect(err).To(HaveOccurred())
		},
		Entry("when GitHub cannot be reached", func() {
			releases = serveRelease(nil)
			releases.Close()
		}, ContainSubstring("cloudflared")),
		Entry("when the release has no build for this machine", func() {
			releases = serveRelease(map[string]asset{})
		}, ContainSubstring("no cloudflared for darwin/arm64")),
		Entry("when the download cannot be fetched", func() {
			gone := httptest.NewServer(http.NotFoundHandler())
			gone.Close()
			releases = serveRelease(map[string]asset{"cloudflared-darwin-arm64.tgz": {url: gone.URL + "/cloudflared"}})
		}, ContainSubstring("cloudflared")),
		Entry("when the download's address is not one", func() {
			releases = serveRelease(map[string]asset{"cloudflared-darwin-arm64.tgz": {url: "http://github\x7f/cloudflared"}})
		}, ContainSubstring("invalid")),
		Entry("when the download does not match its checksum", func() {
			packed := packTgz("cloudflared", spyBinary)
			releases = serveRelease(map[string]asset{"cloudflared-darwin-arm64.tgz": {data: packed, digest: computeDigest([]byte("other"))}})
		}, ContainSubstring("checksum")),
		Entry("when the macOS archive is damaged", func() {
			damaged := []byte("not an archive")
			releases = serveRelease(map[string]asset{"cloudflared-darwin-arm64.tgz": {data: damaged, digest: computeDigest(damaged)}})
		}, ContainSubstring("gzip")),
		Entry("when the macOS archive holds nothing", func() {
			var empty bytes.Buffer
			zipped := gzip.NewWriter(&empty)
			Expect(zipped.Close()).To(Succeed())
			releases = serveRelease(map[string]asset{"cloudflared-darwin-arm64.tgz": {data: empty.Bytes(), digest: computeDigest(empty.Bytes())}})
		}, ContainSubstring("the archive has no cloudflared")),
		Entry("when a file sits where its tools belong", func() {
			packed := packTgz("cloudflared", spyBinary)
			releases = serveRelease(map[string]asset{"cloudflared-darwin-arm64.tgz": {data: packed, digest: computeDigest(packed)}})
			Expect(os.MkdirAll(filepath.Join(home, ".shannon"), 0o700)).To(Succeed())
			Expect(os.WriteFile(filepath.Join(home, ".shannon", "bin"), nil, 0o600)).To(Succeed())
		}, ContainSubstring("bin")),
	)
})
