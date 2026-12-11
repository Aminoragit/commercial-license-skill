# Worked license-review examples

These examples use invented component names and supplied declarations. They illustrate reasoning and output format; they are not findings about real packages, legal clearance, or executed scan/model results.

## 1. Review supplied artifacts without a shell

**Request:** "Check this proprietary desktop release. We accept MIT and Apache-2.0. Review only the supplied files; no shell or browsing is available."

**Supplied evidence:** `package.json` declares `sample-format@1.2.3` with `license: "MIT"`. `assets/fonts/display.ttf` is listed in an inventory without a license or origin. No lockfile, installed artifact or full license text is provided.

**Expected response excerpt:**

Coverage: supplied manifest and asset inventory only. No CLI scan, upstream verification or transitive dependency review ran. Distribution is a proprietary desktop release; modifications are unspecified.

| Component/version | Observed grant | Evidence | Policy result and obligations | Decision / next action |
|---|---|---|---|---|
| sample-format@1.2.3 | MIT declaration | Supplied package.json; record the actual review date | Declared ID matches the allowlist; exact artifact grant and required notices are unverified | Unresolved: obtain the versioned artifact's LICENSE and lockfile before release clearance |
| display.ttf; version unknown | No grant supplied | Supplied asset inventory; record the actual review date | Cannot infer font rights from the application's license | Unresolved: obtain font provenance and exact redistribution terms, or remove/replace before shipping |

Do not fabricate a repository URL, transitive inventory, successful scan or verified replacement. The font blocker remains in the final next-action list.

## 2. Preserve cumulative SPDX obligations

**Request:** "The declaration is `(MIT OR Apache-2.0) AND GPL-3.0-only`. Can I choose MIT and mark it MIT-only?"

**Expected response:** The `OR` allows a choice inside the parentheses; the `AND GPL-3.0-only` remains cumulative. Selecting MIT does not make the whole expression MIT-only. Identify the exact artifact and grant, what the application distributes, modifications and integration before assessing source obligations. GPL can permit commercial activity. Report the expression as a mismatch to an MIT-only policy and keep the release question unresolved pending those facts.

## 3. Avoid a functionally unrelated replacement

**Request:** "Replace a tool that encodes H.264 video with an MIT-only library. Our application must stay private."

**Expected response:** Establish required encoders, input/output containers, platform targets, hardware acceleration and delivery model. A still-image resizing library is not a video encoder substitute. Check the exact candidate and build, native/transitive components and codec terms using primary sources. If none can be verified against the required operations and license conditions, report "No verified candidate" and give the missing evidence or requirement tradeoff. Propose implementation only when the user requests it; do not claim a drop-in replacement or run installation hooks to inspect terms.
