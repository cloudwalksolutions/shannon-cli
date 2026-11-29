# shannon

Shannon for developers, from the command line.

```sh
brew install --cask cloudwalksolutions/tap/shannon-cli
shannon
```

Its settings, sessions and extensions live in `~/.shannon/agent`.

## Releasing

Every merge to `main` releases the next patch: a GitHub Release and the `shannon-cli` cask in
`cloudwalksolutions/homebrew-tap`. Merges touching only Markdown, `docs/` or `specs/` do not
release. Bump minor or major by pushing the tag yourself; the next merge patches from it. To redo
a release, `gh release delete vX.Y.Z --yes --cleanup-tag` and re-run the workflow.
