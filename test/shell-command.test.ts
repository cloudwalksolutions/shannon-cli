import { describe, expect, it } from "vitest";
import { readShell } from "../cmd/agent/lib/shell-command.ts";

describe("a shell command, read into the commands it runs", () => {
  it("holds nothing when nothing was typed", () => {
    expect([readShell(""), readShell("  \n ")]).toEqual([{ commands: [] }, { commands: [] }]);
  });

  it("keeps quoted text as one word, whatever operators and commands it mentions", () => {
    expect(
      readShell(`git commit -m "fix: a->b.go; stop using sed -i" --no-verify`).commands,
    ).toEqual([
      {
        name: "git",
        given: ["commit", "-m", "fix: a->b.go; stop using sed -i", "--no-verify"],
        writesTo: [],
      },
    ]);
  });

  it("says it cannot be read when a quote, a substitution or a subshell is never closed", () => {
    expect({
      doubleQuote: readShell(`echo "done > main.go`).unreadable,
      singleQuote: readShell("echo 'done > main.go").unreadable,
      substitution: readShell("echo $(date").unreadable,
      backticks: readShell("echo `date").unreadable,
      subshell: readShell("(cd web; ls").unreadable,
    }).toEqual({
      doubleQuote: "a quote is never closed",
      singleQuote: "a quote is never closed",
      substitution: "a ) is never closed",
      backticks: "a ` is never closed",
      subshell: "a ) is never closed",
    });
  });

  it("reads past a comment and a trailing backslash without taking either for a command", () => {
    const run = (typed: string) =>
      readShell(typed).commands.map(({ name, given }) => [name, ...given].join(" "));

    expect({
      comment: run("go test ./... # > main.go; rm -rf /\necho after"),
      onlyAComment: run("# nothing to run"),
      trailingBackslash: run("echo abc\\"),
      continuedLine: run("go test \\\n  ./..."),
    }).toEqual({
      comment: ["go test ./...", "echo after"],
      onlyAComment: [],
      trailingBackslash: ["echo abc"],
      continuedLine: ["go test ./..."],
    });
  });

  it("reads each command of a chain, a pipe, a subshell and a substitution", () => {
    const named = (typed: string) => readShell(typed).commands.map((command) => command.name);

    expect({
      chain: named("cd web && npm test; echo done || echo failed"),
      pipe: named("go run ./gen | tee out"),
      lines: named("make\nmake test"),
      background: named("serve & wait"),
      subshell: named("(cd web; ls)"),
      substitution: named('echo "$(date) `whoami`" $(pwd)'),
    }).toEqual({
      chain: ["cd", "npm", "echo", "echo"],
      pipe: ["go", "tee"],
      lines: ["make", "make"],
      background: ["serve", "wait"],
      subshell: ["cd", "ls"],
      substitution: ["echo", "date", "whoami", "pwd"],
    });
  });

  it("knows what each command writes to through a redirect, however it is spelled, and not what it only reads or joins", () => {
    const written = (typed: string) => readShell(typed).commands.map((command) => command.writesTo);

    expect({
      plain: written("echo done > main.go"),
      append: written("cat patch >>README.md"),
      forced: written("echo x >| main.go"),
      both: written("go build &> build.log"),
      numbered: written("go test ./... 2>errors.txt 1> out.txt"),
      quoted: written(`echo x > "my file.go"`),
      inSubshell: written("(echo x > a.rs)"),
      eachOfAChain: written("echo x > main.go; echo y > /dev/null"),
      joined: written("go test ./... > out.txt 2>&1"),
      read: written("sort < names.txt"),
      keptAsGiven: readShell("echo x > main.go extra").commands[0].given,
    }).toEqual({
      plain: [["main.go"]],
      append: [["README.md"]],
      forced: [["main.go"]],
      both: [["build.log"]],
      numbered: [["errors.txt", "out.txt"]],
      quoted: [["my file.go"]],
      inSubshell: [["a.rs"]],
      eachOfAChain: [["main.go"], ["/dev/null"]],
      joined: [["out.txt"]],
      read: [[]],
      keptAsGiven: ["x", "extra"],
    });
  });

  it("names a command for the program it runs, whatever path, escape or setting it is written with", () => {
    const run = (typed: string) =>
      readShell(typed).commands.map(({ name, given }) => [name, ...given].join(" "));

    expect({
      path: run("/usr/bin/sed -n 1p a"),
      escaped: run("\\sed -n 1p a"),
      quoted: run('"sed" -n 1p a'),
      withSettings: run("LC_ALL=C TZ=UTC sort names"),
      onlySettings: run("DEBUG=1"),
    }).toEqual({
      path: ["sed -n 1p a"],
      escaped: ["sed -n 1p a"],
      quoted: ["sed -n 1p a"],
      withSettings: ["sort names"],
      onlySettings: [],
    });
  });

  it("reads the command that another command is asked to run, and the commands in a script handed to a shell", () => {
    const named = (typed: string) => readShell(typed).commands.map((command) => command.name);

    expect({
      sudo: named("sudo -u dev sed -i s/a/b/ f"),
      env: named("env LC_ALL=C sed -i s/a/b/ f"),
      xargs: named("git ls-files | xargs -n 1 sed -i s/a/b/"),
      timed: named("time nohup nice -n 5 timeout 30 command sed -i s/a/b/ f"),
      find: named("find . -name '*.go' -exec sed -i s/a/b/ {} +"),
      shell: named(`sh -c "cd web && sed -i s/a/b/ f"`),
      loginShell: named("bash -lc 'sed -i s/a/b/ f'"),
      evaluated: named(`eval "sed -i s/a/b/ f"`),
      npx: named(`npx tsx -e "x"`),
    }).toEqual({
      sudo: ["sudo", "sed"],
      env: ["env", "sed"],
      xargs: ["git", "xargs", "sed"],
      timed: ["time", "nohup", "nice", "timeout", "command", "sed"],
      find: ["find", "sed"],
      shell: ["sh", "cd", "sed"],
      loginShell: ["bash", "sed"],
      evaluated: ["eval", "sed"],
      npx: ["npx", "tsx"],
    });
  });

  it("gives a command the text a here-document feeds it, and reads none of that text as commands", () => {
    const script =
      "python3 - <<'EOF'\nopen('a.py', 'w').write('x'); rm -rf /\nEOF\ncat > main.go <<-END\n\tpackage main\n\tEND\necho after";

    expect(readShell(script).commands).toEqual([
      {
        name: "python3",
        given: ["-"],
        writesTo: [],
        fed: "open('a.py', 'w').write('x'); rm -rf /\n",
      },
      { name: "cat", given: [], writesTo: ["main.go"], fed: "\tpackage main\n" },
      { name: "echo", given: ["after"], writesTo: [] },
    ]);
  });

  it("says it cannot be read when a here-document never ends", () => {
    expect(readShell("cat <<EOF\nnever ended")).toEqual({
      commands: [],
      unreadable: "a here-document is never ended",
    });
  });
});
