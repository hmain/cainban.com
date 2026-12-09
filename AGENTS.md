# Agent Bootstrap

This repository is the static landing page for Cainban (`index.html`,
`style.css`, `script.js`). Read `README.md` for the layout.

## Tests

Run `node --test` (Node 22). Tests live in `tests/` and run `script.js` in a
stub DOM, so no browser or dependencies are needed.

## Helper index

[.github/helpers.md](.github/helpers.md) lists the top-level helper functions in
`script.js`. It is generated: run `python3 scripts/ci/helper_index.py write`
after adding, renaming or removing a function. CI fails when a listed symbol no
longer exists.

## Test integrity

CI fails when no test passes, and when a test that exists on the base branch is
deleted or newly skipped. To accept a removal or a skip on purpose, add an entry
to `.github/test-waivers.json` (`kind`, `id`, `reason`) in the same pull
request. The owner approves that file in review. Check locally with
`python3 scripts/ci/test_integrity.py ratchet --base origin/main`.
