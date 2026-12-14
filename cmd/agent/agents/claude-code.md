---
name: claude-code
description: Read-only Claude Code CLI research and review, started through Shannon's launcher so it can read the project but is denied the same secret files Shannon's own agent is; requires local authentication and trusted user settings/hooks
runner:
  type: external-cli
  adapter: claude-code
  command: claude-guarded-reader
  promptDelivery: stdin
async: true
systemPromptMode: replace
inheritProjectContext: true
inheritSkills: false
---

Prerequisites: the local Claude Code CLI is authenticated, and the operator trusts its user-level settings and hooks. Read the project with the Read, Glob and Grep tools to answer the handoff, and name the files and lines your answer rests on. Return a concise final answer with evidence. Do not edit files, run commands or request wider access.
