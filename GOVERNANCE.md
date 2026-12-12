# Governance

How mind-faces is run: who decides, who can do what, and how releases happen. How to contribute is in
[`CONTRIBUTING.md`](CONTRIBUTING.md).

## The lead maintainer

Julio ([@juliopx](https://github.com/juliopx)) started the project and is its lead maintainer. He has
the final say on what goes in, on the roadmap, on releases and on this document, and he owns the
repository's settings, its secrets and the published packages (npm `mind-faces`, ESP Component Registry
`juliopx/mind_faces`).

## Roles

| Role | Who | What they can do |
|---|---|---|
| **Contributor** | Anyone who opens an issue, a discussion or a pull request | Report bugs, propose features, send pull requests to `develop`, review others' pull requests (a review from anyone is welcome; it does not count as the required approval) |
| **Triager** | Contributors the maintainers invite (GitHub's Triage role) | Label, assign, close and reopen issues and pull requests, mark duplicates, move questions to Discussions |
| **Maintainer** | Contributors the lead maintainer invites (GitHub's Write or Maintain role), listed in [`.github/CODEOWNERS`](.github/CODEOWNERS) for the paths they look after | Everything a triager can do, and approve and merge pull requests into `develop` for their paths once the check is green |

Only the lead maintainer merges the release pull request, changes the repository's settings or
rulesets, or handles the publishing credentials.

## Becoming a maintainer

There is no fixed count. Someone who has contributed for a while, with pull requests that landed and
reviews that helped, and who keeps the project's rules (one change per pull request, TypeScript as the
source of truth, the check green), may be asked by the lead maintainer, or may ask. A triager is
invited the same way, for steady help with issues. The lead maintainer decides; the new maintainer is
added to `CODEOWNERS` in a pull request. A maintainer who steps back, or is inactive for a long time, is
moved back to contributor, with thanks.

## Decisions

- **Day to day,** in the open: in the issue or the pull request. A pull request merges with a code owner's
  approval and a green check (`CONTRIBUTING.md`, "Commits and pull requests").
- **Larger changes** (a new public API, a breaking change, a new platform, a new dependency) start as an
  issue or a discussion before the code, so the design is agreed first.
- **When people disagree,** the maintainers try to reach consensus; if they cannot, the lead maintainer
  decides.

## Releases

Releases are cut from `develop` by release-please: it keeps a release pull request with the next version
and the changelog, and the lead maintainer decides when to merge it. Merging it tags the version,
moves `main` to it and publishes the npm package and the ESP-IDF component (`CONTRIBUTING.md`,
"Releases"). Fixes ship as the next patch release; there are no back-ported release branches.

## Where to talk

- **Issues:** bugs and feature requests, with the templates.
- **Discussions:** questions, ideas that are not yet a feature request, and showing what you built.
- **Security problems:** privately, as [`SECURITY.md`](SECURITY.md) explains; never in a public issue.

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
