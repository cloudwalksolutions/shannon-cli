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

const factsLayout = `# %s

How to see this project for yourself, and what its code cannot tell you.
Nothing here repeats what the code already answers.

## Where to look

%s
## What the code cannot tell you
`

func factsDocument(name string, whereToLook []signpost) []byte {
	var places strings.Builder
	for _, signpost := range whereToLook {
		fmt.Fprintf(&places, "- %s: `%s`\n", signpost.shows, signpost.file)
	}
	return fmt.Appendf(nil, factsLayout, name, &places)
}
