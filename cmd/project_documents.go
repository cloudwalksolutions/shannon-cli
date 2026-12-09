package cmd

import (
	"bytes"
	"fmt"

	"gopkg.in/yaml.v3"
)

func encodeYAML(settings any) []byte {
	var buffer bytes.Buffer
	encoder := yaml.NewEncoder(&buffer)
	encoder.SetIndent(2)
	_ = encoder.Encode(settings)
	return buffer.Bytes()
}

const agentsFileTemplate = `# %s

How to see this project for yourself, and what its code cannot tell you.
Nothing here repeats what the code already answers.
`

func formatAgentsFile(projectName string) []byte {
	return fmt.Appendf(nil, agentsFileTemplate, projectName)
}
