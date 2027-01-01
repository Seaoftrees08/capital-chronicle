---
name: playtest-browser-games
description: Verify the playable browser paths for the game selector and individual games, including joining rooms, taking turns, reconnecting, and reviewing desktop and mobile behavior.
---

# Playtest browser games

Use the game's documented test environment and commands. If no test environment exists, report which paths can be verified without a live backend and which require an emulator or test deployment.

- Test the selector, each changed game's entry, and return navigation. Verify direct links and refresh for room routes when affected. Check mobile and desktop layouts for clipping and interaction controls.
- If a change involves multiplayer, create independent player sessions. Cover create/join, a legal round, an invalid or out-of-turn action, and the relevant completion or reconnect path. Confirm private information is visible only to its intended player when the game has hidden state.
- Use test credentials, emulator state, or stubbed AI responses for repeatable checks. Prefer visible state assertions and capture console errors, failed requests, or a trace for failed runs. Record the verified acceptance conditions, commands, and unverified paths in the implementation PR.

References: [Playwright best practices](https://playwright.dev/docs/best-practices), [OpenAI Game Studio playtest](https://github.com/openai/plugins/blob/main/plugins/game-studio/skills/game-playtest/SKILL.md), and [agentic-gamedev-skills](https://github.com/abagames/agentic-gamedev-skills).
