package cmd

import (
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
)

func warnIfClaudeSignedOut(env Env) {
	claude, err := exec.LookPath("claude")
	if env.ClaudeInstaller == "" || !env.Interactive || err != nil {
		return
	}
	var status struct{ LoggedIn *bool }
	ctx, cancel := context.WithTimeout(context.Background(), env.Timeouts.Quick)
	defer cancel()
	output, _ := exec.CommandContext(ctx, claude, "auth", "status", "--json").Output()
	if json.Unmarshal(output, &status) == nil && status.LoggedIn != nil && !*status.LoggedIn {
		fmt.Fprintln(env.Stderr, "Claude Code is signed out; run: claude auth login")
	}
}

type claudeCodeOffer struct{}

func (claudeCodeOffer) name() string { return "claude" }

func (claudeCodeOffer) buildQuestion(env Env) (string, error) {
	if _, err := exec.LookPath("claude"); env.ClaudeInstaller == "" || err == nil {
		return "", nil
	}
	return "Install Claude Code so Shannon can hand tasks to it?", nil
}

func (claudeCodeOffer) displayName() string { return "Claude Code" }

func (claudeCodeOffer) install(env Env) error {
	return installer{env.ClaudeInstaller, "Claude Code's"}.run(env)
}
