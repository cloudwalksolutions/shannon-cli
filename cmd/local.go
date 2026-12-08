package cmd

import (
	"errors"
	"fmt"
	"net/http"
	"os/exec"
	"slices"
	"strings"
	"time"
)

const (
	localContext  = 65536
	variantPrefix = "shannon-"
)

type ollama struct {
	at       string
	patience Patience
}

func (server ollama) address() string {
	return server.at + "/v1"
}

func (server ollama) isRunning() bool {
	_, err := server.installed()
	return err == nil
}

func (server ollama) pull(name string) error {
	return call(asLongAsItTakes, server.at, "/api/pull", map[string]any{"model": name, "stream": false}, nil)
}

func (server ollama) installed() ([]string, error) {
	var tags struct{ Models []struct{ Name string } }
	err := call(server.patience.Quick, server.at, "/api/tags", nil, &tags)
	names := make([]string, len(tags.Models))
	for i, tag := range tags.Models {
		names[i] = tag.Name
	}
	return names, err
}

func (server ollama) capabilitiesOf(name string) []string {
	var shown struct{ Capabilities []string }
	_ = call(server.patience.Quick, server.at, "/api/show", map[string]any{"model": name}, &shown)
	return shown.Capabilities
}

func (server ollama) createWithRoomForAnAgent(variant, from string) error {
	return call(server.patience.Download, server.at, "/api/create", map[string]any{
		"model": variant, "from": from, "stream": false,
		"parameters": map[string]any{"num_ctx": localContext},
	}, nil)
}

func (server ollama) prepareModelsForTheAgent() (local *provider, running bool) {
	installed, err := server.installed()
	if err != nil {
		return nil, false
	}
	var offered []model
	for _, name := range installed {
		if strings.HasPrefix(name, variantPrefix) {
			continue
		}
		capabilities := server.capabilitiesOf(name)
		if !slices.Contains(capabilities, "tools") {
			continue
		}
		variant := variantPrefix + name
		if !slices.Contains(installed, variant) && server.createWithRoomForAnAgent(variant, name) != nil {
			continue
		}
		offered = append(offered, describeLocalModel(variant, capabilities))
	}
	if len(offered) == 0 {
		return nil, true
	}
	slices.SortStableFunc(offered, func(a, b model) int { return modelsBySize.rankOf(a.ID) - modelsBySize.rankOf(b.ID) })
	return &provider{BaseURL: server.address(), API: "openai-completions", APIKey: "local", Models: offered}, true
}

func describeLocalModel(variant string, capabilities []string) model {
	input := []string{"text"}
	if slices.Contains(capabilities, "vision") {
		input = append(input, "image")
	}
	return model{
		ID:            variant,
		Reasoning:     slices.Contains(capabilities, "thinking"),
		Input:         input,
		ContextWindow: localContext,
	}
}

type rung struct {
	name   string
	size   string
	memory uint64
}

type ladder []rung

var modelsBySize = ladder{
	{"qwen3.6:35b", "23GB", 48 << 30},
	{"qwen3.6:27b", "18GB", 32 << 30},
	{"qwen3:14b", "9GB", 24 << 30},
	{"qwen3:8b", "5GB", 16 << 30},
}

func (l ladder) rankOf(variant string) int {
	name := strings.TrimPrefix(variant, variantPrefix)
	if i := slices.IndexFunc(l, func(r rung) bool { return r.name == name }); i >= 0 {
		return i
	}
	return len(l)
}

func (l ladder) findFitting(memory uint64) (rung, bool) {
	i := slices.IndexFunc(l, func(r rung) bool { return memory >= r.memory })
	if i < 0 {
		return rung{}, false
	}
	return l[i], true
}

type localModels struct {
	server  ollama
	offered *provider
	running bool
}

func prepareLocalModels(server ollama) *localModels {
	offered, running := server.prepareModelsForTheAgent()
	return &localModels{server: server, offered: offered, running: running}
}

func (*localModels) name() string { return "local" }

func (*localModels) installs() string { return "Ollama" }

func (local *localModels) question(env Env) (string, error) {
	_, err := exec.LookPath("ollama")
	installedButStopped := !local.running && err == nil
	fits, some := modelsBySize.findFitting(env.Memory)
	if local.offered != nil || installedButStopped || !some {
		return "", nil
	}
	doing := "Download"
	if !local.running {
		doing = "Install Ollama and"
	}
	return fmt.Sprintf("%s %s (%s) to keep working when Shannon is unreachable?", doing, fits.name, fits.size), nil
}

func (local *localModels) take(env Env) error {
	if !local.running {
		if err := installOllama(env, local.server); err != nil {
			return err
		}
	}
	fits, _ := modelsBySize.findFitting(env.Memory)
	fmt.Fprintf(env.Stderr, "Downloading %s; this can take a while.\n", fits.name)
	if err := local.server.pull(fits.name); err != nil {
		return fmt.Errorf("downloading %s: %w", fits.name, err)
	}
	local.offered, _ = local.server.prepareModelsForTheAgent()
	return nil
}

func (local *localModels) asOurProvider() ourProvider {
	return ourProvider{name: "local", offered: local.offered, heldAt: local.server.address()}
}

func installOllama(env Env, server ollama) error {
	if err := (installer{env.OllamaInstaller, "Ollama's"}).run(env); err != nil {
		return err
	}
	deadline := time.Now().Add(env.OllamaStartup)
	for !server.isRunning() {
		if time.Now().After(deadline) {
			return errors.New("it did not start")
		}
		time.Sleep(200 * time.Millisecond)
	}
	return nil
}

func canReach(shannon string, within time.Duration) bool {
	client := http.Client{
		Timeout:       within,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	response, err := client.Get(shannon)
	if err != nil {
		return false
	}
	response.Body.Close()
	return response.StatusCode < http.StatusInternalServerError
}
