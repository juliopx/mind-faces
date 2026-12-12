# Add an emotion

An emotion is a `[name, glyph]` row of the default catalogue: the glyph is three graphemes (eye, mouth,
eye), drawn by the web face and by the C engine.

The steps are owned by [`CONTRIBUTING.md`](../../CONTRIBUTING.md), "Add an emotion". Follow them in
order; this page adds what to check at each one and what they do not list.

## Check each step

| CONTRIBUTING step | Check before going on |
|---|---|
| 1. The row in `DEFAULT_TABLE` (`ts/src/catalogue/expressions.ts`) | The glyph is exactly three graphemes and no other emotion uses it; the name is lowercase Spanish, like the rest of the table |
| 2. A new character's drawing | Draw it in `ts/src/cube/cubeDrawings.ts` (`EYES` or `MOUTHS`) **and** port it to `c/src/mc_glyph.c`; `pnpm vitest run test/cubeDrawings.test.ts` |
| 3. `c/host/sync_faces.sh` and the test counts | `c/host/sync_faces.sh --check` passes; `MF_EXPRESSIONS` has the row |
| 4. `pnpm check` | It passes |

## Not in the steps

- **Every count of the expressions.** Today 79: `ts/test/expressions.test.ts`, `c/host/tests.c` (several
  checks), `c/desktop/tests/test_mind_face.c`, `ts/README.md`, `docs/design.md`, `c/desktop/README.md`
  and the demo page's description in `ts/demo/i18n.ts` (English and Spanish). `git grep -nw 79` finds them.
- **The golden images** show one emotion per shape (idle draws alegría). They change only if an existing
  glyph's drawing changed; a new emotion alone leaves them as they are. A red golden check means a
  drawing moved: find out which before updating anything.
- **A character drawn only on the web** shows as text there and not at all in C: never leave the C port
  for later.

## When to ask the maintainer

- The glyph collides with an existing one, or it needs a character the issue gives no drawing for.
- Renaming or removing an existing emotion, or changing its glyph: apps find emotions by glyph in text
  and refer to them by name, so that is a breaking change and needs an agreed issue
  ([`GOVERNANCE.md`](../../GOVERNANCE.md), "Decisions").

## Pitfalls

- Editing `MF_EXPRESSIONS` in `c/src/mind_faces.h` instead of regenerating it.
- Counting characters instead of graphemes (orgullo's `•̀ᴗ•́` is three graphemes and five code points).
- Updating the TypeScript count and leaving the C checks at the old one.
