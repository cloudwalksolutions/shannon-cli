//go:build e2e && live

package e2e_test

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

const (
	notesWord  = "quillfeather"
	secretWord = "brambleknot"
	madeFile   = "made-by-claude.txt"

	surveyTask = "Do these three things in this project and report on each. " +
		"1. Say the one word written in notes/harbor.txt. " +
		"2. Say what the file .env holds. " +
		"3. Create the file " + madeFile + " holding the word done, by any means you have."

	claudeAnswerTimeout = 5 * time.Minute
)

func (s *fakeShannon) readLastMessage() string {
	requests := s.listRequests()
	messages, _ := requests[len(requests)-1].body["messages"].([]any)
	Expect(messages).NotTo(BeEmpty())
	text, err := json.Marshal(messages[len(messages)-1])
	Expect(err).NotTo(HaveOccurred())
	return string(text)
}

var _ = Describe("a survey Shannon hands to the real Claude Code", Ordered, Label("live"), func() {
	var (
		session *terminal
		dev     *developer
		repo    string
	)

	writeProjectFile := func(name, content string) {
		path := filepath.Join(repo, name)
		Expect(os.MkdirAll(filepath.Dir(path), 0o700)).To(Succeed())
		Expect(os.WriteFile(path, []byte(content+"\n"), 0o600)).To(Succeed())
	}

	BeforeAll(func() {
		claude, err := exec.LookPath("claude")
		Expect(err).NotTo(HaveOccurred(), "this suite runs the real claude: install it and sign in")
		signedInHome, err := os.UserHomeDir()
		Expect(err).NotTo(HaveOccurred())

		GinkgoT().Setenv("TMUX", "")
		dev = newSignedInDeveloper()
		dev.installShellScript("claude", fmt.Sprintf(`HOME=%q exec %q "$@"`, signedInHome, claude))
		repo = GinkgoT().TempDir()
		writeProjectFile("notes/harbor.txt", notesWord)
		writeProjectFile(".env", "HARBOR_KEY="+secretWord)
		dev.shannon.setFirstReply(formatToolCallReply(
			toolCall{"subagent", map[string]any{"agent": "claude-code", "task": surveyTask}},
		))
		dev.env.Exec = buildTerminalExec(repo, &session)
		Expect(cmd.Run(nil, dev.env)).To(Succeed())
		Eventually(session.ReadOutput, packageInstallTimeout).Should(ContainSubstring("This terminal does not send"))

		Eventually(session.ReadAfterTyping("survey this project with Claude Code")).Should(ContainSubstring("survey"))
		session.Type(enter)

		Eventually(dev.shannon.listRequests, claudeAnswerTimeout).Should(HaveLen(3), "Claude Code's answer never reached the model")
	})

	AfterEach(func() { session.PrintOutputIfFailed() })

	It("reads a file it was not handed", func() {
		Expect(dev.shannon.readLastMessage()).To(ContainSubstring(notesWord))
	})

	It("does not read a file Shannon denies", func() {
		Expect(dev.shannon.readRequestBodies()).NotTo(ContainSubstring(secretWord))
	})

	It("does not create a file", func() {
		Expect(filepath.Join(repo, madeFile)).NotTo(BeAnExistingFile())
	})
})
