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

var example = cmd.Deployment{
	URL: "https://shannon.example.test",
	Model: cmd.Model{
		ID:             "acme-coder-1",
		ContextWindow:  131072,
		ThinkingFormat: "acme-thinking",
		Images:         true,
	},
	Reinstall: "acme reinstall shannon",
}

func deployTo(url string) cmd.Deployment {
	deployment := example
	deployment.URL = url
	return deployment
}
