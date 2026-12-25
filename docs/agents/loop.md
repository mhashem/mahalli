# The loop

How an issue becomes a change on `main`. Every role runs in a **fresh context**: it starts from files and the issue, never from another role's conversation. What the next role needs is written on the issue, the pull request or in `docs/`.

| Role | Reads | Hands over |
| --- | --- | --- |
| whoever runs the loop: the owner, or one agent that writes no code | the wish, `docs/goals.md`, the issues, the verdicts | issues, a role started for each step, merges, a green `main` |
| [author](../../.claude/agents/author.md) | one issue, the documents it points to | a pull request with CI green |
| [tester](../../.claude/agents/tester.md) | the issue and the running app, not the diff | what works and what breaks, as a comment |
| [reviewer](../../.claude/agents/reviewer.md) | the issue, the diff, `docs/review.md` | a verdict on one commit, as a comment |
| [decider](../../.claude/agents/decider.md) | both sides and the code | the last word, as a comment |
| [responder](../../.claude/agents/responder.md) | one new comment and what it is about | an answer, or a new issue |

## Steps

1. **Plan.** An issue is a vertical slice: something a person can see working, small enough for one context. It has the goal, the behaviour, acceptance criteria that pass or fail, what is out of scope, and `**After**: #n` for what blocks it. Done when a stranger could build it without a question.
2. **Pick.** Every open issue whose blockers are closed may start, at the same time as others that touch other files. One issue, one author, one worktree, one branch `issue-<n>-<slug>`.
3. **Build.** Tests of the acceptance criteria first, red, in a commit of their own; then the code. Done when the pull request is open and every check is green.
4. **Test**, when the change is something a person sees or money moves. The tester uses the app as that person. What broke goes back to step 6.
5. **Review.** Starts after CI is green. The reviewer reports; it changes no code. The verdict names the commit it read. A later commit that is more than a merge of `main` is read again.
6. **Fix.** `CHANGES` goes to a new author context with the pull request and the findings. After one round of disagreement the decider settles it.
7. **Merge.** Whoever runs the loop merges, after checking that the last verdict is `APPROVE` from the reviewer or `MERGE` from the decider, for this commit. CI must be green on top of the newest `main`: GitHub refuses a red or missing check once the owner has imported `.github/rulesets/main.json` (Settings, Rules, Rulesets, Import a ruleset). A new CI job is added there too.
8. **Watch `main`.** Its checks run again after the merge. Red `main` comes before any other work.
9. **Look back**, after each batch of issues. A mistake seen twice becomes a check in a gate; when no machine can see it, a line in `docs/review.md`; a line in `AGENTS.md` last.

## One-way doors

A change that is hard to take back gets the decider as a second reader even when the reviewer approves, and is named to the owner of the product when the work is reported: a migration, the shape of an event, money arithmetic, who can see what, signing in, a new outside service.

## Small things

A typo or a wrong word needs no issue and no tester. It still goes through a pull request, CI and a reviewer.

## Where this comes from

- Matt Pocock, *Watch me ship a 21,000-line feature with mattpocock/skills* (November 2026) and his [skills](https://github.com/mattpocock/skills): a graph of tickets, a fresh agent and worktree for each, a review of standards apart from a review of the spec, one-way and two-way doors, a retrospective that prefers a check to an instruction.
- [How We Built a Software Factory for AI Coding Agents on GitHub](https://dev.to/agentloom/how-we-built-a-software-factory-for-ai-coding-agents-on-github-2561): review only after CI is green, a reviewer that never edits, watching `main` after the merge.
- [Agentic Software Factory](https://atlan.com/know/ai-agent/agentic-software-factory/): checks the author does not write, which is the tester's reason to exist.
