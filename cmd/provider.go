package cmd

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

func buildShannonProvider(deployment Deployment, access cloudflared) provider {
	input := []string{"text"}
	if deployment.Model.Images {
		input = append(input, "image")
	}
	return provider{
		BaseURL: deployment.URL + "/openai",
		API:     "openai-completions",
		APIKey:  "!shannon token",
		Headers: map[string]string{"cf-access-token": access.formatTokenCommand(deployment.URL)},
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

type managedProvider struct {
	name     string
	provider *provider
	baseURL  string
}

func (m managedProvider) isManagedEntry(entry map[string]any) bool {
	return m.baseURL == "" || entry["baseUrl"] == m.baseURL
}

func (a agentFolder) syncProviders(managed ...managedProvider) (skipped map[string]bool, err error) {
	skipped = map[string]bool{}
	err = updateJSONFile(a.path("models.json"), func(file map[string]any) error {
		providers, err := readOrCreateSection(file, "providers")
		if err != nil {
			return err
		}
		for _, m := range managed {
			entry, _ := providers[m.name].(map[string]any)
			switch {
			case entry != nil && !m.isManagedEntry(entry):
				skipped[m.name] = true
			case m.provider == nil:
				delete(providers, m.name)
			default:
				providers[m.name] = m.provider
			}
		}
		return nil
	})
	return skipped, err
}
