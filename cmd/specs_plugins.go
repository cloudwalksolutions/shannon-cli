package cmd

import (
	"github.com/cloudwalksolutions/shannon-cli/cmd/specs"
	"github.com/cloudwalksolutions/shannon-cli/cmd/specs/gherkin"
	"github.com/cloudwalksolutions/shannon-cli/cmd/specs/ginkgo"
	"github.com/cloudwalksolutions/shannon-cli/cmd/specs/gotest"
	"github.com/cloudwalksolutions/shannon-cli/cmd/specs/pytest"
	"github.com/cloudwalksolutions/shannon-cli/cmd/specs/treesitter"
	"github.com/cloudwalksolutions/shannon-cli/cmd/specs/vitest"
)

func newSpecPlugins() []specs.Plugin {
	return []specs.Plugin{
		ginkgo.NewPlugin(),
		gotest.NewPlugin(),
		gherkin.NewPlugin(),
		vitest.NewPlugin(),
		pytest.NewPlugin(),
		treesitter.NewPlugin(),
	}
}
