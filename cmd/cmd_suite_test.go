package cmd_test

import (
	"testing"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

func TestCmd(t *testing.T) {
	RegisterFailHandler(Fail)
	RunSpecs(t, "shannon")
}

var exampleDeployment = cmd.Deployment{
	URL: "https://shannon.example.test",
	Model: cmd.Model{
		ID:             "acme-coder-1",
		ContextWindow:  131072,
		ThinkingFormat: "acme-thinking",
		Images:         true,
	},
	Repository: "acme/shannon-cli",
}

func buildDeployment(url string) cmd.Deployment {
	deployment := exampleDeployment
	deployment.URL = url
	return deployment
}
