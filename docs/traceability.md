# Machine-checkable traceability (P04/P05/P06)

The approved PRD and ARCHITECTURE remain the requirements and technical authority.
STATUS is the only execution ledger. The JSON file is a small mapping, **not** a
second status database. The starter contains none of the active client documents.

## Document and mapping format

P04/P05 create nine ordered second-level headings, e.g. `## 1. Business Overview`
through `## 9. Non-Functional Requirements`. Use stable IDs such as `PRD-01-001`.
P05 creates `.github/traceability.json` following this **illustrative** shape (replace
all sample requirements, tickets and paths with real approved scope):

```json
{
  "version": 1,
  "requirements": ["PRD-01-001"],
  "tickets": [
    {
      "id": "T01",
      "requirements": ["PRD-01-001"],
      "dependsOn": [],
      "tests": ["tests/feature.test.ts"],
      "visual": false,
      "manualOnlyReason": ""
    }
  ]
}
```

Map all requirement IDs to tickets. Ticket IDs are T01, T02, etc. Dependencies must
exist and be acyclic. Test paths must be under `tests/` or `python-workers/tests/`.
Planned test paths need not exist until ticket completion. If a ticket truly needs
manual-only verification (for example documentation), provide a specific approved
reason of at least 12 characters instead of inventing a test. For visual tickets,
set `visual: true` and include a project-specific `tests/e2e/` screenshot test using
Playwright's `toHaveScreenshot`. The starter fixture is insufficient for product UI.
UI projects require at least one such ticket.

STATUS contains exactly one machine-readable three-column row per planned ticket:

| Ticket | State | Evidence |
| --- | --- | --- |
| T01 | NOT STARTED | - |

States: NOT STARTED, IN PROGRESS, BLOCKED, DONE. Only one active ticket is allowed.
Dependencies must be DONE before work starts or closes. Keep detailed evidence and
next eligible ticket elsewhere in the same STATUS file; do not add extra columns to
these rows. Do not use pipe characters inside the evidence cell. Before closing,
run Local Gate, record actual results, set DONE only after acceptance, then rerun
`node scripts/traceability.mjs` against the final ledger. Commit one bounded ticket.

## Verification

- `node scripts/traceability.mjs`: structural coverage, dependencies, state and mapped
  evidence files. The Fast Gate also runs this check.
- `node scripts/traceability.mjs --release`: additionally requires all tickets DONE.
  Run this at P20 release approval, not on intermediate CI commits.
- `node scripts/design-max.mjs`: validates the activation contract independently.

The validator cannot establish whether a requirement is correct, whether a test
meaningfully proves it, or whether manually recorded evidence is truthful. P19 and
P20 must inspect real tests, results and approvals. Do not treat structure as proof.
## Recovery authorization (P06–P10)

The approved plan and STATUS remain authoritative for scope and completion. APEX
stores repair transitions as empty-tree-diff commits on the current task branch:
no client files, index entries or unrelated working changes are committed.
Use a full Git checkout. During P05, pipe the authorized reviewer's Ed25519
**public** SPKI PEM from outside the checkout to `node scripts/recovery.mjs enroll`
on stdin. The command validates before creating `.github/recovery-approver.pem`,
never overwrites an existing key, and does not stage or commit. Review and
commit the validated public key with the approved plan. Existing
plans need no schema conversion; enroll the approved public key before the
first repair or early-stop decision. The reviewer keeps the private key outside
the checkout and unavailable to the executing agent.

Use `node scripts/recovery.mjs` with the following arguments:

| Action | Effect |
|---|---|
| `execute T01` | Check the active, dependency-ready, committed ticket before P06/P07 work. Not a substitute for human task approval. |
| `status T01` | Inspect the incident, phase and charged attempts; never grants a repair. |
| `open T01 failing-check` | Record a targeted failure once. Shared gate failures on the active task are recorded by the verifier. A different label cannot replace a pending incident. |
| `repair T01 new-diagnosis` | Charge one of two attempts **before** editing. A new process cannot charge the same attempt again while it is pending. |
| `unsuccessful T01` | Record a failed targeted reproducer (keep actual evidence in STATUS); no refund. Failed shared gates record this automatically. |
| `repair T01 same-failure` | Persist an immediate stop. Other reasons: scope, security, integrity, destructive, approval. |
| `challenge T01`, then `reopen T01 BASE64_SIGNATURE` | Only a stopped case can receive a new budget. The reviewer explicitly approves by signing the exact UTF-8 challenge **without a trailing newline** with the pinned Ed25519 private key. Neither a typed approval flag nor an old signature suffices. Reopening does not grant scope or change ticket state. |

To sign, pass the challenge bytes to the reviewer's Ed25519 signer, e.g.
`openssl pkeyutl -sign -rawin -inkey PRIVATE_KEY_PATH -in challenge.txt -out signature.bin`
on the reviewer's machine. Base64-encode the raw 64-byte signature. The key is
pinned to the first reservation/stop commit of the case. Never paste the private
key into the agent or store it in the project.

After interruption inspect status. For a reserved attempt revalidate its
existing work or record it unsuccessful, **do not reserve replacement attempts**.
Rerun the original reproducer; map the regression into the full gate. Fast or
a focused runtime pass cannot resolve a case. Local or Release must succeed;
a Release failure requires Release. Only then may normal STATUS acceptance
proceed. The two attempts authorize agent-driven corrections, not automated
code repair. Docker readiness/recovery polling does not allocate attempts.

Keep the full task history in handoffs, including its empty recovery commits;
do not squash them during an open case. Atomic Git reference updates prevent
concurrent claims. A shared local per-ticket reference detects checkouts behind
recorded attempts. Use forward reverts for code rollback or a separate clone
for the certified fallback; do not rewind/delete the journal to reopen work.
Missing, shallow, conflicting or corrupt history requires restoration from
the authoritative branch, not a fresh count. These are workflow controls:
they do not mediate filesystem writes or defend against replacing Git history,
the approved key, verifier code, or using an unrelated clone as a false authority.
