---
name: draft-pull-request
description: Create draft pull requests while preserving Git stack structure.
---

# Draft Pull Request

Create draft pull requests using repository conventions.

## Relevant commands

- `gh pr list`: Find nearby pull requests.
- `gh pr view`: Inspect pull request details.
- `gh pr create --draft`: Create a draft.
- `gh pr edit`: Update pull request details.
- `gh pr ready --undo`: Restore draft status.
- `gh stack view`: Inspect the stack.
- `gh stack link`: Link existing pull requests.
- `gh stack rebase`: Rebase stack branches.
- `gh stack push`: Push stack branches.
- `gh stack submit`: Create or update stack pull requests.

Check `gh --help`, `gh pr --help`, or `gh stack --help` when needed. Check subcommand help before using unfamiliar options.

## Draft status

Draft status belongs to each pull request, not its stack.

- Draft only pull requests explicitly requested as drafts.
- Preserve every existing pull request's current status.
- Never convert an entire stack to drafts.
- Before stack commands, verify their draft-status behavior.
- Ask before any command could change other pull request statuses.

## Workflow

- Inspect branch and working-tree state.
- Identify the intended base branch.
- Review nearby pull request titles and descriptions.
- Split changes into stacked pull requests when requested.
- Preserve user changes and uncommitted work.
- Ask before committing changes.
- Do not use `gh stack submit` unless requested.
- Verify titles, bases, and draft status.
- Report pull requests and stack links.
