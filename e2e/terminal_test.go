//go:build e2e

package e2e_test

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"sync"

	"github.com/creack/pty"
	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"
)

var escapeCodes = regexp.MustCompile(`\x1b(\[[0-9;?<>=]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)|[()][0-9A-Za-z]|[=>78])`)

type terminal struct {
	ptyFile *os.File
	mu      sync.Mutex
	output  bytes.Buffer
}

func runInTerminal(program *exec.Cmd) (*terminal, error) {
	ptyFile, err := pty.StartWithSize(program, &pty.Winsize{Cols: 120, Rows: 40})
	if err != nil {
		return nil, err
	}
	session := &terminal{ptyFile: ptyFile}
	DeferCleanup(func() {
		session.PrintOutputIfFailed()
		_ = program.Process.Kill()
		_ = program.Wait()
		ptyFile.Close()
	})
	go session.copyOutput()
	return session, nil
}

func (t *terminal) copyOutput() {
	chunk := make([]byte, 4096)
	for {
		n, err := t.ptyFile.Read(chunk)
		t.mu.Lock()
		t.output.Write(chunk[:n])
		t.mu.Unlock()
		if err != nil {
			return
		}
	}
}

func (t *terminal) Type(keys ...string) {
	_, err := t.ptyFile.WriteString(strings.Join(keys, ""))
	Expect(err).NotTo(HaveOccurred(), "the agent is no longer reading its terminal")
}

type cell struct{ column, row int }

func (t *terminal) Click(at cell) {
	t.Type(fmt.Sprintf("\x1b[<0;%d;%dM\x1b[<0;%d;%dm", at.column, at.row, at.column, at.row))
}

func (t *terminal) Drag(from, to cell) {
	t.Type(fmt.Sprintf("\x1b[<0;%d;%dM\x1b[<32;%d;%dM\x1b[<0;%d;%dm",
		from.column, from.row, to.column, to.row, to.column, to.row))
}

func (t *terminal) DoubleClick(at cell) {
	t.Click(at)
	t.Click(at)
}

func (t *terminal) PrintOutputIfFailed() {
	if t != nil && CurrentSpecReport().Failed() {
		GinkgoWriter.Println("Everything the terminal drew:\n" + t.ReadOutput())
	}
}

func (t *terminal) ReadOutput() string {
	return t.readOutputFrom(0)
}

func (t *terminal) ReadAfter(act func()) func() string {
	start := t.measureOutput()
	act()
	return func() string { return t.readOutputFrom(start) }
}

func (t *terminal) ReadAfterTyping(keys ...string) func() string {
	return t.ReadAfter(func() { t.Type(keys...) })
}

func (t *terminal) ReadAfterClicking(at cell) func() string {
	return t.ReadAfter(func() { t.Click(at) })
}

func (t *terminal) ReadAfterDoubleClicking(at cell) func() string {
	return t.ReadAfter(func() { t.DoubleClick(at) })
}

func (t *terminal) measureOutput() int {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.output.Len()
}

func (t *terminal) readOutputFrom(start int) string {
	return escapeCodes.ReplaceAllString(t.readRawOutputFrom(start), "")
}

func (t *terminal) ReadRawAfterTyping(keys ...string) func() string {
	start := t.measureOutput()
	t.Type(keys...)
	return func() string { return t.readRawOutputFrom(start) }
}

func (t *terminal) readRawOutputFrom(start int) string {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.output.String()[start:]
}
