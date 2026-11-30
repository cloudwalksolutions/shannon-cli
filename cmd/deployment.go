package cmd

import "fmt"

type Deployment struct {
	URL       string
	Model     Model
	Reinstall string
}

type Model struct {
	ID             string
	ContextWindow  int
	ThinkingFormat string
	Images         bool
}

func reportIncompleteInstall(deployment Deployment) error {
	return fmt.Errorf("incomplete install; run: %s", deployment.Reinstall)
}
