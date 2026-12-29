// Command shannon is the Shannon CLI built for the CloudWalk deployment.
package main

import (
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"time"

	"golang.org/x/term"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

const ollamaURL = "http://localhost:11434"

var version = "dev"

func main() {
	home, err := os.UserHomeDir()
	project, _ := os.Getwd()
	if err == nil {
		err = cmd.Run(os.Args[1:], cmd.Env{
			Version:         version,
			Self:            locateSelf(),
			Home:            home,
			Project:         project,
			OS:              runtime.GOOS,
			Arch:            runtime.GOARCH,
			Releases:        "https://api.github.com",
			Agent:           filepath.Join(home, ".pi", "agent"),
			AgentInstaller:  agentInstaller,
			ClaudeInstaller: claudeInstaller,
			Shell:           installerShell,
			Deployment:      cloudwalk,
			Ollama:          ollamaURL,
			OllamaInstaller: ollamaInstaller,
			OllamaStartup:   time.Minute,
			UpdateOllama:    runtime.GOOS == "linux",
			Memory:          measureMemory(),
			Interactive:     term.IsTerminal(int(os.Stdin.Fd())) && term.IsTerminal(int(os.Stderr.Fd())),
			Stdin:           os.Stdin,
			Stdout:          os.Stdout,
			Stderr:          os.Stderr,
			Exec:            execAgent,
			Notify:          signal.Notify,
		})
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "shannon:", err)
		os.Exit(1)
	}
}

func locateSelf() string {
	self, _ := os.Executable()
	return self
}
