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
	Notify          func(heard chan<- os.Signal, of ...os.Signal)
	Patience        Patience
}

func (env Env) ollama() ollama {
	return ollama{at: env.Ollama, patience: env.Patience}
}

type command func(args []string, env Env) error

func takingNoArguments(run func(Env) error) command {
	return func(args []string, env Env) error {
		if len(args) > 1 {
			return fmt.Errorf("shannon %s takes no arguments: %s", args[0], strings.Join(args[1:], " "))
		}
		return run(env)
	}
}

func commandNamed(name string) (command, bool) {
	named, found := map[string]command{
		"login":     takingNoArguments(login),
		"token":     takingNoArguments(printFreshToken),
		"update":    takingNoArguments(update),
		"init":      takingNoArguments(initProject),
		"--version": takingNoArguments(printVersion),
		"mcp":       addKnownToolServerOrAskTheAgent,
	}[name]
	return named, found
}

func Run(args []string, env Env) error {
	env.Patience = env.Patience.fillInDefaults()
	if len(args) > 0 {
		if run, named := commandNamed(args[0]); named {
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
	folder := env.shannonHome().agentFolder()
	ownRules, err := readOwnRules(env)
	if err != nil {
		return err
	}
	if err := folder.restore(ownRules); err != nil {
		return err
	}
	noticeNewerShannon(env)
	suggestTars(env)
	agent, err := ensureAgent(env)
	if err != nil {
		return err
	}
	if err := folder.keepSettingsAsShannonNeeds(env.Deployment.Model, env.Agent); err != nil {
		return err
	}
	cloudflared, err := ensureCloudflared(env)
	if err != nil {
		return err
	}
	if err := guardClaudeCode(env); err != nil {
		return err
	}
	noticeClaudeCodeSignedOut(env)
	shannon := buildShannonProvider(env.Deployment, cloudflared)
	local := prepareLocalModels(env.ollama())
	makeOffersAtStart(env, offersAtStart(local))
	leftAlone, err := folder.keepOnlyTheseOfOurProviders(ourProvider{name: "shannon", offered: &shannon}, local.asOurProvider())
	if err != nil {
		return err
	}
	if !leftAlone["local"] {
		args = fallBackToLocalWhenShannonIsUnreachable(env, local, args)
	}
	return env.Exec(agent, append([]string{"pi"}, args...), buildAgentEnvironment(env, folder))
}

func fallBackToLocalWhenShannonIsUnreachable(env Env, local *localModels, args []string) []string {
	if local.offered == nil || choosesModel(args) || canReach(env.Deployment.URL, env.Patience.Quick) {
		return args
	}
	fallback := local.offered.firstModelID()
	fmt.Fprintln(env.Stderr, "Shannon is unreachable; using local model", fallback)
	return append([]string{"--model", "local/" + fallback}, args...)
}

func buildAgentEnvironment(env Env, folder agentFolder) []string {
	return withVariables(os.Environ(),
		folder.variable(),
		"PI_SKIP_VERSION_CHECK=1",
		"PATH="+env.shannonHome().file("bin")+string(os.PathListSeparator)+os.Getenv("PATH"),
	)
}

func withVariables(environ []string, set ...string) []string {
	for _, variable := range set {
		name, _, _ := strings.Cut(variable, "=")
		environ = slices.DeleteFunc(environ, func(held string) bool { return strings.HasPrefix(held, name+"=") })
		environ = append(environ, variable)
	}
	return environ
}

func choosesModel(args []string) bool {
	return slices.ContainsFunc(args, func(arg string) bool {
		return arg == "--model" || strings.HasPrefix(arg, "--model=")
	})
}
