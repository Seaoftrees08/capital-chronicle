---
name: evaluate-model-routing
description: Compare Codex models for delegated Capital Chronicle development or review. Record tokens, cost, and accepted output quality when choosing or revising which model handles a class of work.
---

# Evaluate model routing

Use this skill when comparing delegated models or changing the default assignment. During ordinary delivery, run one suitable model and record its result. Compare another model on selected tasks where the result could change the default or escalation rule.

## Decide what to delegate

Use existing commands for deterministic checks, including running Playwright and extracting CI statuses. Assign a model when the work requires judgment, such as diagnosing a test failure or deciding whether a change meets the design. Apply the independent review rules in `AGENTS.md` when the task requires them.

Keep related work together. Split work only when each part has an independent deliverable, can be verified on its own, and the savings justify separate sessions and integration. For each delegation, record the scope, expected output, verification method, and reason for the selected model and effort. Verify that the chosen execution method supports the requested combination and record the actual selection when observable.

## Starting assignments

These are hypotheses to test against Capital Chronicle outcomes. Use the actual model ID and reasoning effort for each run.

| Work | First candidate | When to escalate |
| --- | --- | --- |
| Routine design or implementation review across files | `gpt-6.2-sol` / `medium` | Escalate if the reviewer cannot justify the verdict with evidence or the change has a high cost of failure. |
| High-impact state transitions, reconnect, persistence, permissions, and release gates | `gpt-6.3-astra` / `low` | Change the effort only if the lighter run leaves an important ambiguity to resolve. |
| Bounded UI or documentation review with explicit acceptance criteria | `gpt-6.1-terra` / `medium` | Escalate for interactions spanning multiple roles, screens, or contracts. |
| CI result classification, checklist reconciliation, and report formatting | `gpt-6-luna` / `high` | Escalate when the task changes from extracting evidence to diagnosing ambiguous failures. |

## Compare runs

1. Fix the task, input, base and head when applicable, allowed tools, and acceptance criteria. Grade against a known regression or independently verified result when possible. Include both a clean case and a defect case before using the comparison to change a default. Run additional cases only while the result could change the decision.
2. Run candidates in separate sessions with the same instructions and scope. Use equivalent tool access and record cache effects instead of assuming equal cache hits. Keep the reviewer independent and read-only when the delivery workflow requires it. Use only material approved for the execution environment. A synthetic case can test the measurement procedure when repository material cannot be sent.
3. Capture the effective model, effort, completion status, input tokens, cached input tokens, output tokens, and available reasoning-token or cache-write counts. For Codex CLI, parse the `turn.completed` usage from `codex exec --json` and sum completed turns. Record missing usage as unavailable. Keep failed attempts, fallback runs, and retries in the task total. Do not add reasoning tokens again when the usage schema includes them in output tokens.
4. Score the outcome by whether it meets the acceptance criteria and can be used. For a review, check missed blockers, false positives, location and evidence, and whether the recommended action is executable. For implementation, check tests, regressions, scope, and the repair work needed. A missed blocker prevents acceptance regardless of token savings.
5. Compare raw tokens and total estimated cost per accepted result. Apply the rates for the actual surface, model, context tier, and service tier. Separate uncached input, cached reads, cache writes when distinct, and output according to the provider's usage schema. Date and link the rates. Report Codex quota or credits separately when available. Label an API-equivalent estimate as such when the run uses a subscription. Record elapsed time as context.
6. Record a short row in the work record or PR using approved details. Include task type, scope or SHAs, model and effort, usage, cost basis, verdict, confirmed findings and misses, and retries. Note the tested sample size. Prefer the lowest cost per accepted result that preserves quality on repeated examples, and keep the previous default when evidence is inconclusive.

References: [Codex exec](https://developers.openai.com/learn/codex/cli/non-interactive) and [OpenAI API pricing](https://developers.openai.com/api/docs/pricing).

Routing references: [Kurita’s Model Router](https://note.com/ykurita/n/n0eccc2552dfc) for deciding when model judgment is useful, [Codex Auto Recommendation Router](https://github.com/pleger/codex-auto-model-router) for recording the reason for a route, and [Codex Model Routing Team](https://github.com/zjp1997720/zhijian-skills/blob/main/docs/skills/codex-model-routing-team/README.md) for defining independently verifiable work.
