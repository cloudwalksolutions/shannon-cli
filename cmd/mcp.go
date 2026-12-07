package cmd

import (
	"encoding/json"
	"errors"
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

func addKnownToolServerOrAskTheAgent(args []string, env Env) error {
	if len(args) == 3 && args[1] == "add" {
		if _, known := knownToolServers[args[2]]; known {
			return addKnownToolServer(env, args[2])
		}
	}
	return startSession(args, env)
}

type toolServerOffer struct{ server string }

func (offered toolServerOffer) name() string { return offered.server }

func (offered toolServerOffer) installs() string { return offered.server }

func (offered toolServerOffer) question(env Env) (string, error) {
	added, err := toolServersAdded(env)
	if _, has := added[offered.server]; has || err != nil {
		return "", err
	}
	return knownToolServers[offered.server].offered, nil
}

func (offered toolServerOffer) take(env Env) error {
	return addKnownToolServer(env, offered.server)
}

func toolServersAdded(env Env) (map[string]any, error) {
	var file struct{ McpServers map[string]any }
	path := toolServersFile(env)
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
