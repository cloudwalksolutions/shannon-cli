package cmd

import (
	"encoding/json"
	"fmt"
	"os/exec"
)

func offerClaudeCode(env Env) {
	if env.ClaudeInstaller == "" || !env.Interactive {
		return
	}
	if claude, err := exec.LookPath("claude"); err == nil {
		var status struct{ LoggedIn *bool }
		said, _ := exec.Command(claude, "auth", "status", "--json").Output()
		if json.Unmarshal(said, &status) == nil && status.LoggedIn != nil && !*status.LoggedIn {
			fmt.Fprintln(env.Stderr, "Claude Code is signed out; run: claude auth login")
		}
		return
	}
	if !(offer{claudeCodeOffer, "Install Claude Code so Shannon can hand tasks to it?"}).acceptedBy(env) {
		return
	}
	if err := runInstaller(env, env.ClaudeInstaller, "Claude Code's"); err != nil {
		fmt.Fprintln(env.Stderr, "Claude Code could not be installed:", err)
	}
}
