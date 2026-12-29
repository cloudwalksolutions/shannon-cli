package cmd

// Deployment is the Shannon server a build of the CLI talks to, and where
// that build is released.
type Deployment struct {
	URL   string
	Model Model
	// Repository is the GitHub owner/name whose releases update the CLI.
	Repository string
	// TarsInstallCommand is suggested once to a user who has no tars. Empty
	// suggests nothing.
	TarsInstallCommand string
}

// Model is the model a Deployment serves to the agent.
type Model struct {
	ID             string
	ContextWindow  int
	ThinkingFormat string
	Images         bool
}
