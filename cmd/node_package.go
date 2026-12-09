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

func (n nodePackage) detectManager() string {
	for _, lockfile := range lockfiles {
		if n.folder.has(lockfile.name) {
			return lockfile.manager
		}
	}
	return "npm"
}

func (n nodePackage) listScripts() []string {
	var manifest struct{ Scripts json.RawMessage }
	if json.Unmarshal([]byte(n.folder.readOrEmpty("package.json")), &manifest) != nil {
		return nil
	}
	return listKeys(manifest.Scripts)
}

func listKeys(object json.RawMessage) []string {
	decoder := json.NewDecoder(bytes.NewReader(object))
	if first, _ := decoder.Token(); first != json.Delim('{') {
		return nil
	}
	var keys []string
	for decoder.More() {
		key, _ := decoder.Token()
		var value json.RawMessage
		_ = decoder.Decode(&value)
		keys = append(keys, key.(string))
	}
	return keys
}
