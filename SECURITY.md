# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub's
security advisories: on the repository's **Security** tab, choose **Report a vulnerability**
([how private reporting works](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)).

Include what is affected (the TypeScript library, the C engine or the desktop library, and the
version or commit), how to reproduce it, and what an attacker could do with it. You will get an
answer in the advisory; once a fix is out, the advisory is published with credit to you, unless you
prefer otherwise.

## Supported versions

Fixes go to `develop` and ship in the next release, a patch release when nothing else is pending.
Only the latest release is supported; there are no back-ported fixes to older ones.

## Scope

Of most interest: input the library parses from outside (an entity's expression map, emotion
glyphs, palette values, mesh data) and memory safety in the C engine, which runs on
microcontrollers and inside desktop apps.
