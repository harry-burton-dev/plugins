---
name: deepen
description: Deepen a task before doing it - what a top professional would do, grounded in what this session can actually reach, rewritten as a prompt with a rubric, eval or test that will judge the result. Use when Harry asks to deepen a task or a prompt, or asks for a deeper version of one.
---

# Deepen a task

Harry wants a deeper version of the task, not a bigger one. Work through the four steps in order, and do not start the task itself.

## 1. Answer the four questions

1. What would a top professional in this field do here that Harry is not asking for?
2. What is the rawest material they would start from, instead of what has already been digested?
3. Which specific methods and tools would they use?
4. What, other than Claude or Harry, would show the result is right?

## 2. Ground each answer

The answers so far are from memory. Before using them, look, read-only, at whether each one holds in this session:

- **Raw material:** find it and open or list it: a file, a log, a Linear issue, a OneDrive file, a URL. Name it by its real location.
- **Methods and tools:** confirm each is installed or connected (`command -v`, the session's tools and connectors).
- **Outside check:** confirm it can run here: the test runner exists, the data or the source is reachable.

Mark each item `reachable`, `needs access: <what>` or `dropped`. Swap an unreachable item for one that is reachable where a good one exists. Drop anything that makes the task bigger and not deeper, and say so.

## 3. Write the check

Turn answer 4 into something that will judge the result. Pick the kind that suits the task:

- **Test**, for code: a test or script with its expected output, in the repository's own test style.
- **Eval**, for work with right answers that is not code: a few cases, each with its input and expected output, and how they are scored.
- **Rubric**, for judgement (writing, design, research): 3 to 6 criteria, each with what a pass and a fail look like, and what outside Claude and Harry judges it (a source, a tool, a named person).

The check must be able to fail: state one result that would fail it. Use only grounded items. Save it in `.work/deepen/<short-task-name>/`, which is never committed.

## 4. Rewrite the prompt

Rewrite Harry's prompt to ask for exactly that: the professional's approach, the raw material by its real location, the tools found, and "done when" the check from step 3 passes, by its path.

## Report

Give Harry, in this order:

1. The four answers, a line or two each.
2. The grounding: each item and its mark.
3. The check: its kind, its path, and what would fail it.
4. The rewritten prompt, in a code block.

Then stop. Run the rewritten task only when Harry says to.
