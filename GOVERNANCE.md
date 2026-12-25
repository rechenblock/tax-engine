# How decisions are made

The project belongs to [Rechenblock](https://rechenblock.de) and is maintained by Igor Isaev
([@itoldya](https://github.com/itoldya)), who has the last word on what is merged.

**What decides a question of tax**, in this order:

1. the statute;
2. rulings of the Federal Fiscal Court (BFH), as far as the administration applies them;
3. letters of the Federal Ministry of Finance and other official statements;
4. rulings of the fiscal courts, for questions nobody above has answered;
5. published opinions, for a setting beside the default.

Not the number of voices, and not which result is cheaper. The reasons are written down: with the rule in
[docs/rules-de.md](docs/rules-de.md), or as a [decision](docs/decisions/README.md).

**What decides everything else** is whether it makes the engine more correct, easier to check or easier to keep working on.

**Becoming a maintainer:** whoever has sent several good changes and answered for them is asked. Merging a change of what is calculated
then takes two people.

**Interests.** Rechenblock is the first user of this engine, and its needs come up here often. They get no other treatment: the same
sources, the same cases, in public. A change that would serve the app and make the engine wrong is not made.

**If the project should end**, that will be said in the README, and the licence lets anybody go on.
