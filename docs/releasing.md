# Versions

## What a number promises

[Semantic versioning](https://semver.org), with one addition: **figures are part of the interface.**

| Part | Moves when |
| --- | --- |
| Major | A public name or a type changes so that programs must be changed |
| Minor | Something new; or **any figure, default or question changes** for the same input |
| Patch | Nothing of that: wording, documents, speed, a crash fixed |

Before 1.0 the first two are one: a minor version may do both. Pin an exact version in an application, read the changelog, and
compare your own figures before you take the next.

[CHANGELOG.md](../CHANGELOG.md) has a section **Figures** in every version that changes a result: what changes, for whom, by which
rule. Programs built on the engine can take it over for their users.

Public are the names exported from `@rechenblock/tax-engine`, `/model`, `/csv`, `/cases` and `/tree`, the ids of the outcomes in the decision tree, the table and the case files, and the
commands. Not public: the ids inside a result, the order of steps in an explanation and their exact wording.

## Making one (maintainers)

1. `CHANGELOG.md`: what is under "Unreleased" is complete and says what changed for users.
2. `npm version minor` (or `patch`): runs all checks, moves "Unreleased" under the new number, commits and tags. If your npm is set to
   `ignore-scripts`, add `--ignore-scripts=false`: otherwise it skips the checks and the changelog without a word.
3. `git push --follow-tags`.

The tag starts [`release.yml`](../.github/workflows/release.yml): the checks again, then npm, with a signed statement
([provenance](https://docs.npmjs.com/generating-provenance-statements)) of which commit and which workflow the package was built
from, then a release on GitHub with the same package attached. The package is built in a job that may publish nothing; the job that
may runs no code of the repository or of a dependency, it signs and publishes that file. No npm password or token is kept in this
repository. A new version can take some minutes until npm hands it out.

To check a package you have: `npm audit signatures`, or for the file of a release
`gh attestation verify <file> --repo rechenblock/tax-engine`.
