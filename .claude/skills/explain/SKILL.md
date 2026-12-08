---
name: explain
description: Explain the current changes, a file, or a concept from this codebase in plain language for a developer who is still learning, then check understanding with a few questions. Use when the user asks to explain, asks "what does this do", or wants to learn.
argument-hint: "[file, concept, or nothing for the current diff]"
---

# Explain

Target: $ARGUMENTS (if empty, explain the current uncommitted and branch changes:
`git diff --merge-base origin/main`).

1. Ask which language the explanation should be in if it is not obvious from the conversation
   (the team usually prefers Russian).
2. Explain in this order, with short paragraphs and no unexplained jargon:
   - **What it does** — one paragraph a non-expert can follow.
   - **Why it is built this way** — link the relevant doc or ADR in `docs/`.
   - **How it works** — walk through the important code with file references; skip
     boilerplate.
   - **Security angle** — what could go wrong here, which `SEC-` rules apply, how the code
     prevents it. Use a concrete attack example.
   - **What to check when reviewing it** — 3–5 bullets.
3. Finish with three short quiz questions (one about the "why", one about security, one
   practical). Wait for answers and give feedback.
4. If you notice something in the code that looks wrong while explaining, say so clearly and
   separately; do not silently fix it.
