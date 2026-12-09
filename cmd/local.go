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
	localContextWindow = 65536
	variantPrefix      = "shannon-"
)

type ollama struct {
	url      string
	timeouts Timeouts
}

func (o ollama) baseURL() string {
	return o.url + "/v1"
}

func (o ollama) isRunning() bool {
	_, err := o.listModels()
	return err == nil
}

func (o ollama) pullModel(name string) error {
	return callJSON(noTimeout, o.url, "/api/pull", map[string]any{"model": name, "stream": false}, nil)
}

func (o ollama) listModels() ([]string, error) {
	var tags struct{ Models []struct{ Name string } }
	err := callJSON(o.timeouts.Quick, o.url, "/api/tags", nil, &tags)
	names := make([]string, len(tags.Models))
	for i, tag := range tags.Models {
		names[i] = tag.Name
	}
	return names, err
}

func (o ollama) fetchCapabilities(name string) []string {
	var shown struct{ Capabilities []string }
	_ = callJSON(o.timeouts.Quick, o.url, "/api/show", map[string]any{"model": name}, &shown)
	return shown.Capabilities
}

func (o ollama) createVariant(variant, from string) error {
	return callJSON(o.timeouts.Download, o.url, "/api/create", map[string]any{
		"model": variant, "from": from, "stream": false,
		"parameters": map[string]any{"num_ctx": localContextWindow},
	}, nil)
}

func (o ollama) buildProvider() (local *provider, isRunning bool) {
	installed, err := o.listModels()
	if err != nil {
		return nil, false
	}
	var models []model
	for _, name := range installed {
		if strings.HasPrefix(name, variantPrefix) {
			continue
		}
		capabilities := o.fetchCapabilities(name)
		if !slices.Contains(capabilities, "tools") {
			continue
		}
		variant := variantPrefix + name
		if !slices.Contains(installed, variant) && o.createVariant(variant, name) != nil {
			continue
		}
		models = append(models, buildLocalModel(variant, capabilities))
	}
	if len(models) == 0 {
		return nil, true
	}
	slices.SortStableFunc(models, func(a, b model) int { return modelsBySize.indexOf(a.ID) - modelsBySize.indexOf(b.ID) })
	return &provider{BaseURL: o.baseURL(), API: "openai-completions", APIKey: "local", Models: models}, true
}

func buildLocalModel(variant string, capabilities []string) model {
	input := []string{"text"}
	if slices.Contains(capabilities, "vision") {
		input = append(input, "image")
	}
	return model{
		ID:            variant,
		Reasoning:     slices.Contains(capabilities, "thinking"),
		Input:         input,
		ContextWindow: localContextWindow,
	}
}

type modelOption struct {
	name         string
	downloadSize string
	minMemory    uint64
}

type modelOptions []modelOption

var modelsBySize = modelOptions{
	{"qwen3.6:35b", "23GB", 48 << 30},
	{"qwen3.6:27b", "18GB", 32 << 30},
	{"qwen3:14b", "9GB", 24 << 30},
	{"qwen3:8b", "5GB", 16 << 30},
}

func (m modelOptions) indexOf(variant string) int {
	name := strings.TrimPrefix(variant, variantPrefix)
	if i := slices.IndexFunc(m, func(o modelOption) bool { return o.name == name }); i >= 0 {
		return i
	}
	return len(m)
}

func (m modelOptions) findFitting(memory uint64) (modelOption, bool) {
	i := slices.IndexFunc(m, func(o modelOption) bool { return memory >= o.minMemory })
	if i < 0 {
		return modelOption{}, false
	}
	return m[i], true
}

type localModels struct {
	server    ollama
	provider  *provider
	isRunning bool
}

func prepareLocalModels(server ollama) *localModels {
	provider, isRunning := server.buildProvider()
	return &localModels{server: server, provider: provider, isRunning: isRunning}
}

func (*localModels) name() string { return "local" }

func (*localModels) displayName() string { return "Ollama" }

func (l *localModels) buildQuestion(env Env) (string, error) {
	_, err := exec.LookPath("ollama")
	isInstalledButStopped := !l.isRunning && err == nil
	option, found := modelsBySize.findFitting(env.Memory)
	if l.provider != nil || isInstalledButStopped || !found {
		return "", nil
	}
	action := "Download"
	if !l.isRunning {
		action = "Install Ollama and"
	}
	return fmt.Sprintf("%s %s (%s) to keep working when Shannon is unreachable?", action, option.name, option.downloadSize), nil
}

func (l *localModels) install(env Env) error {
	if !l.isRunning {
		if err := installOllama(env, l.server); err != nil {
			return err
		}
	}
	option, _ := modelsBySize.findFitting(env.Memory)
	fmt.Fprintf(env.Stderr, "Downloading %s; this can take a while.\n", option.name)
	if err := l.server.pullModel(option.name); err != nil {
		return fmt.Errorf("downloading %s: %w", option.name, err)
	}
	l.provider, _ = l.server.buildProvider()
	return nil
}

func (l *localModels) toManagedProvider() managedProvider {
	return managedProvider{name: "local", provider: l.provider, baseURL: l.server.baseURL()}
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

func isReachable(url string, timeout time.Duration) bool {
	client := http.Client{
		Timeout:       timeout,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	response, err := client.Get(url)
	if err != nil {
		return false
	}
	response.Body.Close()
	return response.StatusCode < http.StatusInternalServerError
}
