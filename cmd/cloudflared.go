package cmd

import (
	"fmt"
	"os"
	"path/filepath"
)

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
	latest, err := findLatestRelease(env, "cloudflare/cloudflared")
	if err != nil {
		return fmt.Errorf("finding the latest cloudflared: %w", err)
	}
	asset, found := findAsset(latest, nameCloudflaredAsset(env.OS, env.Arch))
	if !found {
		return fmt.Errorf("no cloudflared for %s/%s", env.OS, env.Arch)
	}
	data, err := downloadAsset(asset)
	if err != nil {
		return err
	}
	if env.OS == "darwin" {
		if data, err = unpackTgz(data, "cloudflared"); err != nil {
			return err
		}
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o755)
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
