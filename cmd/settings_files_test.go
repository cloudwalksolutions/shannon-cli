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

	writeAgentFile := func(name, contents string) string {
		path := shannon.shannonPath("agent", name)
		Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
		Expect(os.WriteFile(path, []byte(contents), 0o600)).To(Succeed())
		return path
	}

	BeforeEach(func() { shannon = newMachine() })

	It("are left as they are when one cannot be read, with the start refused and the file named", func() {
		userModels := `{"providers": {"acme": {"baseUrl": "https://acme.example.test"}}}`
		path := writeAgentFile("models.json", userModels)
		Expect(os.Chmod(path, 0o200)).To(Succeed())

		Expect(shannon.Run()).To(MatchError(ContainSubstring(path)))

		Expect(os.Chmod(path, 0o600)).To(Succeed())
		Expect(os.ReadFile(path)).To(MatchJSON(userModels))
	})

	It("are replaced past a leftover from an earlier start that cannot be written to, and leave none of their own", func() {
		path := writeAgentFile("models.json", `{}`)
		Expect(os.Mkdir(path+".new", 0o500)).To(Succeed())

		Expect(shannon.Run()).To(Succeed())

		Expect(os.ReadFile(path)).To(ContainSubstring("shannon"))
		beside, err := filepath.Glob(path + ".*")
		Expect(err).NotTo(HaveOccurred())
		Expect(beside).To(Equal([]string{path + ".new"}))
	})

	It("are written through a link to a file the user keeps elsewhere, the link staying a link", func() {
		elsewhere := filepath.Join(GinkgoT().TempDir(), "my-models.json")
		Expect(os.WriteFile(elsewhere, []byte(`{}`), 0o600)).To(Succeed())
		link := shannon.shannonPath("agent", "models.json")
		Expect(os.MkdirAll(filepath.Dir(link), 0o700)).To(Succeed())
		Expect(os.Symlink(elsewhere, link)).To(Succeed())

		Expect(shannon.Run()).To(Succeed())

		Expect(os.Readlink(link)).To(Equal(elsewhere))
		Expect(os.ReadFile(elsewhere)).To(ContainSubstring("shannon"))
	})

	It("are replaced whole, so a reader that had one open never sees it half written", func() {
		before := `{"providers": {"acme": {"baseUrl": "https://acme.example.test"}}}`
		open, err := os.Open(writeAgentFile("models.json", before))
		Expect(err).NotTo(HaveOccurred())
		DeferCleanup(open.Close)

		Expect(shannon.Run()).To(Succeed())

		Expect(io.ReadAll(open)).To(BeEquivalentTo(before))
	})

	It("sit beside Shannon's own files, which are replaced whole too when one was changed", func() {
		Expect(shannon.Run()).To(Succeed())
		open, err := os.Open(writeAgentFile("AGENTS.md", "edited"))
		Expect(err).NotTo(HaveOccurred())
		DeferCleanup(open.Close)

		Expect(shannon.Run()).To(Succeed())

		Expect(io.ReadAll(open)).To(BeEquivalentTo("edited"))
	})

	DescribeTable("are not written again when nothing in them would change, and nor are Shannon's own",
		func(file ...string) {
			Expect(shannon.Run()).To(Succeed())
			path := shannon.shannonPath(append([]string{"agent"}, file...)...)
			longAgo := time.Now().Add(-time.Hour)
			Expect(os.Chtimes(path, longAgo, longAgo)).To(Succeed())

			Expect(shannon.Run()).To(Succeed())

			Expect(os.Stat(path)).To(HaveField("ModTime()", BeTemporally("~", longAgo, time.Second)))
		},
		Entry("the settings", "settings.json"),
		Entry("Shannon's rules", "AGENTS.md"),
		Entry("an extension of Shannon's", "extensions", "devloop", "index.ts"),
	)
})
