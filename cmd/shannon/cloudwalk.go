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
	Reinstall: "brew reinstall --cask cloudwalksolutions/tap/shannon-cli",
}
