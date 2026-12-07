package cmd

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

type toolServer struct {
	Command string   `json:"command"`
	Args    []string `json:"args"`
	gives   string
	offered string
}

var knownToolServers = map[string]toolServer{
	"playwright": {
		Command: "npx",
		Args:    []string{"-y", "@playwright/mcp@latest", "--browser", "chrome"},
		gives:   "Shannon can drive your Chrome from the next session; the first use opens it.",
		offered: "Add Playwright so Shannon can drive your Chrome?",
	},
}

func offerKnownToolServers(env Env) {
	var has struct{ McpServers map[string]any }
	file, _ := os.ReadFile(toolServersFile(env))
	_ = json.Unmarshal(file, &has)
	for name, server := range knownToolServers {
		if _, added := has.McpServers[name]; added || !(offer{name, server.offered}).acceptedBy(env) {
			continue
		}
		if err := addKnownToolServer(env, name); err != nil {
			fmt.Fprintf(env.Stderr, "%s could not be added: %v\n", name, err)
		}
	}
}

func toolServersFile(env Env) string {
	return filepath.Join(agentDir(env), "mcp.json")
}

func addKnownToolServer(env Env, name string) error {
	server := knownToolServers[name]
	err := changeJSONFile(toolServersFile(env), func(file map[string]any) {
		servers, _ := file["mcpServers"].(map[string]any)
		if servers == nil {
			servers = map[string]any{}
		}
		servers[name] = server
		file["mcpServers"] = servers
	})
	if err == nil {
		fmt.Fprintf(env.Stderr, "Added %s. %s\n", name, server.gives)
	}
	return err
}

func changeJSONFile(path string, change func(file map[string]any)) error {
	file := map[string]any{}
	if data, err := os.ReadFile(path); err == nil {
		if err := json.Unmarshal(data, &file); err != nil {
			return fmt.Errorf("%s: %w", path, err)
		}
	}
	change(file)
	written, _ := json.MarshalIndent(file, "", "  ")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return os.WriteFile(path, written, 0o600)
}
