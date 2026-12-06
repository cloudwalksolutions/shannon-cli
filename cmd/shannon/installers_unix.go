//go:build !windows

package main

const (
	agentInstaller  = "https://pi.dev/install.sh"
	ollamaInstaller = "https://ollama.com/install.sh"
	claudeInstaller = "https://claude.ai/install.sh"
)

var installerShell = []string{"sh"}
