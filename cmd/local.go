package cmd

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

const (
	localContext  = 65536
	variantPrefix = "shannon-"
)

func discoverLocalModels(ollama string) (local *provider, running bool) {
	var tags struct{ Models []struct{ Name string } }
	if call(ollama, "/api/tags", nil, &tags) != nil {
		return nil, false
	}
	installed := map[string]bool{}
	for _, tag := range tags.Models {
		installed[tag.Name] = true
	}
	var models []model
	for _, tag := range tags.Models {
		if strings.HasPrefix(tag.Name, variantPrefix) {
			continue
		}
		var shown struct{ Capabilities []string }
		_ = call(ollama, "/api/show", map[string]any{"model": tag.Name}, &shown)
		if !slices.Contains(shown.Capabilities, "tools") {
			continue
		}
		variant := variantPrefix + tag.Name
		if !installed[variant] && call(ollama, "/api/create", map[string]any{
			"model": variant, "from": tag.Name, "stream": false,
			"parameters": map[string]any{"num_ctx": localContext},
		}, nil) != nil {
			continue
		}
		input := []string{"text"}
		if slices.Contains(shown.Capabilities, "vision") {
			input = append(input, "image")
		}
		models = append(models, model{
			ID:            variant,
			Reasoning:     slices.Contains(shown.Capabilities, "thinking"),
			Input:         input,
			ContextWindow: localContext,
		})
	}
	if len(models) == 0 {
		return nil, true
	}
	slices.SortStableFunc(models, func(a, b model) int { return rank(a.ID) - rank(b.ID) })
	return &provider{BaseURL: ollama + "/v1", API: "openai-completions", APIKey: "local", Models: models}, true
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

func offerDownload(env Env) bool {
	declined := filepath.Join(env.Home, ".shannon", "local-declined")
	i := slices.IndexFunc(ladder, func(r rung) bool { return env.Memory >= r.memory })
	if _, err := os.Stat(declined); i < 0 || !env.Interactive || err == nil {
		return false
	}
	fmt.Fprintf(env.Stderr, "Download %s (%s) to keep working when Shannon is unreachable? [y/N] ", ladder[i].name, ladder[i].size)
	answer, _ := bufio.NewReader(env.Stdin).ReadString('\n')
	if strings.ToLower(strings.TrimSpace(answer)) != "y" {
		_ = os.WriteFile(declined, nil, 0o600)
		return false
	}
	fmt.Fprintf(env.Stderr, "Downloading %s; this can take a while.\n", ladder[i].name)
	return call(env.Ollama, "/api/pull", map[string]any{"model": ladder[i].name, "stream": false}, nil) == nil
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

func call(ollama, path string, body, out any) error {
	var response *http.Response
	var err error
	if body == nil {
		response, err = http.Get(ollama + path)
	} else {
		payload, _ := json.Marshal(body)
		response, err = http.Post(ollama+path, "application/json", bytes.NewReader(payload))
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
