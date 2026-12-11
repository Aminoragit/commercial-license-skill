# Executable documentation example

`before/` and `after/` are **synthetic documentation fixtures**, not published packages or third-party implementations. `gpl-demo` is only a made-up metadata entry. Do not install it. The `before` application demonstrates a call site and is not executable without an implementation. No GPL implementation is included or translated.

The demonstrated requirement is removing duplicate primitive values while preserving first appearance. The replacement uses JavaScript's built-in `Set`; broader compatibility with a real package is not implied. Source, manifest and lockfile changes are shown together.

From the repository root:

```bash
node ./bin/commercial-license-skill.mjs scan docs/examples/before --allowed-licenses MIT,Apache-2.0 --no-snippets --fail-on review
node ./bin/commercial-license-skill.mjs scan docs/examples/after --allowed-licenses MIT,Apache-2.0 --no-snippets --fail-on review
git diff --no-index -- docs/examples/before/src/unique.mjs docs/examples/after/src/unique.mjs
```

Expected scan exit codes are 2 before and 0 after. No dependency findings in the second scan establish only the local dependency inventory, not universal release clearance.

The terminal images display actual local CLI output, typeset in a terminal frame. Long reports are visibly marked as excerpts; the full output remains in `transcripts/`. The platform cards are **workflow examples**, not native app screenshots, recorded model responses or proof that every host was executed. They show the documented adapter path, a suggested request and the same demonstrated patch. Chat-only hosts receive supplied files and return a suggested diff unless their environment separately grants editing access.

The report, candidate discovery and source diff images can be reproduced from these fixtures and the CLI. Existing host path references are in [the installation guide](../../skills/commercial-license-skill/references/framework-install-paths.md).

## Replace a PNG resize operation

Copy [the comparison script](png-resize.mjs) into an empty scratch directory. It compares ImageMagick's point filter with PNG decoding and encoding from `pngjs` and an application-side nearest-neighbor loop. It uses generated images and checks RGBA output, dimensions and invalid input.

```bash
npm install --save-exact --ignore-scripts pngjs@7.0.0 @imagemagick/magick-wasm@0.0.47
node png-resize.mjs
```

The baseline is for the comparison only. A migrated PNG-only application uses `pngjs` and its resize code. The example covers aspect-ratio-preserving PNG resizing with nearest-neighbor sampling. Recheck any required color profiles, formats or resize modes separately.

On Windows and Linux with Node.js 24, both implementations produced identical pixels for the two generated resize cases and rejected the malformed input. A separate install containing only `pngjs@7.0.0` had one dependency record with the MIT grant and no runtime transitive dependencies. The full `jimp@2.3.0` bundle passed the image behavior checks but introduced declarations outside the selected MIT, BSD, Apache and ISC allowlist, plus one unresolved declaration.

## Replace a fuzzy string lookup

Copy [the comparison script](fuzzy-match.py) into an empty scratch directory. The application calls `process.extractOne` with `fuzz.ratio` and a cutoff of 80. Run each implementation in its own install directory with Python 3.12 on Linux x86-64.

```bash
mkdir before after
printf 'fuzzywuzzy==0.18.0\n' > before/requirements.txt
printf 'thefuzz==0.22.1\nrapidfuzz==3.14.7\n' > after/requirements.txt
python -m pip install --only-binary=:all: --target before/.deps -r before/requirements.txt
python -m pip install --only-binary=:all: --target after/.deps -r after/requirements.txt
PYTHONPATH=before/.deps python -B fuzzy-match.py fuzzywuzzy
PYTHONPATH=after/.deps python -B fuzzy-match.py thefuzz
commercial-license-skill scan before --allowed-licenses MIT --no-snippets --fail-on review
commercial-license-skill scan after --allowed-licenses MIT --no-snippets --fail-on review
```

Both versions passed all five cases on Linux x86-64 with Python 3.12.16. These cover normalization, a typo, tie ordering, cutoff rejection and empty choices. The MIT-only scan returned exit 2 for `fuzzywuzzy@0.18.0` and exit 0 for `thefuzz@0.22.1` with `RapidFuzz@3.14.7`. The installed wheels contained the corresponding GPLv2 and MIT license texts. The tested RapidFuzz wheel contains native extensions that link to Linux system libraries. The example covers the specified lookup and wheel. Check other scorers, threshold-sensitive inputs and target wheels before migrating a different application.

[FuzzyWuzzy release](https://pypi.org/project/fuzzywuzzy/0.18.0/) · [TheFuzz release](https://pypi.org/project/thefuzz/0.22.1/) · [RapidFuzz release](https://pypi.org/project/RapidFuzz/3.14.7/)

## Refresh the rendered examples

To refresh the rendered examples, run `node scripts/render-examples.mjs` from the repository root with Playwright available to that script. `README_RENDER_MODULES` can point to an existing dependency directory and `README_BROWSER` to a browser executable. The renderer executes scans, verifies the four shown behaviors, saves full transcripts, installs the skill only in `.commercial-license-skill/qa/installer-demo`, and captures HTML frames. It does not call any hosted model or alter user-level host configuration. Playwright is an authoring dependency, not a product runtime dependency.
