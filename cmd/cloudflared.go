package cmd

import (
	"fmt"
	"os"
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
	latest, err := findLatestRelease(env, "cloudflare/cloudflared", downloadMayStopArrivingFor)
	if err != nil {
		return fmt.Errorf("finding the latest cloudflared: %w", err)
	}
	data, err := latest.binary(cloudflaredPackagedFor(env.OS, env.Arch))
	if err != nil {
		return err
	}
	return replaceWhole(path, data, 0o755)
}

func cloudflaredPackagedFor(goos, goarch string) packaged {
	what := fmt.Sprintf("cloudflared for %s/%s", goos, goarch)
	asIs := func(binary []byte) ([]byte, error) { return binary, nil }
	switch goos {
	case "darwin":
		return packaged{what, "cloudflared-darwin-" + goarch + ".tgz", func(packed []byte) ([]byte, error) { return unpackTgz(packed, "cloudflared") }}
	case "windows":
		return packaged{what, "cloudflared-windows-amd64.exe", asIs}
	}
	return packaged{what, "cloudflared-" + goos + "-" + goarch, asIs}
}
