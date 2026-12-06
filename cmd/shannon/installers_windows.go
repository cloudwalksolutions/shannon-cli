package main

const (
	agentInstaller  = "https://pi.dev/install.ps1"
	ollamaInstaller = "https://ollama.com/install.ps1"
	claudeInstaller = "https://claude.ai/install.ps1"
)

var installerShell = []string{"powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File"}
