#!/usr/bin/env bash
# Fails when .github/README.md and FORK.md disagree about which features the fork has.
# FORK.md rows start each reason with a tag ("inbox: ..."); the README names tags in
# "features:" comments, beside the text that describes them or in its internal list.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

in_fork="$(grep '^| `' FORK.md | grep -oE '(\| |; )[a-z][a-z0-9]*(-[a-z0-9]+)*: ' | tr -d '|;: ' | sort -u)"
in_readme="$(grep -oE 'features: [a-z0-9 -]+' .github/README.md | sed 's/^features: //; s/ *--$//' | tr ' ' '\n' | sed '/^$/d' | sort -u)"

missing="$(comm -23 <(echo "$in_fork") <(echo "$in_readme"))"
stale="$(comm -13 <(echo "$in_fork") <(echo "$in_readme"))"
[[ -z "$missing" ]] || printf 'In FORK.md but not described in .github/README.md:\n%s\n' "$missing" >&2
[[ -z "$stale" ]] || printf 'In .github/README.md but no longer in FORK.md:\n%s\n' "$stale" >&2
[[ -z "$missing$stale" ]] || exit 1
echo "readme-check: $(echo "$in_fork" | wc -l | tr -d ' ') features match"
