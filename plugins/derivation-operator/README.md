# derivation-operator

A panel beside the chat for one source derivation run. It shows the stage the run is in, the last things it did and what waits for you. Each press records your answer.

- It holds no rules of the process. It reads the review pack (`review/`), `feed.jsonl` and `describe`, and sends each answer through the process's own `import`, which refuses one that is out of date.
- An answer is recorded under the name you type in the panel. Claude can open the panel with the `open_run` tool, but that tool takes no name and records nothing.
- Correcting the text of a source and changing the reading piles are left to the review page, because they need the whole page or map in view.
- It starts no part of the process. An answer takes effect when the process next runs.

Install it with `/plugin install derivation-operator --marketplace harry-burton-dev/plugins`, then ask Claude to open the run.

## Checks

```
claude plugin validate plugins/derivation-operator
claude plugin test plugins/derivation-operator
node --test plugins/derivation-operator/tests/run-edge.test.mjs
python3 plugins/derivation-operator/tests/play.py <e2e-derivation> <new folder>
node plugins/derivation-operator/tests/against-process.mjs <e2e-derivation> <new folder>
```

The last two need the process's code (a private repository). They play its invented sample run, then make every kind of decision on copies: as shown, out of date, and taken back.
