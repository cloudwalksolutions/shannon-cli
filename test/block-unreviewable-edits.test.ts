import { copyFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import editGuard, {
  denialReason,
  loadRules,
  USE_TOOLS,
} from "../cmd/agent/extensions/block-unreviewable-edits.ts";
import { loadExtension } from "./extension.ts";

const agentDir = resolve(import.meta.dirname, "../cmd/agent");
const shipped = loadRules(resolve(agentDir, "edit-guard.json"));

type ToolCall = { toolName: string; input: object };

function onToolCall(call: ToolCall, installedIn = agentDir) {
  vi.stubEnv("PI_CODING_AGENT_DIR", installedIn);
  return loadExtension(editGuard).handlerOf<(event: ToolCall) => Promise<unknown>>("tool_call")(
    call,
  );
}

describe("the shipped edit guard rules", () => {
  it("block each way of changing a file that leaves no reviewable diff, saying which", () => {
    const blocked = (command: string) =>
      denialReason(command, shipped)?.replace(`. ${USE_TOOLS}`, "");

    expect({
      sed: blocked("sed -i s/red/green/ notes.txt"),
      sedAfterCd: blocked("cd web && gsed --in-place s/a/b/ app.ts"),
      perl: blocked("perl -pi -e 's/a/b/' main.go"),
      awk: blocked("gawk -i inplace '{print}' main.go"),
      script: blocked("python3 -c \"open('main.py', 'w').write('x')\""),
      nodeScript: blocked("node -e \"require('fs').writeFileSync('a.ts', '')\""),
      redirect: blocked("echo done > main.go"),
      append: blocked("cat patch >> README.md"),
      tee: blocked("go run ./gen | tee -a schema.json"),
    }).toEqual({
      sed: "Blocked: sed in-place edit",
      sedAfterCd: "Blocked: sed in-place edit",
      perl: "Blocked: perl/ruby in-place edit",
      awk: "Blocked: awk in-place edit",
      script: "Blocked: script that writes files",
      nodeScript: "Blocked: script that writes files",
      redirect: "Blocked: shell redirect over a source file",
      append: "Blocked: shell redirect over a source file",
      tee: "Blocked: command that writes over a source file",
    });
  });

  it("block sed's in-place edit however the command and its flag are written", () => {
    const edits = [
      "sed -E -i s/a/b/ main.go",
      "sed -e s/a/b/ -i main.go",
      "sed 's/a/b/' -i main.go",
      "sed -n --in-place p main.go",
      "sed -i.bak s/a/b/ main.go",
      "sed -Ei s/a/b/ main.go",
      "/usr/bin/sed -i s/a/b/ main.go",
      "\\sed -i s/a/b/ main.go",
      '"sed" -i s/a/b/ main.go',
      'sh -c "sed -i s/a/b/ main.go"',
      "find . -name '*.go' -exec sed -i s/a/b/ {} +",
      "git ls-files | xargs sed -i s/a/b/",
      "echo $(sed -i s/a/b/ main.go)",
    ];

    expect(
      edits.filter(
        (command) => !denialReason(command, shipped)?.startsWith("Blocked: sed in-place edit"),
      ),
    ).toEqual([]);
  });

  it("block perl's, ruby's and awk's in-place edits however their flags are written, and editors run as scripts", () => {
    const blocked = (command: string) =>
      denialReason(command, shipped)?.replace(`. ${USE_TOOLS}`, "");

    expect({
      perlAfterARecordSeparator: blocked("perl -0pi -e 's/a/b/' main.go"),
      perlWithItsFlagApart: blocked("perl -0777 -i -pe 's/a/b/' main.go"),
      perlWithItsFlagLast: blocked("perl -pe s/a/b/ -i main.go"),
      perlKeepingABackup: blocked("perl -i.bak -pe 1 main.go"),
      ruby: blocked("ruby -pi -e 'gsub(/a/, \"b\")' main.rb"),
      awkByItsLongOption: blocked("gawk --include=inplace 1 main.go"),
      awkJoined: blocked("awk -iinplace 1 main.go"),
      ed: blocked("ed -s main.go"),
      ex: blocked("ex -sc '%s/a/b/|x' main.go"),
      perlLoadingAModule: blocked("perl -Mstrict -e 'print 1'"),
      perlIncludingAFolder: blocked("perl -Ilib script.pl"),
      rubyRequiring: blocked("ruby -rminitest/autorun test.rb"),
      awkPrinting: blocked("awk '{print $1}' names.txt"),
    }).toEqual({
      perlAfterARecordSeparator: "Blocked: perl/ruby in-place edit",
      perlWithItsFlagApart: "Blocked: perl/ruby in-place edit",
      perlWithItsFlagLast: "Blocked: perl/ruby in-place edit",
      perlKeepingABackup: "Blocked: perl/ruby in-place edit",
      ruby: "Blocked: perl/ruby in-place edit",
      awkByItsLongOption: "Blocked: awk in-place edit",
      awkJoined: "Blocked: awk in-place edit",
      ed: "Blocked: editor run as a script",
      ex: "Blocked: editor run as a script",
      perlLoadingAModule: undefined,
      perlIncludingAFolder: undefined,
      rubyRequiring: undefined,
      awkPrinting: undefined,
    });
  });

  it("block a script that writes files when it is handed over as text, and leave a script file or a search alone", () => {
    const writes = [
      "python -c \"open('a.py',mode='w').write('x')\"",
      "python3.12 -c \"open('a.py','w').write('x')\"",
      "python3 -c \"import shutil; shutil.copy('/var/a','main.py')\"",
      "python3 -c \"f=open('a.py','r+'); f.write('x')\"",
      "node -e \"require('fs').copyFileSync('a','b.ts')\"",
      "node -e \"require('fs').renameSync('a','b.ts')\"",
      "node --eval \"require('fs').createWriteStream('a.ts')\"",
      "npx tsx -e \"writeFileSync('a.ts','')\"",
      "php -r \"file_put_contents('a.php','x');\"",
      "python3 - <<'EOF'\nfrom pathlib import Path\nPath('a.py').write_text('x')\nEOF",
    ];
    const reads = [
      "node --test test/writeFile.test.js",
      "node build.js && grep -n writeFile src/a.ts",
      "python3 manage.py test; grep -rn write_text .",
      "python3 -c \"print(open('main.py').read())\"",
    ];
    const denied = (command: string) =>
      denialReason(command, shipped)?.startsWith("Blocked: script that writes files");

    expect({
      missed: writes.filter((command) => !denied(command)),
      wronglyBlocked: reads.filter(denied),
    }).toEqual({
      missed: [],
      wronglyBlocked: [],
    });
  });

  it("block a write over a source file by its own target, whatever else the command touches, and leave text that only looks like one", () => {
    const writes = [
      "cat /tmp/patch > main.go",
      "go test ./... 2>/dev/null > main.go",
      "echo x > main.go; echo y > /dev/null",
      "echo x > main.go # /tmp/",
      "echo x >| main.go",
      "(echo x > a.rs)",
      'echo x > "my file.go"',
      "echo all: > Makefile",
      "echo FROM scratch > Dockerfile",
      "go mod graph > go.mod",
      "echo x > App.vue",
      "tee -- main.go",
      "tee --append main.go",
      "tee /var/log/x main.go",
      "dd if=/tmp/x of=main.go",
      "curl -sL https://example.test/a -o main.go",
      "curl --output=main.go https://example.test/a",
      "wget -O main.go https://example.test/a",
      "truncate -s 0 main.go",
      "cp /tmp/new.go main.go",
      "mv $TMPDIR/new.go cmd/main.go",
      "cat > main.go <<EOF\npackage main\nEOF",
    ];
    const harmless = [
      'git commit -m "fix: a->b.go"',
      'gh pr create --body "see > README.md"',
      'rg "=> foo.ts" src',
      'echo "if a > b.c then"',
      'git commit -m "stop using sed -i"',
      'go test ./... > "$TMPDIR/out.json"',
      "git diff > /var/folders/4f/x/T/out.sql",
      "go test ./... > /private/tmp/out.json",
      "cp main.go /tmp/main.go",
      "mv old.go new.go",
      "cp template.go handler.go",
      "tee /tmp/out.json",
      "curl -o /tmp/a.json https://example.test/a",
      "echo x > /work/session/scratchpad/notes.md",
      "go test ./... # > main.go",
    ];
    const denied = (command: string) => denialReason(command, shipped) !== undefined;

    expect({
      missed: writes.filter((command) => !denied(command)),
      wronglyBlocked: harmless.filter(denied),
    }).toEqual({
      missed: [],
      wronglyBlocked: [],
    });
  });

  it("block a command they cannot read, saying what is wrong with it", () => {
    expect(denialReason('echo "done > main.go', shipped)).toBe(
      "Blocked: the command could not be read (a quote is never closed).",
    );
  });

  it("let through commands that only read, and writes to scratch files", () => {
    const allowed = [
      "sed -n 1,5p main.go",
      "go test ./...",
      "node scripts/report.js",
      "python3 -c \"print(open('main.py').read())\"",
      "echo done > /tmp/out.json",
      "go test ./... > /dev/null",
      "echo done > notes.txt",
    ];

    expect(allowed.map((command) => denialReason(command, shipped))).toEqual(
      allowed.map(() => undefined),
    );
  });
});

describe("the edit guard extension", () => {
  it("blocks a bash call the rules deny, telling the agent what to use instead", async () => {
    expect(
      await onToolCall({ toolName: "bash", input: { command: "sed -i s/a/b/ main.go" } }),
    ).toEqual({
      block: true,
      reason: `Blocked: sed in-place edit. ${USE_TOOLS}`,
    });
  });

  it("blocks the same edit sent through the background-task tool, which is a shell too", async () => {
    expect(
      await onToolCall({
        toolName: "bg_run",
        input: { name: "x", command: "sed -i s/a/b/ main.go" },
      }),
    ).toEqual({
      block: true,
      reason: `Blocked: sed in-place edit. ${USE_TOOLS}`,
    });
  });

  it("still guards bash when the list of other shell tools cannot be read", async () => {
    const withoutPermissions = mkdtempSync(join(tmpdir(), "guard-"));
    copyFileSync(resolve(agentDir, "edit-guard.json"), join(withoutPermissions, "edit-guard.json"));

    expect(
      await onToolCall(
        { toolName: "bash", input: { command: "sed -i s/a/b/ main.go" } },
        withoutPermissions,
      ),
    ).toMatchObject({ block: true });
  });

  it("blocks every shell call, saying why, when its own rules cannot be read", async () => {
    const withoutRules = mkdtempSync(join(tmpdir(), "guard-"));

    expect(
      await onToolCall({ toolName: "bash", input: { command: "go test ./..." } }, withoutRules),
    ).toEqual({
      block: true,
      reason: expect.stringContaining(join(withoutRules, "edit-guard.json")),
    });
  });

  it("blocks every shell call, naming the sign, when its rules hold a sign of no kind it knows", async () => {
    const withAnUnknownSign = mkdtempSync(join(tmpdir(), "guard-"));
    const rules = {
      ...shipped,
      rules: [{ reason: "x", commands: ["sed"], signs: [{ flg: "i" }] }],
    };
    writeFileSync(join(withAnUnknownSign, "edit-guard.json"), JSON.stringify(rules));

    expect(
      await onToolCall(
        { toolName: "bash", input: { command: "go test ./..." } },
        withAnUnknownSign,
      ),
    ).toEqual({
      block: true,
      reason: expect.stringContaining('{"flg":"i"}'),
    });
  });

  it("leaves alone bash calls the rules allow, and every other tool", async () => {
    expect([
      await onToolCall({ toolName: "bash", input: { command: "go test ./..." } }),
      await onToolCall({ toolName: "bash", input: {} }),
      await onToolCall({ toolName: "write", input: { command: "sed -i s/a/b/ main.go" } }),
    ]).toEqual([undefined, undefined, undefined]);
  });
});
