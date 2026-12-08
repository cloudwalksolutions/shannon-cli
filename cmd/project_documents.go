package cmd

import (
	"bytes"
	"fmt"

	"gopkg.in/yaml.v3"
)

func runnersDocument(runners []runner) []byte {
	return settingsDocument(map[string]any{"runners": runners})
}

func settingsDocument(settings any) []byte {
	var written bytes.Buffer
	encoder := yaml.NewEncoder(&written)
	encoder.SetIndent(2)
	_ = encoder.Encode(settings)
	return written.Bytes()
}

const factsOpening = `# %s

How to see this project for yourself, and what its code cannot tell you.
Nothing here repeats what the code already answers.
`

func factsDocument(name string) []byte {
	return fmt.Appendf(nil, factsOpening, name)
}
