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
	typed    string
	said     *bytes.Buffer
	launched *launch
}

func aMachineSetUpForShannon(stillToBeOffered ...string) *machine {
	home := GinkgoT().TempDir()
	installSpyAgent(home)
	installSpyCloudflared(home)
	Expect(cmd.DeclineEveryOfferBut(home, stillToBeOffered...)).To(Succeed())
	GinkgoT().Setenv("PATH", GinkgoT().TempDir())
	m := &machine{said: &bytes.Buffer{}}
	m.Env = cmd.Env{
		Home:       home,
		OS:         runtime.GOOS,
		Agent:      locateAgentDir(home),
		Deployment: example,
		Stdout:     m.said,
		Stderr:     m.said,
		Exec: func(argv0 string, argv, env []string) error {
			m.launched = &launch{argv0, argv, env}
			return nil
		},
	}
	return m
}

func (m *machine) atTheTerminalTypes(typed string) {
	m.Interactive, m.typed = true, typed
}

func (m *machine) Run(args ...string) error {
	m.Stdin = strings.NewReader(m.typed)
	return cmd.Run(args, m.Env)
}

func (m *machine) shannonsFile(name ...string) string {
	return filepath.Join(append([]string{m.Home, ".shannon"}, name...)...)
}
