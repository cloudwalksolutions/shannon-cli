package main

import "github.com/cloudwalksolutions/shannon-cli/cmd"

var cloudwalk = cmd.Deployment{
	URL: "https://shannon.cloudwalksolutions.ai",
	Model: cmd.Model{
		ID:             "qwen3.6-35b-a3b",
		ContextWindow:  262144,
		ThinkingFormat: "qwen-chat-template",
		Images:         true,
	},
	Repository:         "cloudwalksolutions/shannon-cli",
	TarsInstallCommand: "curl -fsSL https://cloudwalksolutions.dev/tars | sh",
}
