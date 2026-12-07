package cmd_test

import (
	"io"
	"os"
	"path/filepath"
	"time"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
)

var _ = Describe("the agent's settings files that shannon keeps", func() {
	var shannon *machine

	theFileHolds := func(name, written string) string {
		path := shannon.shannonsFile("agent", name)
		Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
		Expect(os.WriteFile(path, []byte(written), 0o600)).To(Succeed())
		return path
	}

	BeforeEach(func() { shannon = aMachineSetUpForShannon() })

	It("are left as they are when one cannot be read, with the start refused and the file named", func() {
		yours := `{"providers": {"acme": {"baseUrl": "https://acme.example.test"}}}`
		path := theFileHolds("models.json", yours)
		Expect(os.Chmod(path, 0o200)).To(Succeed())

		Expect(shannon.Run()).To(MatchError(ContainSubstring(path)))

		Expect(os.Chmod(path, 0o600)).To(Succeed())
		Expect(os.ReadFile(path)).To(MatchJSON(yours))
	})

	It("are replaced whole, so a reader that had one open never sees it half written", func() {
		before := `{"providers": {"acme": {"baseUrl": "https://acme.example.test"}}}`
		open, err := os.Open(theFileHolds("models.json", before))
		Expect(err).NotTo(HaveOccurred())
		DeferCleanup(open.Close)

		Expect(shannon.Run()).To(Succeed())

		Expect(io.ReadAll(open)).To(BeEquivalentTo(before))
	})

	It("are not written again when nothing in them would change", func() {
		Expect(shannon.Run()).To(Succeed())
		path := shannon.shannonsFile("agent", "settings.json")
		longAgo := time.Now().Add(-time.Hour)
		Expect(os.Chtimes(path, longAgo, longAgo)).To(Succeed())

		Expect(shannon.Run()).To(Succeed())

		Expect(os.Stat(path)).To(HaveField("ModTime()", BeTemporally("~", longAgo, time.Second)))
	})
})
