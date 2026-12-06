package cmd

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strings"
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
	declined := env.shannonHome().file("claude-declined")
	if _, err := os.Stat(declined); err == nil {
		return
	}
	fmt.Fprint(env.Stderr, "Install Claude Code so Shannon can hand tasks to it? [y/N] ")
	answer, _ := bufio.NewReader(env.Stdin).ReadString('\n')
	if strings.ToLower(strings.TrimSpace(answer)) != "y" {
		_ = os.WriteFile(declined, nil, 0o600)
		return
	}
	if err := runInstaller(env, env.ClaudeInstaller, "Claude Code's"); err != nil {
		fmt.Fprintln(env.Stderr, "Claude Code could not be installed:", err)
	}
}
