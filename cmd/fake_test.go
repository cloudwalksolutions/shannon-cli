package cmd_test

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
)

type reply struct {
	Prefix string
	Out    string
	Exit   int
}

var fake []byte

var _ = BeforeSuite(func() {
	built := filepath.Join(GinkgoT().TempDir(), nameExecutable("fake"))
	build := exec.Command("go", "build", "-o", built, "./testdata/fake")
	build.Stdout, build.Stderr = GinkgoWriter, GinkgoWriter
	Expect(build.Run()).To(Succeed())
	var err error
	fake, err = os.ReadFile(built)
	Expect(err).NotTo(HaveOccurred())
})

func nameExecutable(name string) string {
	if runtime.GOOS == "windows" {
		return name + ".exe"
	}
	return name
}

func locateAgentDir(home string) string {
	return filepath.Join(home, ".pi", "agent")
}

func installFakeAgent(home string) string {
	return installFakeAgentFor(home, runtime.GOOS)
}

func installFakeAgentFor(home, goos string) string {
	launcher := filepath.Join(locateAgentDir(home), "bin", "pi")
	if goos == "windows" {
		launcher += ".cmd"
	}
	Expect(os.MkdirAll(filepath.Dir(launcher), 0o700)).To(Succeed())
	Expect(os.WriteFile(launcher, fake, 0o755)).To(Succeed())
	return launcher
}

func installFakeTool(name string) {
	bin := GinkgoT().TempDir()
	Expect(os.WriteFile(filepath.Join(bin, nameExecutable(name)), fake, 0o755)).To(Succeed())
	GinkgoT().Setenv("PATH", bin)
}

func installFakeCloudflared(home string) {
	installFakeCloudflaredFor(home, runtime.GOOS)
}

func installFakeCloudflaredFor(home, goos string) {
	name := "cloudflared"
	if goos == "windows" {
		name += ".exe"
	}
	bin := filepath.Join(home, ".shannon", "bin")
	Expect(os.MkdirAll(bin, 0o700)).To(Succeed())
	Expect(os.WriteFile(filepath.Join(bin, name), fake, 0o755)).To(Succeed())
}

func scriptFakeTools(bin string, replies ...reply) {
	script, _ := json.Marshal(map[string]any{"Log": filepath.Join(bin, "calls"), "Replies": replies})
	path := filepath.Join(bin, "script.json")
	Expect(os.WriteFile(path, script, 0o600)).To(Succeed())
	GinkgoT().Setenv("FAKE_SCRIPT", path)
}
