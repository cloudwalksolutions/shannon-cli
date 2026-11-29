package cmd

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
)

const settings = `{
  "defaultThinkingLevel": "off",
  "selfUpdateCommand": ["brew", "upgrade", "pi-coding-agent"]
}
`

type Exec func(argv0 string, argv, env []string) error

var errNotInstalled = errors.New("incomplete install; run: brew reinstall --cask cloudwalksolutions/tap/shannon-cli")

func Run(args []string, home string, execve Exec) error {
	agent, err := exec.LookPath("pi")
	if err != nil {
		return errNotInstalled
	}
	dir := filepath.Join(home, ".shannon", "agent")
	if err := seed(dir); err != nil {
		return err
	}
	env := append(os.Environ(),
		"PI_CODING_AGENT_DIR="+dir,
		"PI_SKIP_VERSION_CHECK=1",
	)
	return execve(agent, append([]string{"pi"}, args...), env)
}

func seed(dir string) error {
	path := filepath.Join(dir, "settings.json")
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return os.WriteFile(path, []byte(settings), 0o600)
}
