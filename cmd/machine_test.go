package cmd_test

import (
	"bytes"
	"path/filepath"
	"runtime"
	"strings"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	"github.com/cloudwalksolutions/shannon-cli/cmd"
)

type machine struct {
	cmd.Env
	input    string
	output   *bytes.Buffer
	launched *launch
}

func newMachine(openOffers ...string) *machine {
	home := GinkgoT().TempDir()
	installSpyAgent(home)
	installSpyCloudflared(home)
	Expect(cmd.DeclineOffersExcept(home, openOffers...)).To(Succeed())
	GinkgoT().Setenv("PATH", GinkgoT().TempDir())
	m := &machine{output: &bytes.Buffer{}}
	m.Env = cmd.Env{
		Home:       home,
		OS:         runtime.GOOS,
		Agent:      locateAgentDir(home),
		Deployment: exampleDeployment,
		Stdout:     m.output,
		Stderr:     m.output,
		Exec: func(argv0 string, argv, env []string) error {
			m.launched = &launch{argv0, argv, env}
			return nil
		},
	}
	return m
}

func (m *machine) typeAtTerminal(input string) {
	m.Interactive, m.input = true, input
}

func (m *machine) Run(args ...string) error {
	m.Stdin = strings.NewReader(m.input)
	return cmd.Run(args, m.Env)
}

func (m *machine) shannonPath(name ...string) string {
	return filepath.Join(append([]string{m.Home, ".shannon"}, name...)...)
}
