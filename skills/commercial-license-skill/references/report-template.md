# Review report template

Adapt the depth to the request; keep unresolved items visible.

## Conditions and coverage

Accepted/excluded licenses, commercial/source-sharing requirements, deployment and modification assumptions, reviewed files/artifacts, scan/tool version, offline/online mode, review date, excluded scopes and unsupported formats. State whether the CLI ran or the review used supplied material only.

## Findings

| Component and exact version | Observed license / chosen grant | Primary evidence and date | Usage / deployment | Policy fit | Confirmed obligations and unresolved scope | Action |
|---|---|---|---|---|---|---|

Keep facts separate from interpretation. `allow` is metadata triage, not a waiver of notices or a legal guarantee.

## Recommended alternative licenses and packages

| Candidate and exact version | License evidence and verification status | License publication date | Latest package update | Stars | GitHub | Required feature coverage / gaps | Transitive and native risks | Migration work / tests | Recommendation |
|---|---|---|---|---:|---|---|---|---|---|

Use the heading `추천 대체 라이선스` for a Korean report. Use the exact license text or its steward for the license publication date, and the registry's latest package release date for the update. Keep the source's published date precision. Use the upstream GitHub repository URL and its star count as observed on the review date. Show `-` when a field is unavailable.

Rank license fit before feature and migration preferences. Include one, two or no candidates according to available evidence. Explain when a keep-and-comply path is feasible. Cite exact artifact paths or upstream versioned URLs; do not cite only a search snippet.

## Follow-through

For each blocker, list the concrete action, the policy or verified grant behind it, and any unresolved question. Record only test results actually observed. If legal review is needed, name the precise trigger and uncertainty. Keep the scope of each obligation attached to its component.
