package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
)

type toolServer struct {
	Command      string   `json:"command"`
	Args         []string `json:"args"`
	addedMessage string
	question     string
}

var knownToolServers = map[string]toolServer{
	"playwright": {
		Command:      "npx",
		Args:         []string{"-y", "@playwright/mcp@latest", "--browser", "chrome"},
		addedMessage: "Shannon can drive your Chrome from the next session; the first use opens it.",
		question:     "Add Playwright so Shannon can drive your Chrome?",
	},
}

func runMCP(args []string, env Env) error {
	if len(args) == 3 && args[1] == "add" {
		if _, known := knownToolServers[args[2]]; known {
			return addKnownToolServer(env, args[2])
		}
	}
	return startSession(args, env)
}

type toolServerOffer struct{ server string }

func (o toolServerOffer) name() string { return o.server }

func (o toolServerOffer) displayName() string { return o.server }

func (o toolServerOffer) buildQuestion(env Env) (string, error) {
	added, err := readToolServers(env)
	if _, has := added[o.server]; has || err != nil {
		return "", err
	}
	return knownToolServers[o.server].question, nil
}

func (o toolServerOffer) install(env Env) error {
	return addKnownToolServer(env, o.server)
}

func readToolServers(env Env) (map[string]any, error) {
	var file struct{ McpServers map[string]any }
	path := locateToolServersFile(env)
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err == nil {
		err = json.Unmarshal(data, &file)
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return file.McpServers, nil
}

func locateToolServersFile(env Env) string {
	return env.shannonHome().agentFolder().path("mcp.json")
}

func addKnownToolServer(env Env, name string) error {
	server := knownToolServers[name]
	err := updateJSONFile(locateToolServersFile(env), func(file map[string]any) error {
		servers, err := readOrCreateSection(file, "mcpServers")
		if err != nil {
			return err
		}
		servers[name] = server
		return nil
	})
	if err == nil {
		fmt.Fprintf(env.Stderr, "Added %s. %s\n", name, server.addedMessage)
	}
	return err
}
