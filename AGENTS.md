# Working rules

## Code

- Prioritize human readability over brevity or cleverness: clear names, simple control flow, and the style of the surrounding code.

## Git

- Prioritize a stable git history, making more commits if needed.
- Create a new branch before changing files. When the work is finished and checked, merge it locally with `git merge --ff-only`, without squashing, then delete the branch with `git branch -d`. If the main branch has moved, rebase the branch first: no merge commits. If the work is incomplete or failing, leave the branch unmerged and say so.
- Commit as you go, without waiting to be asked: one focused commit per step, each one building on its own, so that every step can be checked in the history.
- In commit messages, say what has changed, not what the current state is: "Excluded the cache from the used memory", not "Used memory no longer includes the cache" or "The server now remembers the usage".
- When asked to change what you just did, rewrite the recent commits concerned (amend, or fixup and rebase) so that the history shows the corrected step. Otherwise, leave existing commits alone and add new ones.
- When in doubt about rewriting history, ask first, especially if the commits are already pushed.
- Ask before pushing.
