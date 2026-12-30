import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import envKeys from "../cmd/agent/extensions/env-keys/index.ts";
import { spyPi } from "./extension.ts";

function createProject(files: Record<string, string> = {}, settings?: object) {
  const cwd = mkdtempSync(join(tmpdir(), "project-"));
  const agentDir = mkdtempSync(join(tmpdir(), "agent-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, name)), { recursive: true });
    writeFileSync(join(cwd, name), text);
  }
  if (settings) writeFileSync(join(agentDir, "env-keys.json"), JSON.stringify(settings));
  const pi = spyPi();
  envKeys(pi.api, { cwd, agentDir });
  const listEnvKeys = (params: object = {}) => pi.useTool("list_env_keys", params);
  return { cwd, listEnvKeys };
}

describe("the tool that lists the keys of env files", () => {
  it("says the project has no env files when it has none", async () => {
    const { listEnvKeys } = createProject({
      "README.md": "# app\n",
      ".env.example": "API_URL=http://localhost\n",
    });

    expect(await listEnvKeys()).toBe("This project has no env files.");
  });

  const SECRETS = {
    long: "sk_test_51HxAbCdEfGhIjKl",
    short: "hbd",
    quoted: "pk_live_0123456789abcdef",
  };

  const REACT_ENV = [
    "# Cypress",
    `CYPRESS_SECRET_KEY=${SECRETS.short}`,
    `export STRIPE_KEY=${SECRETS.long}`,
    `STRIPE_PUBLIC_KEY="${SECRETS.quoted}"`,
    "SENTRY_DSN=",
    "not a setting at all",
    "",
  ].join("\n");

  it("lists each env file with its keys, the first characters and length of a long value, the length alone of a short one, and empty ones as empty", async () => {
    const { listEnvKeys } = createProject({
      "src/react/.env": REACT_ENV,
      ".env.local": "API_URL=http://localhost:8000\n",
    });

    expect(await listEnvKeys()).toBe(
      [
        ".env.local",
        "  API_URL = http… (21 characters)",
        "src/react/.env",
        `  CYPRESS_SECRET_KEY = ${SECRETS.short.length} characters`,
        `  STRIPE_KEY = sk_t… (${SECRETS.long.length} characters)`,
        `  STRIPE_PUBLIC_KEY = pk_l… (${SECRETS.quoted.length} characters)`,
        "  SENTRY_DSN = (empty)",
      ].join("\n"),
    );
  });

  it("never shows a value whole, with or without prefixes", async () => {
    const answers = [
      await createProject({ ".env": REACT_ENV }).listEnvKeys(),
      await createProject({ ".env": REACT_ENV }, { showValuePrefix: false }).listEnvKeys(),
      await createProject({ ".env": REACT_ENV }).listEnvKeys({
        keys: ["STRIPE_KEY", "CYPRESS_SECRET_KEY"],
      }),
    ].join("\n");

    for (const secret of Object.values(SECRETS)) expect(answers).not.toContain(secret);
  });

  it("shows only whether each key is set when value prefixes are turned off", async () => {
    const { listEnvKeys } = createProject({ ".env": REACT_ENV }, { showValuePrefix: false });

    expect(await listEnvKeys()).toBe(
      [
        ".env",
        "  CYPRESS_SECRET_KEY = set",
        "  STRIPE_KEY = set",
        "  STRIPE_PUBLIC_KEY = set",
        "  SENTRY_DSN = (empty)",
      ].join("\n"),
    );
  });

  it("says for each key asked about whether it is set, empty or missing in each env file", async () => {
    const { listEnvKeys } = createProject({
      "src/react/.env": REACT_ENV,
      "src/api/.env": "DATABASE_URL=postgres://x\n",
    });

    expect(await listEnvKeys({ keys: ["STRIPE_KEY", "SENTRY_DSN", "LOGTO_ENDPOINT"] })).toBe(
      [
        "src/api/.env",
        "  STRIPE_KEY: missing",
        "  SENTRY_DSN: missing",
        "  LOGTO_ENDPOINT: missing",
        "src/react/.env",
        `  STRIPE_KEY = sk_t… (${SECRETS.long.length} characters)`,
        "  SENTRY_DSN = (empty)",
        "  LOGTO_ENDPOINT: missing",
      ].join("\n"),
    );
  });

  it("reads only the env file it is given, and says when that file is not there or is not an env file", async () => {
    const { listEnvKeys } = createProject({
      "src/react/.env": REACT_ENV,
      ".env": "API_URL=x\n",
      "notes.txt": "A=b\n",
    });

    expect([
      await listEnvKeys({ file: ".env" }),
      await listEnvKeys({ file: "src/api/.env" }),
      await listEnvKeys({ file: "notes.txt" }),
    ]).toEqual([
      ".env\n  API_URL = 1 character",
      "src/api/.env is not there.",
      "notes.txt is not an env file.",
    ]);
  });

  it("skips installed and hidden folders, and a folder that is named like an env file", async () => {
    const { listEnvKeys } = createProject({
      "node_modules/pkg/.env": "LEAK=1\n",
      ".cache/.env": "LEAK=1\n",
      ".env/readme.md": "not a file of settings\n",
    });

    expect(await listEnvKeys()).toBe("This project has no env files.");
  });
});
