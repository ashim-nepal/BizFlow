# Git Update Workflow (BizFlow)

Use this file as the command/instruction to publish completed task work.

## Input
- Completed task IDs (example: `T-100..T-106`)
- Short summary of what changed

## Steps

1. **Check state**
   - `git status --short`
   - `git branch --show-current` (must start from `main`, clean or only intended changes)

2. **Create branch (from task IDs)**
   - Naming: `task/<task-range>-<short-slug>`
   - Example: `task/t100-t106-repo-env-setup`
   - `git checkout -b task/t100-t106-repo-env-setup`

3. **Review changes (no secrets)**
   - Confirm no real `.env`, certs, or credentials are staged.
   - `git diff --stat`
   - `git diff` (spot check)

4. **Stage + commit**
   - Stage only intended files: `git add <files>`
   - Commit format: `feat(setup): complete T-100-T-106 repo/env foundation`
   - `git commit -m "feat(setup): complete T-100-T-106 repo/env foundation"`

5. **Push branch**
   - `git push -u origin task/t100-t106-repo-env-setup`

6. **Create Pull Request to `main`**
   - Preferred (GitHub CLI):
     - `gh pr create --base main --head task/t100-t106-repo-env-setup --title "Complete T-100-T-106 repo/env setup" --body "## Summary\n- ...\n\n## Tasks\n- [x] T-100 ...\n\n## Verification\n- ...\n\n## Notes\n- Rotate any previously exposed secrets externally."`
   - If `gh` is unavailable, open GitHub compare URL and create PR manually:
     - `https://github.com/ashim-nepal/BizFlow/compare/main...task/t100-t106-repo-env-setup?expand=1`

## PR checklist
- [ ] Only intended files included
- [ ] No secrets (`.env`, keys, certs, DB URLs) committed
- [ ] `docs/Tasks.md` and `docs/TaskStatus.md` updated
- [ ] Build/tests run (list what was run)
- [ ] PR description includes task IDs + verification + risks/follow-ups

## Quick agent command
"Implement `docs/git_update.md` for T-100-T-106: create branch, commit, push, and open PR to main."
