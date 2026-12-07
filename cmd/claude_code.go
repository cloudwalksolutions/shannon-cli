package cmd

import (
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"time"
)

var quickAnswer = 3 * time.Second

func noticeClaudeCodeSignedOut(env Env) {
	claude, err := exec.LookPath("claude")
	if env.ClaudeInstaller == "" || !env.Interactive || err != nil {
		return
	}
	var status struct{ LoggedIn *bool }
	waiting, giveUp := context.WithTimeout(context.Background(), quickAnswer)
	defer giveUp()
	said, _ := exec.CommandContext(waiting, claude, "auth", "status", "--json").Output()
	if json.Unmarshal(said, &status) == nil && status.LoggedIn != nil && !*status.LoggedIn {
		fmt.Fprintln(env.Stderr, "Claude Code is signed out; run: claude auth login")
	}
}

type claudeCodeOffer struct{}

func (claudeCodeOffer) name() string { return "claude" }

func (claudeCodeOffer) question(env Env) (string, error) {
	if _, err := exec.LookPath("claude"); env.ClaudeInstaller == "" || err == nil {
		return "", nil
	}
	return "Install Claude Code so Shannon can hand tasks to it?", nil
}

func (claudeCodeOffer) installs() string { return "Claude Code" }

func (claudeCodeOffer) take(env Env) error {
	return runInstaller(env, env.ClaudeInstaller, "Claude Code's")
}
