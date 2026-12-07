package cmd

import (
	"bytes"
	"encoding/json"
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

type ollama string

func (server ollama) isRunning() bool {
	return call(string(server), "/api/tags", nil, nil) == nil
}

func (server ollama) pull(name string) error {
	return call(string(server), "/api/pull", map[string]any{"model": name, "stream": false}, nil)
}

func (server ollama) installed() ([]string, error) {
	var tags struct{ Models []struct{ Name string } }
	err := call(string(server), "/api/tags", nil, &tags)
	names := make([]string, len(tags.Models))
	for i, tag := range tags.Models {
		names[i] = tag.Name
	}
	return names, err
}

func (server ollama) capabilitiesOf(name string) []string {
	var shown struct{ Capabilities []string }
	_ = call(string(server), "/api/show", map[string]any{"model": name}, &shown)
	return shown.Capabilities
}

func (server ollama) createWithRoomForAnAgent(variant, from string) error {
	return call(string(server), "/api/create", map[string]any{
		"model": variant, "from": from, "stream": false,
		"parameters": map[string]any{"num_ctx": localContext},
	}, nil)
}

func (server ollama) prepareModelsForTheAgent() (local *provider, running bool) {
	installed, err := server.installed()
	if err != nil {
		return nil, false
	}
	var models []model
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
		input := []string{"text"}
		if slices.Contains(capabilities, "vision") {
			input = append(input, "image")
		}
		models = append(models, model{
			ID:            variant,
			Reasoning:     slices.Contains(capabilities, "thinking"),
			Input:         input,
			ContextWindow: localContext,
		})
	}
	if len(models) == 0 {
		return nil, true
	}
	slices.SortStableFunc(models, func(a, b model) int { return rank(a.ID) - rank(b.ID) })
	return &provider{BaseURL: string(server) + "/v1", API: "openai-completions", APIKey: "local", Models: models}, true
}

type rung struct {
	name   string
	size   string
	memory uint64
}

var ladder = []rung{
	{"qwen3.6:35b", "23GB", 48 << 30},
	{"qwen3.6:27b", "18GB", 32 << 30},
	{"qwen3:14b", "9GB", 24 << 30},
	{"qwen3:8b", "5GB", 16 << 30},
}

func rank(variant string) int {
	name := strings.TrimPrefix(variant, variantPrefix)
	if i := slices.IndexFunc(ladder, func(r rung) bool { return r.name == name }); i >= 0 {
		return i
	}
	return len(ladder)
}

type localModelsOffer struct {
	hasModels     bool
	ollamaRunning bool
	downloaded    bool
}

func (*localModelsOffer) name() string { return "local" }

func (*localModelsOffer) installs() string { return "Ollama" }

func (offered *localModelsOffer) question(env Env) (string, error) {
	_, err := exec.LookPath("ollama")
	installedButStopped := !offered.ollamaRunning && err == nil
	fits, some := modelThatFits(env.Memory)
	if offered.hasModels || installedButStopped || !some {
		return "", nil
	}
	doing := "Download"
	if !offered.ollamaRunning {
		doing = "Install Ollama and"
	}
	return fmt.Sprintf("%s %s (%s) to keep working when Shannon is unreachable?", doing, fits.name, fits.size), nil
}

func (offered *localModelsOffer) take(env Env) error {
	if !offered.ollamaRunning {
		if err := installOllama(env); err != nil {
			return err
		}
	}
	fits, _ := modelThatFits(env.Memory)
	fmt.Fprintf(env.Stderr, "Downloading %s; this can take a while.\n", fits.name)
	offered.downloaded = ollama(env.Ollama).pull(fits.name) == nil
	return nil
}

func modelThatFits(memory uint64) (rung, bool) {
	i := slices.IndexFunc(ladder, func(r rung) bool { return memory >= r.memory })
	if i < 0 {
		return rung{}, false
	}
	return ladder[i], true
}

func installOllama(env Env) error {
	if err := runInstaller(env, env.OllamaInstaller, "Ollama's"); err != nil {
		return err
	}
	deadline := time.Now().Add(env.OllamaStartup)
	for !ollama(env.Ollama).isRunning() {
		if time.Now().After(deadline) {
			return errors.New("it did not start")
		}
		time.Sleep(200 * time.Millisecond)
	}
	return nil
}

func canReach(shannon string) bool {
	client := http.Client{
		Timeout:       3 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	response, err := client.Get(shannon)
	if err != nil {
		return false
	}
	response.Body.Close()
	return response.StatusCode < http.StatusInternalServerError
}

func call(base, path string, body, out any) error {
	var response *http.Response
	var err error
	if body == nil {
		response, err = http.Get(base + path)
	} else {
		payload, _ := json.Marshal(body)
		response, err = http.Post(base+path, "application/json", bytes.NewReader(payload))
	}
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return errors.New(response.Status)
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(response.Body).Decode(out)
}
