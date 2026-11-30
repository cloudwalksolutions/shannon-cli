package cmd

type Deployment struct {
	URL        string
	Model      Model
	Repository string
}

type Model struct {
	ID             string
	ContextWindow  int
	ThinkingFormat string
	Images         bool
}
