package cmd

import (
	"encoding/json"
	"fmt"
)

func runnersDocument(runners []runner) []byte {
	written, _ := json.MarshalIndent(map[string]any{"runners": runners}, "", "  ")
	return append(written, '\n')
}

const factsOpening = `# %s

How to see this project for yourself, and what its code cannot tell you.
Nothing here repeats what the code already answers.
`

func factsDocument(name string) []byte {
	return fmt.Appendf(nil, factsOpening, name)
}
