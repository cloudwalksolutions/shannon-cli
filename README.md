# shannon

Shannon for developers, from the command line.

```sh
brew install --cask cloudwalksolutions/tap/shannon-cli
shannon login
shannon
```

`shannon login` signs you in to Shannon through Cloudflare Access in your browser, as the same
person you are on Shannon's web app. You sign in again only when Cloudflare Access asks you to.

## Updating

`shannon update` updates shannon, through brew or Scoop when one of them installed it, then its
agent, cloudflared and, on Linux, Ollama. At most once a day, `shannon` says when a newer
release is out; `SHANNON_NO_UPDATE_CHECK=1` turns that off.

## Without Shannon

When [Ollama](https://ollama.com) runs on your machine, every model it has that can use tools is
also offered as `local/shannon-<model>`, a copy with a 64k context. If Shannon cannot be reached
when `shannon` starts, the session starts on the most capable of them instead, and says so. With
no such model, `shannon` offers once to download the one that fits your memory, and to install
Ollama first if it isn't installed. An Ollama that is installed but not running is left alone.

## Files

Its settings, sessions and extensions live in `~/.shannon/agent`. Shannon's rules (`AGENTS.md`),
its edit guard, the `shannon` subagent and the `/plan`, `/build` and `/pr` prompts there are
restored on every start; your permission changes, settings and extra packages are kept. Shannon's entry in
`models.json` there is rewritten on every start; providers you add beside it are kept.

## Releasing

Every merge to `main` releases the next patch: a GitHub Release and the `shannon-cli` cask in
`cloudwalksolutions/homebrew-tap`. Merges touching only Markdown, `docs/` or `specs/` do not
release. Bump minor or major by pushing the tag yourself; the next merge patches from it. To redo
a release, `gh release delete vX.Y.Z --yes --cleanup-tag` and re-run the workflow.
