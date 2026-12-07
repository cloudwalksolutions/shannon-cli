package cmd

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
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

var _ = Describe("a shannon release", func() {
	DescribeTable("is the archive built for each machine, holding its binary beside the docs",
		func(goos, goarch, archive, binary string) {
			shannon := shannonPackagedFor("shannon-cli", "1.2.4", goos, goarch)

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

				Expect(shannonPackagedFor(build.ProjectName, "1.2.4", goos, goarch).asset).To(Equal(built.String() + "." + format))
			}
		}
	})

	DescribeTable("says when its archive cannot give up the binary",
		func(goos string, packed []byte, reason string) {
			_, err := shannonPackagedFor("shannon-cli", "1.2.4", goos, "amd64").unpack(packed)

			Expect(err).To(MatchError(ContainSubstring(reason)))
		},
		Entry("a zip without it", "windows", packArchive("windows", map[string]string{"README.md": "docs"}), "the archive has no shannon.exe"),
		Entry("a zip that is not one", "windows", []byte("not a zip"), "zip"),
		Entry("a tarball without it", "linux", packArchive("linux", map[string]string{"README.md": "docs"}), "the archive has no shannon"),
		Entry("a tarball cut short", "linux", packArchive("linux", map[string]string{"shannon": "the binary"})[:40], "unexpected EOF"),
	)
})
