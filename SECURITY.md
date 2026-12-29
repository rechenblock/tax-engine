# Security

**Report a weakness privately**, through
["Report a vulnerability"](https://github.com/rechenblock/tax-engine/security/advisories/new) or by e-mail to <kontakt@rechenblock.de>. Please
no public issue. You will hear from us within a few days, and get the credit when it is fixed, if you want it.

Supported is the latest version.

| Concerns security | Does not: an ordinary [issue](https://github.com/rechenblock/tax-engine/issues/new/choose) |
| --- | --- |
| A table or a case that makes the engine or the playground run code | A wrong figure |
| Data leaving the playground | A crash on a damaged file |
| Something in the npm package that is not in this repository | A missing check of odd input |
| A way to get a change published without review | |

What protects you:

- The engine has no network access and one dependency. The playground may not connect anywhere; its content security policy says so to
  the browser.
- Versions are built and published by GitHub Actions with a signed statement of their origin (`npm audit signatures` checks it). There is
  no npm token that could be stolen, and the step that may publish runs neither code of this repository nor of a dependency.
- Actions are pinned to exact commits, workflows are scanned, dependencies are updated by pull request.

**You found somebody's real data** in an issue or a case? Tell us the same way; it will be removed.
