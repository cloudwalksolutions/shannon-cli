package cmd

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

type provider struct {
	BaseURL string            `json:"baseUrl"`
	API     string            `json:"api"`
	APIKey  string            `json:"apiKey"`
	Headers map[string]string `json:"headers,omitempty"`
	Compat  map[string]string `json:"compat,omitempty"`
	Models  []model           `json:"models"`
}

type model struct {
	ID            string   `json:"id"`
	Reasoning     bool     `json:"reasoning"`
	Input         []string `json:"input"`
	ContextWindow int      `json:"contextWindow"`
}

func buildShannonProvider(deployment Deployment, cloudflared string) provider {
	input := []string{"text"}
	if deployment.Model.Images {
		input = append(input, "image")
	}
	return provider{
		BaseURL: deployment.URL + "/openai",
		API:     "openai-completions",
		APIKey:  "!shannon token",
		Headers: map[string]string{"cf-access-token": `!"` + filepath.ToSlash(cloudflared) + `" access token -app=` + deployment.URL},
		Compat:  map[string]string{"thinkingFormat": deployment.Model.ThinkingFormat},
		Models: []model{{
			ID:            deployment.Model.ID,
			Reasoning:     true,
			Input:         input,
			ContextWindow: deployment.Model.ContextWindow,
		}},
	}
}

func keepOnlyTheseOfOurProviders(dir string, ours map[string]*provider) error {
	path := filepath.Join(dir, "models.json")
	file := map[string]any{}
	if data, err := os.ReadFile(path); err == nil {
		if err := json.Unmarshal(data, &file); err != nil {
			return fmt.Errorf("%s: %w", path, err)
		}
	}
	providers, _ := file["providers"].(map[string]any)
	if providers == nil {
		providers = map[string]any{}
	}
	for name, provider := range ours {
		if provider == nil {
			delete(providers, name)
		} else {
			providers[name] = provider
		}
	}
	file["providers"] = providers
	models, _ := json.MarshalIndent(file, "", "  ")
	return os.WriteFile(path, models, 0o600)
}
