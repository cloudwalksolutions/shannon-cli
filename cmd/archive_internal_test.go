package cmd

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"text/template"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
	"gopkg.in/yaml.v3"
)

func packArchive(goos string, files map[string]string) []byte {
	var packed bytes.Buffer
	if goos == "windows" {
		archive := zip.NewWriter(&packed)
		for name, content := range files {
			file, err := archive.Create(name)
			Expect(err).NotTo(HaveOccurred())
			_, err = file.Write([]byte(content))
			Expect(err).NotTo(HaveOccurred())
		}
		Expect(archive.Close()).To(Succeed())
		return packed.Bytes()
	}
	zipped := gzip.NewWriter(&packed)
	archive := tar.NewWriter(zipped)
	for name, content := range files {
		Expect(archive.WriteHeader(&tar.Header{Name: name, Mode: 0o755, Size: int64(len(content))})).To(Succeed())
		_, err := archive.Write([]byte(content))
		Expect(err).NotTo(HaveOccurred())
	}
	Expect(archive.Close()).To(Succeed())
	Expect(zipped.Close()).To(Succeed())
	return packed.Bytes()
}

var _ = Describe("a program that cannot be replaced while it runs, as on Windows", func() {
	var program string

	replace := func(data string) error {
		return platform{os: "windows"}.replaceProgram(program, []byte(data))
	}

	listBackups := func() []string {
		backups, err := filepath.Glob(program + ".*")
		Expect(err).NotTo(HaveOccurred())
		return backups
	}

	BeforeEach(func() {
		program = filepath.Join(GinkgoT().TempDir(), "shannon.exe")
		Expect(os.WriteFile(program, []byte("shannon 1.2.3"), 0o755)).To(Succeed())
	})

	It("is set aside under a name of its own, and the new one takes its place", func() {
		Expect(replace("shannon 1.2.4")).To(Succeed())
		Expect(replace("shannon 1.2.5")).To(Succeed())

		Expect(os.ReadFile(program)).To(Equal([]byte("shannon 1.2.5")))
		Expect(listBackups()).To(HaveLen(2))
	})

	It("is simply put in place when there is none yet, with nothing set aside", func() {
		Expect(os.Remove(program)).To(Succeed())

		Expect(replace("shannon 1.2.4")).To(Succeed())

		Expect(os.ReadFile(program)).To(Equal([]byte("shannon 1.2.4")))
		Expect(listBackups()).To(BeEmpty())
	})

	It("is put back when the new one cannot take its place", func() {
		err := installWithBackup(program, func() error { return errors.New("the disk is full") })

		Expect(err).To(MatchError(ContainSubstring("the disk is full")))
		Expect(os.ReadFile(program)).To(Equal([]byte("shannon 1.2.3")))
		Expect(listBackups()).To(BeEmpty())
	})

	It("leaves nothing behind when the program it was told to set aside is not there", func() {
		Expect(os.Remove(program)).To(Succeed())

		Expect(installWithBackup(program, func() error { return nil })).To(MatchError(ContainSubstring(program)))

		Expect(listBackups()).To(BeEmpty())
		Expect(program).NotTo(BeAnExistingFile())
	})

	It("says why when it cannot be set aside, and stays where it is", func() {
		Expect(os.Chmod(filepath.Dir(program), 0o500)).To(Succeed())
		DeferCleanup(os.Chmod, filepath.Dir(program), os.FileMode(0o700))

		Expect(replace("shannon 1.2.4")).To(MatchError(ContainSubstring("permission denied")))

		Expect(os.ReadFile(program)).To(Equal([]byte("shannon 1.2.3")))
	})
})

func packTar(entries ...tar.Header) []byte {
	var packed bytes.Buffer
	zipped := gzip.NewWriter(&packed)
	archive := tar.NewWriter(zipped)
	for _, entry := range entries {
		contents := []byte(entry.Linkname)
		entry.Linkname = ""
		if entry.Typeflag == tar.TypeSymlink {
			entry.Linkname, contents = string(contents), nil
		}
		entry.Mode, entry.Size = 0o755, int64(len(contents))
		Expect(archive.WriteHeader(&entry)).To(Succeed())
		_, err := archive.Write(contents)
		Expect(err).NotTo(HaveOccurred())
	}
	Expect(archive.Close()).To(Succeed())
	Expect(zipped.Close()).To(Succeed())
	return packed.Bytes()
}

