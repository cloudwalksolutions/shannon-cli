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
	return env.shannonHome().file("bin", name)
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
	cloudflared := cloudflaredPackagedFor(env.OS, env.Arch)
	asset, found := latest.asset(cloudflared.asset)
	if !found {
		return fmt.Errorf("no cloudflared for %s/%s", env.OS, env.Arch)
	}
	packed, err := asset.download()
	if err != nil {
		return err
	}
	data, err := cloudflared.unpack(packed)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o755)
}

func cloudflaredPackagedFor(goos, goarch string) packaged {
	asIs := func(binary []byte) ([]byte, error) { return binary, nil }
	switch goos {
	case "darwin":
		return packaged{"cloudflared-darwin-" + goarch + ".tgz", func(packed []byte) ([]byte, error) { return unpackTgz(packed, "cloudflared") }}
	case "windows":
		return packaged{"cloudflared-windows-amd64.exe", asIs}
	}
	return packaged{"cloudflared-" + goos + "-" + goarch, asIs}
}
