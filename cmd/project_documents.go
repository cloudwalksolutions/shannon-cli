package cmd

import (
	"encoding/json"
	"fmt"
	"strings"
)

func runnersDocument(runners []runner) []byte {
	written, _ := json.MarshalIndent(map[string]any{"runners": runners}, "", "  ")
	return append(written, '\n')
}

func factsDocument(name string, runners []runner) []byte {
	var commands strings.Builder
	for _, runner := range runners {
		fmt.Fprintf(&commands, "- %s: `%s`\n", runner.Name, strings.Join(runner.Command, " "))
	}
	return fmt.Appendf(nil, "# %s\n\n## What this is\n\n## Commands\n\n%s\n## Where things live\n", name, &commands)
}
