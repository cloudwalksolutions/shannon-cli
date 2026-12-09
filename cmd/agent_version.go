package cmd

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

const builtForAgentVersion version = "1.8.0"

func updateOldAgent(env Env, launcher string) error {
	installed := readAgentVersion(launcher)
	if !installed.isRelease() || !installed.isOlderThan(builtForAgentVersion) {
		return nil
	}
	fmt.Fprintf(env.Stderr, "Updating Shannon's agent from %s to %s or newer\n", installed, builtForAgentVersion)
	output, err := exec.Command(launcher, "update", "--self").CombinedOutput()
	if err != nil {
		return fmt.Errorf("updating the agent with `pi update --self`: %w\n%s", err, output)
	}
	return nil
}

func readAgentVersion(launcher string) version {
	written, _ := os.ReadFile(filepath.Join(filepath.Dir(filepath.Dir(launcher)), "install", "current-version"))
	return version(strings.TrimSpace(string(written)))
}
