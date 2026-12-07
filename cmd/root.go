package cmd

import (
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"time"
)

type Exec func(argv0 string, argv, env []string) error

type Env struct {
	Version         string
	Self            string
	Home            string
	Project         string
	OS              string
	Arch            string
	Releases        string
	Agent           string
	AgentInstaller  string
	ClaudeInstaller string
	Shell           []string
	Deployment      Deployment
	Ollama          string
	OllamaInstaller string
	OllamaStartup   time.Duration
	UpdateOllama    bool
	Memory          uint64
	Interactive     bool
	Stdin           io.Reader
	Stdout          io.Writer
	Stderr          io.Writer
	Exec            Exec
}

var commands = map[string]func(Env) error{
	"login":     login,
	"token":     printFreshToken,
	"update":    update,
	"init":      initProject,
	"--version": printVersion,
}

func Run(args []string, env Env) error {
	if len(args) > 0 {
		if command, named := commands[args[0]]; named {
			return command(env)
		}
	}
	if len(args) == 3 && args[0] == "mcp" && args[1] == "add" {
		if _, known := knownToolServers[args[2]]; known {
			return addKnownToolServer(env, args[2])
		}
	}
	return startSession(args, env)
}

func printVersion(env Env) error {
	fmt.Fprintln(env.Stdout, "shannon", env.Version)
	return nil
}

func startSession(args []string, env Env) error {
	dir := agentDir(env)
	if err := restore(dir, ownRules(env)); err != nil {
		return err
	}
	noticeNewerShannon(env)
	suggestTars(env)
	agent, err := ensureAgent(env)
	if err != nil {
		return err
	}
	if err := keepAgentSettingsAsShannonNeeds(dir, env.Deployment.Model, env.Agent); err != nil {
		return err
	}
	cloudflared, err := ensureCloudflared(env)
	if err != nil {
		return err
	}
	offerClaudeCode(env)
	offerKnownToolServers(env)
	shannon := buildShannonProvider(env.Deployment, cloudflared)
	local, running := ollama(env.Ollama).prepareModelsForTheAgent()
	if local == nil && offerLocalModels(env, running) {
		local, _ = ollama(env.Ollama).prepareModelsForTheAgent()
	}
	if err := keepOnlyTheseOfOurProviders(dir, map[string]*provider{"shannon": &shannon, "local": local}); err != nil {
		return err
	}
	if local != nil && !choosesModel(args) && !canReach(env.Deployment.URL) {
		fallback := local.Models[0].ID
		fmt.Fprintln(env.Stderr, "Shannon is unreachable; using local model", fallback)
		args = append([]string{"--model", "local/" + fallback}, args...)
	}
	environ := append(os.Environ(),
		agentDirVariable(env),
		"PI_SKIP_VERSION_CHECK=1",
	)
	return env.Exec(agent, append([]string{"pi"}, args...), environ)
}

func choosesModel(args []string) bool {
	return slices.ContainsFunc(args, func(arg string) bool {
		return arg == "--model" || strings.HasPrefix(arg, "--model=")
	})
}
