//go:build e2e

package e2e_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
)

var (
	shannonBin  string
	scriptedSpy []byte
)

var _ = BeforeSuite(func() {
	shannonBin = GinkgoT().TempDir()
	GinkgoT().Setenv("npm_config_cache", GinkgoT().TempDir())
	built := filepath.Join(shannonBin, nameExecutable("spy"))
	for target, source := range map[string]string{
		filepath.Join(shannonBin, nameExecutable("shannon")): "../cmd/shannon",
		built: "../cmd/testdata/spy",
	} {
		build := exec.Command("go", "build", "-o", target, source)
		build.Stdout, build.Stderr = GinkgoWriter, GinkgoWriter
		Expect(build.Run()).To(Succeed())
	}
	var err error
	scriptedSpy, err = os.ReadFile(built)
	Expect(err).NotTo(HaveOccurred())
})

func nameExecutable(name string) string {
	if runtime.GOOS == "windows" {
		return name + ".exe"
	}
	return name
}

func TestE2E(t *testing.T) {
	RegisterFailHandler(Fail)
	SetDefaultEventuallyTimeout(10 * time.Second)
	SetDefaultEventuallyPollingInterval(100 * time.Millisecond)
	RunSpecs(t, "shannon e2e")
}
