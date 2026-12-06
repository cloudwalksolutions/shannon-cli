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

const factsOpening = `# %s

How to see this project for yourself, and what its code cannot tell you.
Nothing here repeats what the code already answers.
`

func factsDocument(name string, whereToLook []signpost) []byte {
	var document strings.Builder
	fmt.Fprintf(&document, factsOpening, name)
	if len(whereToLook) > 0 {
		document.WriteString("\n## Where to look\n\n")
	}
	for _, signpost := range whereToLook {
		fmt.Fprintf(&document, "- %s: `%s`\n", signpost.shows, signpost.file)
	}
	return []byte(document.String())
}
