---
name: review-comments
description: Walk me through pull request review comments one at a time, and draft the replies.
---

# Review Comments

Explain each open review comment, judge it, and draft its reply.

## Relevant commands

- `gh pr view`: Pull request details and merge state.
- `gh pr checks`: Check status.
- `gh api graphql`: `reviewThreads` with `isResolved`, `isOutdated`, `line`.
- `gh api repos/{owner}/{repo}/pulls/<n>/reviews`: Review bodies.
- `git range-diff`: Compare rewritten branches.
- `git show <sha>:<path>`: Code at the pull request head.

## Rules

- Discuss first. No edits before my decisions.
- Never post, resolve, commit or push without asking.
- Never overwrite other people's pushes.
- Verify claims. Mark guesses "(inferred)".

## Workflow

1. Fetch branches. Report state and others' pushes.
2. Collect unresolved threads, bots included. Group duplicates.
3. Orient me on the pull request if I don't know it.
4. Walk through each comment.
5. End with numbered decisions. Wait for me.
6. After fixes, finalize replies. Post when I approve.

## Each comment, in order

1. The pieces: every name used below
2. The working path, like a similar feature
3. The line, with line numbers
4. What goes wrong
5. The comment, quoted
6. Is it right? Evidence and impact
7. Proposed fix, as a sketch
8. Options, with your pick
9. Draft reply

## Replies

- Lead with the outcome
- 1 to 3 sentences
- Past tense only after the fix lands
- Add the commit SHA when final
- Duplicates point to the first reply

## Other skills

- `code-dependency-graph`: Unfamiliar libraries
- `explain-code`: Going deeper
- `teach-concept`: New concepts
- `rephrase-last-message`: When I'm confused
- `plan-tests`: Test comments
- `draft-pull-request`: Stack updates

## Presentation

- Same section order every time
- Assume I know nothing about the pull request
- Assume I know nothing about the libraries
- Define every name before use
- Include classes, parameters, flags and methods
- Call out misleading names
- Verify each definition in code
- Show the working path, then the broken one
- Show code, not descriptions
- Tables for options, diagrams for flows
- One complete response, easy to scan
