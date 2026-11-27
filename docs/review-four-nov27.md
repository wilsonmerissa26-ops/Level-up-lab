# Fourth author response — November 27

Drafts for independent re-check, not approval. No merge or deployment.

## Complete giveaway-word check

The earlier metric was incomplete: it omitted `without`, `regardless`, and `as if`. They are restored to both the combined-rate test and individual-word rate checks. The full list is: only, always, never, forever, endless, every, all, nothing, must, automatically, without, regardless, as if.

The 32 identified options were reviewed individually. A related stationary-magnet option was also clarified: 33 wrong options in 24 questions changed, each with a new `.v20261127r2` ID. Correct answers, their positions and prompts are unchanged. The previous complete catalog is archived unchanged at content-reviews/question-catalog-20261127-r1.json. Runtime revisions remain bound to exact source snapshots, not a global word-deletion rule.

Counts over the 239 immediate multiple-choice questions:

| Marker | Correct options / 239 | Wrong options / 478 |
| --- | --- | --- |
| without | 0 | 0 |
| regardless | 0 | 0 |
| as if | 0 | 0 |
| only | 2 | 4 |
| every | 1 | 2 |
| Each other listed marker | 0 | 0 |
| Any listed marker | 3 (1.255%) | 6 (1.255%) |

Four meaningful incorrect “only if” choices remain. The existing test guards the entire list plus each individual word/phrase at a tolerance of one incorrect option. The new regression confirms every changed question has a new ID and the same keyed answer. This check covers the specified immediate bank, not Track A or delayed-review banks, and does not replace semantic review.

The reported voltage/current distractor now says “The line showing the greatest current at the same voltage.” On a voltage-versus-current graph this targets an inverse-resistance misconception, rather than an ambiguous endpoint location or an absolute-word cue.

## Small items

- Speech normalization now says “force divided by mass” for F/m, and “one divided by center distance squared” for both raw and already-expanded inverse-square notation. Repeated normalization remains stable.
- Math/ELA guided activities have a labeled optional explanation box and a Save my explanation button. Typing autosaves through the existing draft path. Explanations persist by activity ID, require human review, and are never auto-scored or counted as mastery. A fresh retry starts with its own empty explanation; the original words remain attached to the original activity.
- Meter label moved to x=520, y=255, to the right of the induction circuit and away from the upper repel arrow and return wire.

## Developer verification and limits

All 43 core test files pass. Checks include the full cue vocabulary and per-word rates, 24 new question versions/33 option edits, exact keyed-answer preservation, speech text for every stage of Lessons 6 and 7, explanation input rendering, activity-specific save/reload, and preserving prior explanations through Show me how. Parent View's existing guided-help behavior is unchanged.

Independent re-check, actual voice listening on a real iPad, and Michael's quiet try remain outstanding. No independent approval or live-app update is claimed.
