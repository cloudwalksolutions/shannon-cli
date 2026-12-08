package cmd

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

type cloudflared string

func locateCloudflared(env Env) cloudflared {
	name := "cloudflared"
	if env.OS == "windows" {
		name += ".exe"
	}
	return cloudflared(env.shannonHome().file("bin", name))
}

func ensureCloudflared(env Env) (cloudflared, error) {
	path := locateCloudflared(env)
	if _, err := os.Stat(string(path)); err == nil {
		return path, nil
	}
	return path, installCloudflared(env, path)
}

func (c cloudflared) signIn(app string, out io.Writer) error {
	access := exec.Command(string(c), "access", "login", app)
	access.Stdout, access.Stderr = out, out
	if err := access.Run(); err != nil {
		return fmt.Errorf("signing in to Cloudflare Access did not finish: %w", err)
	}
	return nil
}

func (c cloudflared) fetchToken(app string) (string, error) {
	waiting, giveUp := context.WithTimeout(context.Background(), downloadMayStopArrivingFor)
	defer giveUp()
	asked := exec.CommandContext(waiting, string(c), "access", "token", "-app="+app)
	asked.WaitDelay = 200 * time.Millisecond
	token, err := asked.Output()
	if waiting.Err() != nil {
		return "", fmt.Errorf("cloudflared did not answer within %s", downloadMayStopArrivingFor)
	}
	if err != nil {
		return "", errSignedOut
	}
	return strings.TrimSpace(string(token)), nil
}

func (c cloudflared) writeTokenCommand(app string) string {
	return `!"` + filepath.ToSlash(string(c)) + `" access token -app=` + app
}

func installCloudflared(env Env, path cloudflared) error {
	latest, err := findLatestRelease(env, "cloudflare/cloudflared", downloadMayStopArrivingFor)
	if err != nil {
		return fmt.Errorf("finding the latest cloudflared: %w", err)
	}
	data, err := latest.binary(cloudflaredPackagedFor(env.OS, env.Arch))
	if err != nil {
		return err
	}
	return replaceWhole(string(path), data, 0o755)
}

func cloudflaredPackagedFor(goos, goarch string) packaged {
	what := fmt.Sprintf("cloudflared for %s/%s", goos, goarch)
	switch goos {
	case "darwin":
		return packaged{what, "cloudflared-darwin-" + goarch + ".tgz", "cloudflared"}
	case "windows":
		return packaged{what, "cloudflared-windows-amd64.exe", ""}
	}
	return packaged{what, "cloudflared-" + goos + "-" + goarch, ""}
}
