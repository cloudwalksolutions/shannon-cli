package cmd

import "path/filepath"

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

func (p provider) firstModelID() string {
	return p.Models[0].ID
}

type ourProvider struct {
	name    string
	offered *provider
	heldAt  string
}

func (our ourProvider) isHeldIn(held map[string]any) bool {
	return our.heldAt == "" || held["baseUrl"] == our.heldAt
}

func (folder agentFolder) keepOnlyTheseOfOurProviders(ours ...ourProvider) (leftAlone map[string]bool, err error) {
	leftAlone = map[string]bool{}
	err = changeJSONFile(folder.file("models.json"), func(file map[string]any) error {
		providers, err := takePart[map[string]any](file, "providers")
		if err != nil {
			return err
		}
		if providers == nil {
			providers = map[string]any{}
		}
		for _, our := range ours {
			held, _ := providers[our.name].(map[string]any)
			switch {
			case held != nil && !our.isHeldIn(held):
				leftAlone[our.name] = true
			case our.offered == nil:
				delete(providers, our.name)
			default:
				providers[our.name] = our.offered
			}
		}
		file["providers"] = providers
		return nil
	})
	return leftAlone, err
}
