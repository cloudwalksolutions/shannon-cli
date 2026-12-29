// Package cmd holds the shannon commands. Everything they touch outside the
// process reaches them through an Env, so the same code runs under test.
package cmd

import (
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"time"
)

// Exec replaces the running process with the program at argv0, given its
// arguments and environment.
type Exec func(argv0 string, argv, env []string) error

// Env is the machine and build Shannon runs on: its folders, programs,
// streams and the Deployment it was built for.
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
	Notify          func(c chan<- os.Signal, sig ...os.Signal)
	Timeouts        Timeouts
}

func (env Env) ollama() ollama {
	return ollama{url: env.Ollama, timeouts: env.Timeouts}
}

type command func(args []string, env Env) error

func rejectArguments(run func(Env) error) command {
	return func(args []string, env Env) error {
		if len(args) > 1 {
			return fmt.Errorf("shannon %s takes no arguments: %s", args[0], strings.Join(args[1:], " "))
		}
		return run(env)
	}
}

func findCommand(name string) (command, bool) {
	found, ok := map[string]command{
		"login":     rejectArguments(login),
		"token":     rejectArguments(printFreshToken),
		"update":    rejectArguments(update),
		"init":      rejectArguments(initProject),
		"--version": rejectArguments(printVersion),
		"mcp":       runMCP,
		"specs":     listSpecs,
		"skills":    installSkills,
	}[name]
	return found, ok
}

// Run runs the command named by the first argument. Arguments that name no
// command start an agent session and are passed to it.
func Run(args []string, env Env) error {
	env.Timeouts = env.Timeouts.applyDefaults()
	if len(args) > 0 {
		if run, found := findCommand(args[0]); found {
			return run(args, env)
		}
	}
	return startSession(args, env)
}

func printVersion(env Env) error {
	fmt.Fprintln(env.Stdout, "shannon", env.Version)
	return nil
}

func startSession(args []string, env Env) error {
	agentDir := env.shannonHome().agentFolder()
	userRules, err := readUserRules(env)
	if err != nil {
		return err
	}
	if err := agentDir.writeAgentFiles(userRules); err != nil {
		return err
	}
	checkForUpdate(env)
	suggestTars(env)
	agent, err := ensureAgent(env)
	if err != nil {
		return err
	}
	if err := agentDir.updateSettings(env.Deployment.Model, env.Agent); err != nil {
		return err
	}
	cloudflared, err := ensureCloudflared(env)
	if err != nil {
		return err
	}
	if err := writeClaudeGuardFiles(env); err != nil {
		return err
	}
	warnIfClaudeSignedOut(env)
	shannon := buildShannonProvider(env.Deployment, cloudflared)
	local := prepareLocalModels(env.ollama())
	runStartOffers(env, listStartOffers(local))
	skipped, err := agentDir.syncProviders(managedProvider{name: "shannon", provider: &shannon}, local.toManagedProvider())
	if err != nil {
		return err
	}
	if !skipped["local"] {
		args = fallBackToLocalModel(env, local, args)
	}
	return env.Exec(agent, append([]string{"pi"}, args...), buildAgentEnv(env, agentDir))
}

func fallBackToLocalModel(env Env, local *localModels, args []string) []string {
	if local.provider == nil || hasModelFlag(args) || isReachable(env.Deployment.URL, env.Timeouts.Quick) {
		return args
	}
	fallback := local.provider.firstModelID()
	fmt.Fprintln(env.Stderr, "Shannon is unreachable; using local model", fallback)
	return append([]string{"--model", "local/" + fallback}, args...)
}

func buildAgentEnv(env Env, agentDir agentFolder) []string {
	return setEnvVars(os.Environ(),
		agentDir.envVar(),
		"PI_SKIP_VERSION_CHECK=1",
		"PATH="+env.shannonHome().path("bin")+string(os.PathListSeparator)+os.Getenv("PATH"),
	)
}

func setEnvVars(environ []string, vars ...string) []string {
	for _, variable := range vars {
		name, _, _ := strings.Cut(variable, "=")
		environ = slices.DeleteFunc(environ, func(existing string) bool { return strings.HasPrefix(existing, name+"=") })
		environ = append(environ, variable)
	}
	return environ
}

func hasModelFlag(args []string) bool {
	return slices.ContainsFunc(args, func(arg string) bool {
		return arg == "--model" || strings.HasPrefix(arg, "--model=")
	})
}
