---
name: trace-code-dependents
description: Trace what depends on selected code, like callers, commands that run it, and who changed it recently.
---

# Trace Code Dependents

For the selected code, find what depends on it:

- **Callers:** files that import or reference it. Show the line.
- **Entry points:** commands or scripts that run it.
- **Tests and documentation:** files that cover or mention it.
- **People:** recent authors of those files, as a rough guide to who uses it:
  `git --no-pager log --since=3.months --format=%an -- PATH | sort | uniq -c`

Read code only. Never run it.
Use a subagent for wide searches.
Include file locations. Output a short list, grouped by the headings above.
