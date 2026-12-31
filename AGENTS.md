## Mandatory AI build review

Codex and all other AI assistants must consult the current Master Build Pack through authorized access before editing and before every build. Review target, scope, tests and rollback. Stop if access or verification fails. Record the revision and applicable sections in private notes.

Run the trusted internal review check outside this checkout for this repository and the full current git commit SHA. Only after success, set BL_AI_BUILD=1 and BL_REVIEWED_HEAD to that SHA for the build. Run node .github/scripts/check-pack.cjs --check from the repository root before any build, including static, nested and native targets. Recheck on every build. Do not publish private documents, URLs, proofs, configuration or credentials.

After verifying the latest PR head, attest in the PR description on its own line using Build-Review: OWNER/REPO@FULL_SHA with the actual repository and complete commit ID. Repeat after every push. The public check confirms only this attestation. Never attest without performing the private review.
