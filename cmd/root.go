package cmd

import (
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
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
	Home        string
	Shannon     string
	Ollama      string
	Memory      uint64
	Interactive bool
	Stdin       io.Reader
	Stdout      io.Writer
	Stderr      io.Writer
	Exec        Exec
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
	shannon := shannonProvider(env.Shannon)
	local, running := localProvider(env.Ollama)
	if running && local == nil && offerDownload(env) {
		local, _ = localProvider(env.Ollama)
	}
	if err := provide(dir, map[string]*provider{"shannon": &shannon, "local": local}); err != nil {
		return err
	}
	if local != nil && !choosesModel(args) && !reachable(env.Shannon) {
		fallback := local.Models[0].ID
		fmt.Fprintln(env.Stderr, "Shannon is unreachable; using local model", fallback)
		args = append([]string{"--model", "local/" + fallback}, args...)
	}
	environ := append(os.Environ(),
		"PI_CODING_AGENT_DIR="+dir,
		"PI_SKIP_VERSION_CHECK=1",
	)
	return env.Exec(agent, append([]string{"pi"}, args...), environ)
}

func choosesModel(args []string) bool {
	return slices.ContainsFunc(args, func(arg string) bool {
		return arg == "--model" || strings.HasPrefix(arg, "--model=")
	})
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
