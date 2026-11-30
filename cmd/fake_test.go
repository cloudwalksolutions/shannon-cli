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

func installFakeTools(names ...string) string {
	bin := GinkgoT().TempDir()
	for _, name := range names {
		Expect(os.WriteFile(filepath.Join(bin, nameExecutable(name)), fake, 0o755)).To(Succeed())
	}
	GinkgoT().Setenv("PATH", bin)
	return bin
}

func installFakeCloudflared(home string) {
	bin := filepath.Join(home, ".shannon", "bin")
	Expect(os.MkdirAll(bin, 0o700)).To(Succeed())
	Expect(os.WriteFile(filepath.Join(bin, nameExecutable("cloudflared")), fake, 0o755)).To(Succeed())
}

func scriptFakeTools(bin string, replies ...reply) {
	script, _ := json.Marshal(map[string]any{"Log": filepath.Join(bin, "calls"), "Replies": replies})
	path := filepath.Join(bin, "script.json")
	Expect(os.WriteFile(path, script, 0o600)).To(Succeed())
	GinkgoT().Setenv("FAKE_SCRIPT", path)
}