var _ = Describe("a release archive holding more than one thing called shannon", func() {
	unpack := func(entries ...tar.Header) (string, error) {
		unpacked, err := pickShannonPackage("shannon-cli", "1.2.4", platform{"linux", "amd64"}).unpack(packTar(entries...))
		return string(unpacked), err
	}
	binaryEntry := tar.Header{Name: "shannon", Typeflag: tar.TypeReg, Linkname: "the binary"}

	It("gives up the program itself, not a folder, a link or a file deeper in that shares its name", func() {
		Expect(unpack(
			tar.Header{Name: "shannon/", Typeflag: tar.TypeDir},
			tar.Header{Name: "completions/shannon", Typeflag: tar.TypeReg, Linkname: "a completion script"},
			binaryEntry,
		)).To(Equal("the binary"))
	})

	DescribeTable("gives up nothing, and says so, when all it holds under that name is",
		func(entry tar.Header) {
			_, err := unpack(entry)

			Expect(err).To(MatchError(ContainSubstring("the archive has no shannon")))
		},
		Entry("a folder", tar.Header{Name: "shannon/", Typeflag: tar.TypeDir}),
		Entry("a link", tar.Header{Name: "shannon", Typeflag: tar.TypeSymlink, Linkname: "/bin/sh"}),
		Entry("a file deeper in", tar.Header{Name: "docs/shannon", Typeflag: tar.TypeReg, Linkname: "notes"}),
		Entry("an empty file", tar.Header{Name: "shannon", Typeflag: tar.TypeReg}),
	)
})

var _ = Describe("a shannon release", func() {
	DescribeTable("is the archive built for each machine, holding its binary beside the docs",
		func(goos, goarch, archive, binary string) {
			shannon := pickShannonPackage("shannon-cli", "1.2.4", platform{goos, goarch})

			unpacked, err := shannon.unpack(packArchive(goos, map[string]string{"README.md": "docs", binary: "the binary"}))

			Expect(shannon.asset).To(Equal(archive))
			Expect(err).NotTo(HaveOccurred())
			Expect(string(unpacked)).To(Equal("the binary"))
		},
		Entry("macOS", "darwin", "arm64", "shannon-cli_1.2.4_darwin_arm64.tar.gz", "shannon"),
		Entry("Linux", "linux", "amd64", "shannon-cli_1.2.4_linux_amd64.tar.gz", "shannon"),
		Entry("Windows", "windows", "amd64", "shannon-cli_1.2.4_windows_amd64.zip", "shannon.exe"),
	)

	It("is named by the release build as shannon update looks for it, for every machine it is built for", func() {
		var build struct {
			ProjectName string `yaml:"project_name"`
			Builds      []struct{ Goos, Goarch []string }
			Archives    []struct {
				NameTemplate    string `yaml:"name_template"`
				Formats         []string
				FormatOverrides []struct {
					Goos    string
					Formats []string
				} `yaml:"format_overrides"`
			}
		}
		config, err := os.ReadFile(filepath.Join("..", ".goreleaser.yaml"))
		Expect(err).NotTo(HaveOccurred())
		Expect(yaml.Unmarshal(config, &build)).To(Succeed())
		archive := build.Archives[0]
		name := template.Must(template.New("archive").Parse(archive.NameTemplate))

		for _, goos := range build.Builds[0].Goos {
			format := archive.Formats[0]
			for _, override := range archive.FormatOverrides {
				if override.Goos == goos {
					format = override.Formats[0]
				}
			}
			for _, goarch := range build.Builds[0].Goarch {
				var built strings.Builder
				Expect(name.Execute(&built, map[string]string{
					"ProjectName": build.ProjectName, "Version": "1.2.4", "Os": goos, "Arch": goarch,
				})).To(Succeed())

				Expect(pickShannonPackage(build.ProjectName, "1.2.4", platform{goos, goarch}).asset).To(Equal(built.String() + "." + format))
			}
		}
	})

	DescribeTable("says when its archive cannot give up the binary",
		func(goos string, packed []byte, reason string) {
			_, err := pickShannonPackage("shannon-cli", "1.2.4", platform{goos, "amd64"}).unpack(packed)

			Expect(err).To(MatchError(ContainSubstring(reason)))
		},
		Entry("a zip without it", "windows", packArchive("windows", map[string]string{"README.md": "docs"}), "the archive has no shannon.exe"),
		Entry("a zip that is not one", "windows", []byte("not a zip"), "zip"),
		Entry("a zip holding it empty", "windows", packArchive("windows", map[string]string{"shannon.exe": ""}), "the archive has no shannon.exe"),
		Entry("a tarball without it", "linux", packArchive("linux", map[string]string{"README.md": "docs"}), "the archive has no shannon"),
		Entry("a tarball cut short", "linux", packArchive("linux", map[string]string{"shannon": "the binary"})[:40], "unexpected EOF"),
	)
})
