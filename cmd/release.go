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
	Tag      string `json:"tag_name"`
	Assets   []releaseAsset
	patience time.Duration
}

type releaseAsset struct {
	Name   string
	Digest string
	URL    string `json:"browser_download_url"`
}

func findLatestRelease(env Env, repository string, within time.Duration) (release, error) {
	latest := release{patience: env.Patience.Download}
	err := call(within, env.Releases, "/repos/"+repository+"/releases/latest", nil, &latest)
	return latest, err
}

func (r release) asset(name string) (releaseAsset, bool) {
	for _, asset := range r.Assets {
		if asset.Name == name {
			return asset, true
		}
	}
	return releaseAsset{}, false
}

type packaged struct {
	what    string
	asset   string
	program string
}

func (p packaged) unpack(packed []byte) ([]byte, error) {
	switch {
	case strings.HasSuffix(p.asset, ".zip"):
		return unpackZip(packed, p.program)
	case strings.HasSuffix(p.asset, ".tar.gz"), strings.HasSuffix(p.asset, ".tgz"):
		return unpackTgz(packed, p.program)
	}
	return packed, nil
}

func (r release) install(of packaged, to string, on platform) error {
	data, err := r.binary(of)
	if err != nil {
		return err
	}
	return on.replaceProgram(to, data)
}

func (r release) binary(of packaged) ([]byte, error) {
	asset, found := r.asset(of.asset)
	if !found {
		return nil, fmt.Errorf("no %s", of.what)
	}
	packed, err := asset.download(r.patience)
	if err != nil {
		return nil, err
	}
	return of.unpack(packed)
}

func (asset releaseAsset) download(patience time.Duration) ([]byte, error) {
	data, err := fetch(asset.URL, patience)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(data)
	if "sha256:"+hex.EncodeToString(sum[:]) != asset.Digest {
		return nil, fmt.Errorf("the %s download does not match its checksum", asset.Name)
	}
	return data, nil
}

func unpackTgz(data []byte, name string) ([]byte, error) {
	zipped, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	archive := tar.NewReader(zipped)
	for {
		header, err := archive.Next()
		if errors.Is(err, io.EOF) {
			return nil, fmt.Errorf("the archive has no %s", name)
		}
		if err != nil {
			return nil, err
		}
		isTheProgram := header.Typeflag == tar.TypeReg && path.Clean(header.Name) == name && header.Size > 0
		if isTheProgram {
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
