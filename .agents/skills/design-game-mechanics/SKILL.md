---
name: design-game-mechanics
description: Design or review original board-game and browser-game rules, player incentives, turn order, information visibility, balance, and end conditions for Capital Chronicle.
---

# Design game mechanics

Start with the intended player experience and the current rules. Identify which player decision, interaction, or outcome the change should improve. For each proposed rule, describe what players can do, how other players can respond, and what observable playtest result would support the change.

- For rules with persistent or multiplayer state, define the acting player, prerequisites, visible information, ordering, state change, and completion condition. Define ties, invalid moves, timed-out players, disconnects, and simultaneous actions where relevant.
- Test the smallest scenario that exercises the decision before tuning. Check first-player advantage, repetitive optimal actions, runaway leads, stalemates, and downtime where the changed rules could cause them. Compare a baseline and one changed variable on the same starting scenarios.
- Use seeded simulation to check invariants and explore balance when a rules engine exists. Label simulated observations separately from human playtests. Record accepted rules and testable examples in the issue's design documents.

References for design and iteration: [MDA](https://www.ixperium.nl/wp-content/uploads/2023/02/MDA_A_Formal_Approach_to_Game_Design_and_Game_Rese.pdf) and [OpenAI Game Studio](https://github.com/openai/plugins/tree/main/plugins/game-studio).
