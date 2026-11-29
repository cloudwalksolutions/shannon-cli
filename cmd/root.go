package cmd

import (
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
)

const settings = `{
  "defaultProvider": "shannon",
  "defaultModel": "qwen3.6-35b-a3b",
  "defaultThinkingLevel": "off",
  "selfUpdateCommand": ["brew", "upgrade", "pi-coding-agent"]
}
`

type Exec func(argv0 string, argv, env []string) error

var errNotInstalled = errors.New("incomplete install; run: brew reinstall --cask cloudwalksolutions/tap/shannon-cli")

type Env struct {
	Home    string
	Shannon string
	Stdout  io.Writer
	Stderr  io.Writer
	Exec    Exec
}

func Run(args []string, env Env) error {
	if len(args) > 0 {
		switch args[0] {
		case "login":
			return login(env)
		case "token":
			return token(env)
		}
	}
	agent, err := exec.LookPath("pi")
	if err != nil {
		return errNotInstalled
	}
	dir := filepath.Join(env.Home, ".shannon", "agent")
	if err := seed(dir); err != nil {
		return err
	}
	if err := provide(dir, env.Shannon); err != nil {
		return err
	}
	environ := append(os.Environ(),
		"PI_CODING_AGENT_DIR="+dir,
		"PI_SKIP_VERSION_CHECK=1",
	)
	return env.Exec(agent, append([]string{"pi"}, args...), environ)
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
