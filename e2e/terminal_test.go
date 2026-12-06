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
	keyboard *os.File
	reading  sync.Mutex
	drawn    bytes.Buffer
}

func runInTerminal(program *exec.Cmd) (*terminal, error) {
	keyboard, err := pty.StartWithSize(program, &pty.Winsize{Cols: 120, Rows: 40})
	if err != nil {
		return nil, err
	}
	session := &terminal{keyboard: keyboard}
	DeferCleanup(func() {
		session.ShowEverythingDrawnIfTheSpecFailed()
		_ = program.Process.Kill()
		_ = program.Wait()
		keyboard.Close()
	})
	go session.keepReading()
	return session, nil
}

func (t *terminal) keepReading() {
	chunk := make([]byte, 4096)
	for {
		n, err := t.keyboard.Read(chunk)
		t.reading.Lock()
		t.drawn.Write(chunk[:n])
		t.reading.Unlock()
		if err != nil {
			return
		}
	}
}

func (t *terminal) Type(keys ...string) {
	_, err := t.keyboard.WriteString(strings.Join(keys, ""))
	Expect(err).NotTo(HaveOccurred(), "the agent is no longer reading its terminal")
}

type cell struct{ column, row int }

func (t *terminal) Click(at cell) {
	t.Type(fmt.Sprintf("\x1b[<0;%d;%dM\x1b[<0;%d;%dm", at.column, at.row, at.column, at.row))
}

func (t *terminal) DoubleClick(at cell) {
	t.Click(at)
	t.Click(at)
}

func (t *terminal) ShowEverythingDrawnIfTheSpecFailed() {
	if t != nil && CurrentSpecReport().Failed() {
		GinkgoWriter.Println("Everything the terminal drew:\n" + t.EverythingDrawn())
	}
}

func (t *terminal) EverythingDrawn() string {
	return t.drawnSince(0)
}

func (t *terminal) DrawnAfter(act func()) func() string {
	before := t.drawnSoFar()
	act()
	return func() string { return t.drawnSince(before) }
}

func (t *terminal) DrawnAfterTyping(keys ...string) func() string {
	return t.DrawnAfter(func() { t.Type(keys...) })
}

func (t *terminal) DrawnAfterClicking(at cell) func() string {
	return t.DrawnAfter(func() { t.Click(at) })
}

func (t *terminal) DrawnAfterDoubleClicking(at cell) func() string {
	return t.DrawnAfter(func() { t.DoubleClick(at) })
}

func (t *terminal) drawnSoFar() int {
	t.reading.Lock()
	defer t.reading.Unlock()
	return t.drawn.Len()
}

func (t *terminal) drawnSince(start int) string {
	t.reading.Lock()
	defer t.reading.Unlock()
	return escapeCodes.ReplaceAllString(t.drawn.String()[start:], "")
}
