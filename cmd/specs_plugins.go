package cmd

func newSpecPlugins() []specPlugin {
	treeSitter := &treeSitterReader{}
	return []specPlugin{
		{name: "ginkgo", reader: ginkgoReader{}, lister: ginkgoReport{}},
		{name: "gotest", reader: goTestReader{}},
		{name: "gherkin", reader: gherkinReader{}},
		{name: "vitest", lister: vitestList{}},
		{name: "pytest", lister: pytestCollection{}},
		{name: "treesitter", reader: treeSitter, settings: treeSitter},
	}
}
