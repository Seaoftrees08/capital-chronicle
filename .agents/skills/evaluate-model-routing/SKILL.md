---
name: evaluate-model-routing
description: Route Capital Chronicle work to existing commands or one suitable Codex model. Use for delegated work, required independent review, and targeted model comparisons.
---

# Route Capital Chronicle work

Use an existing command for builds, tests, CI status, and other deterministic checks. If the current session can complete the judgment within its remit, keep the work there. For a required independent review or authorized delegation, start with one model and one tightly scoped task. Keep coupled work together, and split only when the outputs can be verified independently and the savings outweigh extra startup and integration.

| Work | Default |
| --- | --- |
| Narrow extraction or checklist reconciliation that needs interpretation and can be checked directly | `gpt-6-luna` / `high` |
| Bounded UI or documentation design review with explicit acceptance criteria | `gpt-6.1-terra` / `medium` |
| Cross-file design, implementation review, or diagnosis with uncertain cause | `gpt-6.2-sol` / `medium` |
| High-impact ownership, reconnect, permissions, persistence, or release decisions where the normal review leaves a material risk unresolved | `gpt-6.3-astra` / `low` |

If a result lacks reproducible evidence or leaves a material risk unresolved, fill a verification gap with an existing test or command when possible. Escalate one level when a different model is likely to resolve the remaining judgment. Reuse the existing result and evidence where allowed. Handle setup, stale revisions, and unavailable model settings as execution problems before considering a stronger model.

## Keep reviews small

- Read the actual PR base and head before running a reviewer. Provide the agreed scope, relevant acceptance criteria, and the minimum diff and context needed. Check that the verdict refers to the same SHAs.
- After changes, use the reviewed head-to-current head diff and already verified findings for a focused follow-up when the base and unaffected behavior are stable. Include additional context for any changed contract, and use the full relevant diff when the base, scope, or interactions changed. Final approval still applies to the exact current base and head.
- Use the authorized read-only review channel and permitted material. Keep the independent-review and GitHub recording requirements in [the development workflow](../../../design-docs/workflow.md).

## Record only what changes decisions

- For ordinary reviews, record the actual model and effort, reviewed SHAs, verdict, and verified findings in the existing PR record. Add a brief reason when escalating. Use one record for the result and its evidence.
- Collect a detailed model ledger only when requested, when investigating unexpected spend or repeated failed reviews, or when comparing candidates to change a default. Start with one focused comparison on the same scope and inputs. Repeat only if additional evidence could change the decision.
- In that comparison, collect input, cached input, output, quality, and retry totals. Use `turn.completed` usage for Codex CLI where available. Use output totals once when they include reasoning tokens. Keep subscription usage and API-equivalent estimates distinct. Check missed blockers and false positives independently before comparing cost per accepted result.

[PR #8](https://github.com/Seaoftrees08/capital-chronicle/pull/8) is the initial calibration. Luna caught the styling specification gap in the shared design sample, while Terra also found a missed test path. Sol found cross-screen input issues, and the final focused follow-up used about 54% fewer input tokens than the prior full-diff review. The sample supports limiting repeated context. Keep the model defaults provisional until comparable tasks give stronger evidence.
