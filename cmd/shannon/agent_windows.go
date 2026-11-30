package main

const agentInstaller = "https://pi.dev/install.ps1"

var installerShell = []string{"powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File"}
