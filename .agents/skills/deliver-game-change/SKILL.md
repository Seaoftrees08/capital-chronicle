---
name: deliver-game-change
description: Deliver an agreed Capital Chronicle issue through design and implementation PRs, independent review, CI, and the final human merge request. Use to start or resume a delivery.
---

# Deliver a game change

Read [the development workflow](../../../design-docs/workflow.md) for the canonical branch and PR rules. Use [the design guide](../../../design-docs/README.md) to locate the issue's specification, tasks, and applicable decisions.

- Before making remote changes, confirm that the current Git and GitHub identity can work on this repository. Verify that a separate read-only reviewer can run. If either dependency is missing, record it as a blocker and continue the authorized local work.
- Reconstruct the current phase from the Issue, branch, PR base, merge commit, and review SHA. Resume the earliest unfinished phase. Ask for human input at initial agreement, or when a new decision changes that agreement.
- Keep requirements, design, and implementation linked by acceptance-condition IDs. On a rule change, use [design-game-mechanics](../design-game-mechanics/SKILL.md). On a browser-facing change, use [playtest-browser-games](../playtest-browser-games/SKILL.md).
- After each independent review, record the base and head SHA and disposition in the appropriate PR. Fix review and CI failures and verify the resulting commit before progressing.
- Merge the design PR into the issue's delivery branch. When the implementation PR passes review and verification, send the human maintainer its link and remaining limitations for the final main merge.
