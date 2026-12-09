const TOKEN_SEPARATORS = /[\s'"`()[\]{},;|&<>=:]+/;

const HOME_SECRET_FOLDERS = ["~/.ssh", "~/.aws", "~/.kube"];

const HOME_SECRET_FILES = ["~/.shannon/session.json", "~/.shannon/agent/auth.json"];

const SECRET_FOLDERS = ["secrets", ".envs"];

const SECRET_FILES = [".envrc", ".npmrc", ".netrc"];

const SECRET_EXTENSIONS = [".pem", ".tfvars"];

const SHAREABLE_ENV_FILES = [".env.example", ".env.sample", ".env.template"];

const ENV_FILE = /^(\.env|.+\.env)$|^\.env[.\-*]/;

export const isEnvFileName = (fileName: string) => ENV_FILE.test(fileName) && !SHAREABLE_ENV_FILES.includes(fileName);

function findSecretInPath(path: string): string | undefined {
  const homeFolder = HOME_SECRET_FOLDERS.find((folder) => path === folder || path.startsWith(`${folder}/`));
  if (homeFolder) return `${homeFolder}/`;
  if (HOME_SECRET_FILES.includes(path)) return path;
  const segments = path.split("/");
  const fileName = segments.at(-1) ?? "";
  const folder = segments.slice(0, -1).find((segment) => SECRET_FOLDERS.includes(segment));
  if (folder) return `${folder}/`;
  if (SHAREABLE_ENV_FILES.includes(fileName)) return undefined;
  if (isEnvFileName(fileName) || SECRET_FILES.includes(fileName)) return fileName;
  return SECRET_EXTENSIONS.some((extension) => fileName.endsWith(extension)) ? fileName : undefined;
}

export function findSecretPath(command: string): string | undefined {
  for (const token of command.split(TOKEN_SEPARATORS)) {
    const secret = token && findSecretInPath(token);
    if (secret) return secret;
  }
  return undefined;
}
