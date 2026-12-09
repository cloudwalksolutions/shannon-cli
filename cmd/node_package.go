package cmd

import (
	"bytes"
	"encoding/json"
)

type nodePackage struct{ folder folder }

var lockfiles = []struct{ name, manager string }{
	{"pnpm-lock.yaml", "pnpm"},
	{"yarn.lock", "yarn"},
	{"bun.lock", "bun"},
}

func (n nodePackage) manager() string {
	for _, lockfile := range lockfiles {
		if n.folder.has(lockfile.name) {
			return lockfile.manager
		}
	}
	return "npm"
}

func (n nodePackage) scripts() []string {
	var manifest struct{ Scripts json.RawMessage }
	if json.Unmarshal([]byte(n.folder.readOrEmpty("package.json")), &manifest) != nil {
		return nil
	}
	return keysInOrder(manifest.Scripts)
}

func keysInOrder(object json.RawMessage) []string {
	entries := json.NewDecoder(bytes.NewReader(object))
	if opening, _ := entries.Token(); opening != json.Delim('{') {
		return nil
	}
	var keys []string
	for entries.More() {
		key, _ := entries.Token()
		var value json.RawMessage
		_ = entries.Decode(&value)
		keys = append(keys, key.(string))
	}
	return keys
}
