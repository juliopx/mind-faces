## What and why

<!-- What the change does and why. Link the issue it closes: "Closes #N". -->

## How it was checked

- [ ] `pnpm check` passes (in `ts/`)
- [ ] New or changed behaviour has tests

## Checklist

- [ ] The pull request targets `develop`
- [ ] Generated files were regenerated, not edited by hand (`c/host/sync_faces.sh`, `pnpm bake:avatar`), and are committed with their source
- [ ] A behaviour change is in both halves (`ts/` and `c/`), or this says why it is not
- [ ] Golden images: unchanged, or updated with `pnpm goldens:update` for an intended visual change (say what changed)
- [ ] Docs updated (`README.md`, `ts/README.md`, `c/desktop/README.md`, `CONTRIBUTING.md`) where the change touches them
- [ ] The title follows Conventional Commits (`feat(avatar): …`), in English
