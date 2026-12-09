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
	return cloudflared(env.shannonHome().path("bin", env.platform().nameProgram("cloudflared", ".exe")))
}

func ensureCloudflared(env Env) (cloudflared, error) {
	path := locateCloudflared(env)
	if _, err := os.Stat(string(path)); err == nil {
		return path, nil
	}
	return path, installCloudflared(env, path)
}

func (c cloudflared) signIn(app string, out io.Writer) error {
	command := exec.Command(string(c), "access", "login", app)
	command.Stdout, command.Stderr = out, out
	if err := command.Run(); err != nil {
		return fmt.Errorf("signing in to Cloudflare Access did not finish: %w", err)
	}
	return nil
}

func (c cloudflared) fetchToken(app string, timeout time.Duration) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	command := exec.CommandContext(ctx, string(c), "access", "token", "-app="+app)
	command.WaitDelay = 200 * time.Millisecond
	token, err := command.Output()
	if ctx.Err() != nil {
		return "", fmt.Errorf("cloudflared did not answer within %s", timeout)
	}
	if err != nil {
		return "", errSignedOut
	}
	return strings.TrimSpace(string(token)), nil
}

func (c cloudflared) formatTokenCommand(app string) string {
	return `!"` + filepath.ToSlash(string(c)) + `" access token -app=` + app
}

func installCloudflared(env Env, path cloudflared) error {
	latest, err := findLatestRelease(env, "cloudflare/cloudflared", env.Timeouts.Download)
	if err != nil {
		return fmt.Errorf("finding the latest cloudflared: %w", err)
	}
	return latest.install(pickCloudflaredPackage(env.platform()), string(path), env.platform())
}

func pickCloudflaredPackage(p platform) releasePackage {
	label := fmt.Sprintf("cloudflared for %s", p)
	switch {
	case p.os == "darwin":
		return releasePackage{label, "cloudflared-darwin-" + p.arch + ".tgz", "cloudflared"}
	case p.isWindows():
		return releasePackage{label, "cloudflared-windows-amd64.exe", ""}
	}
	return releasePackage{label, "cloudflared-" + p.os + "-" + p.arch, ""}
}
