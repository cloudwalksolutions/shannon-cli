package cmd

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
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
