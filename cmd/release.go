package cmd

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"path"
	"strings"
	"time"
)

type release struct {
	Tag             string `json:"tag_name"`
	Assets          []releaseAsset
	downloadTimeout time.Duration
}

type releaseAsset struct {
	Name   string
	Digest string
	URL    string `json:"browser_download_url"`
}

func findLatestRelease(env Env, repository string, timeout time.Duration) (release, error) {
	latest := release{downloadTimeout: env.Timeouts.Download}
	err := callJSON(timeout, env.Releases, "/repos/"+repository+"/releases/latest", nil, &latest)
	return latest, err
}

func (r release) findAsset(name string) (releaseAsset, bool) {
	for _, asset := range r.Assets {
		if asset.Name == name {
			return asset, true
		}
	}
	return releaseAsset{}, false
}

type releasePackage struct {
	label   string
	asset   string
	program string
}

func (p releasePackage) unpack(archive []byte) ([]byte, error) {
	switch {
	case strings.HasSuffix(p.asset, ".zip"):
		return unpackZip(archive, p.program)
	case strings.HasSuffix(p.asset, ".tar.gz"), strings.HasSuffix(p.asset, ".tgz"):
		return unpackTgz(archive, p.program)
	}
	return archive, nil
}

func (r release) install(pkg releasePackage, path string, p platform) error {
	data, err := r.downloadBinary(pkg)
	if err != nil {
		return err
	}
	return p.replaceProgram(path, data)
}

func (r release) downloadBinary(pkg releasePackage) ([]byte, error) {
	asset, found := r.findAsset(pkg.asset)
	if !found {
		return nil, fmt.Errorf("no %s", pkg.label)
	}
	archive, err := asset.download(r.downloadTimeout)
	if err != nil {
		return nil, err
	}
	return pkg.unpack(archive)
}

func (a releaseAsset) download(idleTimeout time.Duration) ([]byte, error) {
	data, err := fetch(a.URL, idleTimeout)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(data)
	if "sha256:"+hex.EncodeToString(sum[:]) != a.Digest {
		return nil, fmt.Errorf("the %s download does not match its checksum", a.Name)
	}
	return data, nil
}

func unpackTgz(data []byte, name string) ([]byte, error) {
	gzipReader, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	archive := tar.NewReader(gzipReader)
	for {
		header, err := archive.Next()
		if errors.Is(err, io.EOF) {
			return nil, fmt.Errorf("the archive has no %s", name)
		}
		if err != nil {
			return nil, err
		}
		isProgram := header.Typeflag == tar.TypeReg && path.Clean(header.Name) == name && header.Size > 0
		if isProgram {
			return io.ReadAll(archive)
		}
	}
}

func unpackZip(data []byte, name string) ([]byte, error) {
	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, err
	}
	unpacked, err := fs.ReadFile(archive, name)
	if err == nil && len(unpacked) == 0 {
		err = errors.New("it is empty")
	}
	if err != nil {
		return nil, fmt.Errorf("the archive has no %s: %w", name, err)
	}
	return unpacked, nil
}
