package cmd

type Deployment struct {
	URL   string
	Model Model
}

type Model struct {
	ID             string
	ContextWindow  int
	ThinkingFormat string
	Images         bool
}
