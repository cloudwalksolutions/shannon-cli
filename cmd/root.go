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
			return printToken(env)
		}
	}
	agent, err := exec.LookPath("pi")
	if err != nil {
		return errNotInstalled
	}
	dir := filepath.Join(env.Home, ".shannon", "agent")
	if err := restore(dir); err != nil {
		return err
	}
	if err := settle(dir); err != nil {
		return err
	}
	shannon := buildShannonProvider(env.Shannon)
	local, running := discoverLocalModels(env.Ollama)
	if running && local == nil && offerDownload(env) {
		local, _ = discoverLocalModels(env.Ollama)
	}
	if err := provide(dir, map[string]*provider{"shannon": &shannon, "local": local}); err != nil {
		return err
	}
	if local != nil && !choosesModel(args) && !canReach(env.Shannon) {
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
