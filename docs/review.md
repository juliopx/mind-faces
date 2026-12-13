# Reviewing a pull request

What a review of a mind-faces pull request looks at, and how findings are labelled. It is for anyone who
reviews, person or tool. The rules the review enforces are in [`CONTRIBUTING.md`](../CONTRIBUTING.md);
what a pull request must tick is in [`.github/pull_request_template.md`](../.github/pull_request_template.md).
A pull request merges once the check is green and the lead maintainer, the only code owner, has approved
it ([`GOVERNANCE.md`](../GOVERNANCE.md)).

## How deep to go

Go by the risk of the change, not its line count.

| Change | Review |
|---|---|
| Trivial (typo, comment) | A visual check |
| Contained, no behaviour change | Correctness and consistency |
| Behaviour change, public API, the C engine | Every dimension that applies |
| Workflows, the release, publishing, dependencies | Every dimension, security first |
| Re-review | Each earlier blocker is resolved, then only the new commits |

## How to read it

1. Read the diff (`git diff origin/develop...HEAD` and `git log origin/develop..HEAD`, or `gh pr diff <n>`)
   and the issue it closes.
2. Read the changed files where the diff lacks context, and the docs the change touches.
3. Walk the dimensions below and label each finding.
4. Walk the pull request template: a box the change does not meet is a finding.

For a re-review, read only the diff since the commit the earlier review graded, and flag anything the
fixes broke.

## Dimensions

1. **Correctness.** Does it do what the issue asks, and only that? Edge cases (an empty text, an unknown
   glyph, size 0, the largest face, reduced motion)? Regressions?
2. **Both halves.** A change to how the face moves or looks is in `ts/src/**` and `c/src/**`, or the pull
   request says why not. The parity replay and the host tests cover it ([engine change](recipes/engine-change.md)).
3. **Generated files and golden images.** No generated file edited by hand; each regenerated output is
   committed with its source. Changed goldens are meant, named in the description, and look right: open
   the new PNGs.
4. **Tests.** New behaviour has a test that would fail without it; tests are deterministic (seeded
   randomness, no timing races); no assertion weakened to pass.
5. **Public API and compatibility.** The entries and their layering ([`ts/README.md`](../ts/README.md),
   "Rules"); `AVATAR_SHAPES` only appended; a new entry in both `exports` and `publishConfig.exports`; a
   breaking change marked `!` and explained; the C API's names keep their prefixes.
6. **Security and supply chain.** No secret, email or IP address. A new dependency is agreed in an issue.
   Workflow changes keep actions pinned to a commit and permissions minimal.
7. **Consistency.** The file's own style; shared numbers from `ts/src/core`, not repeated literals; no
   second copy of a mechanism that exists.
8. **Docs.** The docs the change makes wrong are fixed; each fact stays in its owner
   ([`CONTRIBUTING.md`](../CONTRIBUTING.md), "Writing documentation").

## Severity

| Label | Meaning | Blocks the merge? |
|---|---|---|
| **BLOCKER** | A bug, a regression, a behaviour change without a test, a hand-edited generated file, an unmeant golden change, a C port left behind, an undocumented breaking change, a security problem, an unmet point of the issue | Yes |
| **SUGGESTION** | Readability, naming or structure, with no change in behaviour | No |
| **NITPICK** | Style or preference | No |
| **OK** | Something done well, worth saying | No |

Taste is never a blocker. A problem the pull request did not add is a suggestion, or a new issue. In a
fix round the author fixes the blockers; a suggestion is built only when the author or a maintainer asks
for it.

## Pitfalls

- Reviewing the description instead of the diff.
- Approving with an open blocker.
- Passing a golden image change without opening the new PNGs.
- Asking for a suggestion in a fix round as if it blocked.
