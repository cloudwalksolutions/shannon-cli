//go:build !windows

package main

const agentInstaller = "https://pi.dev/install.sh"

var installerShell = []string{"sh"}
