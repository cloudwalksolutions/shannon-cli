package cmd

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

func suggestTars(env Env) {
	if env.Deployment.TarsInstallCommand == "" || env.OS == "windows" {
		return
	}
	if _, err := exec.LookPath("tars"); err == nil {
		return
	}
	suggested := filepath.Join(env.Home, ".shannon", "tars-suggested")
	if _, err := os.Stat(suggested); err == nil {
		return
	}
	_ = os.WriteFile(suggested, nil, 0o600)
	fmt.Fprintln(env.Stderr, "Set up the rest of your machine with tars:", env.Deployment.TarsInstallCommand)
}
