package cmd

import (
	"fmt"
	"os"
	"os/exec"
)

func suggestTars(env Env) {
	if env.Deployment.TarsInstallCommand == "" || env.platform().isWindows() {
		return
	}
	if _, err := exec.LookPath("tars"); err == nil {
		return
	}
	suggested := env.shannonHome().file("tars-suggested")
	if _, err := os.Stat(suggested); err == nil {
		return
	}
	_ = os.WriteFile(suggested, nil, 0o600)
	fmt.Fprintln(env.Stderr, "Set up the rest of your machine with tars:", env.Deployment.TarsInstallCommand)
}
