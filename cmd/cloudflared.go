package cmd

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
)

type releaseAsset struct {
	Name   string
	Digest string
	URL    string `json:"browser_download_url"`
}

func locateCloudflared(env Env) string {
	name := "cloudflared"
	if env.OS == "windows" {
		name += ".exe"
	}
	return filepath.Join(env.Home, ".shannon", "bin", name)
}

func ensureCloudflared(env Env) (string, error) {
	path := locateCloudflared(env)
	if _, err := os.Stat(path); err == nil {
		return path, nil
	}
	return path, installCloudflared(env, path)
}

func installCloudflared(env Env, path string) error {
	var release struct{ Assets []releaseAsset }
	if err := call(env.Releases, "/repos/cloudflare/cloudflared/releases/latest", nil, &release); err != nil {
		return fmt.Errorf("finding the latest cloudflared: %w", err)
	}
	wanted := nameCloudflaredAsset(env.OS, env.Arch)
	for _, asset := range release.Assets {
		if asset.Name == wanted {
			return downloadCloudflared(env, asset, path)
		}
	}
	return fmt.Errorf("no cloudflared for %s/%s", env.OS, env.Arch)
}

func nameCloudflaredAsset(goos, goarch string) string {
	switch goos {
	case "darwin":
		return "cloudflared-darwin-" + goarch + ".tgz"
	case "windows":
		return "cloudflared-windows-amd64.exe"
	}
	return "cloudflared-" + goos + "-" + goarch
}

func downloadCloudflared(env Env, asset releaseAsset, path string) error {
	response, err := http.Get(asset.URL)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	data, _ := io.ReadAll(response.Body)
	sum := sha256.Sum256(data)
	if "sha256:"+hex.EncodeToString(sum[:]) != asset.Digest {
		return fmt.Errorf("the cloudflared download does not match its checksum")
	}
	if env.OS == "darwin" {
		if data, err = unpackTgz(data); err != nil {
			return err
		}
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o755)
}

func unpackTgz(data []byte) ([]byte, error) {
	zipped, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	archive := tar.NewReader(zipped)
	if _, err := archive.Next(); err != nil {
		return nil, err
	}
	return io.ReadAll(archive)
}
