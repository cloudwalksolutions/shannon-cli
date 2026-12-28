package cmd

import (
	"embed"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"gopkg.in/yaml.v3"
)

//go:embed all:skills
var skillFiles embed.FS

func installSkills(args []string, env Env) error {
	if !slices.Equal(args[1:], []string{"install"}) {
		return fmt.Errorf("shannon skills takes only install, as in shannon skills install: %s", strings.Join(args[1:], " "))
	}
	for _, target := range loadSkillTargets() {
		if !target.isWanted(env.Home) {
			continue
		}
		for _, shipped := range listShippedSkills() {
			installed, err := shipped.installIn(filepath.Join(env.Home, filepath.FromSlash(target.Folder)))
			if err != nil {
				return fmt.Errorf("could not install the skill %s in %s: %w", shipped, installed, err)
			}
			fmt.Fprintf(env.Stdout, "Installed the skill %s in %s\n", shipped, installed)
		}
	}
	return nil
}

type skillTarget struct {
	Folder string
	Needs  string
}

func loadSkillTargets() []skillTarget {
	var settings struct{ Targets []skillTarget }
	written, _ := skillFiles.ReadFile("skills/targets.yaml")
	_ = yaml.Unmarshal(written, &settings)
	return settings.Targets
}

func (t skillTarget) isWanted(home string) bool {
	return t.Needs == "" || project(home).has(t.Needs)
}

type shippedSkill string

func listShippedSkills() []shippedSkill {
	var skills []shippedSkill
	entries, _ := skillFiles.ReadDir("skills")
	for _, each := range entries {
		if each.IsDir() {
			skills = append(skills, shippedSkill(each.Name()))
		}
	}
	return skills
}

func (s shippedSkill) installIn(skillsFolder string) (installed string, err error) {
	installed = filepath.Join(skillsFolder, string(s))
	if err := os.RemoveAll(installed); err != nil {
		return installed, err
	}
	files, _ := fs.Sub(skillFiles, "skills/"+string(s))
	return installed, os.CopyFS(installed, files)
}
