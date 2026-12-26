# Client reviews and signed activity

[Access model](../rbac.md) · [Reviewer guide](https://docs.admetos.si/pipes/audit) · [Verifier](../../public/verify-audit.mjs)

## Responsibility

| Control | Authority | Evidence |
| --- | --- | --- |
| Organization membership and delegated agents | Admetos Accounts and Govern | Issuer, application, active membership and revocation delivery |
| Grant to a REST or MCP client | Workspace Admin or Owner | Local token ID, current issuer, scope, expiration, decisions and usage |
| Project commands | Fabric1 with the current grant and a live workspace | Task receipt and attempt, scoped grant, lease and policy |
| Activity signature | Installation operator | Key provenance, public fingerprint and retirement record |
| Retention | Independent custodian | Original signed file, trusted public key, verification result and related approval |

A local access review confirms continued need. It cannot grant permissions, extend expiration or override a centrally issued decision. Use **Settings → API tokens** to inspect a client. Filter by owner, name or capability, then use **Review due** to focus on active and paused clients without a current review. Check the originating membership, workflow restriction, actual permissions and expiration. The recent count is limited to matching entries among the last 500 protocol events. The last-use timestamp is coalesced to one write per second.

Recorded decisions set the next review for 7, 30 or 90 days. Pausing blocks admission of new calls and is rechecked on queued project writes. It cannot recall a side effect already in progress. Revoking permanently closes the grant. Reissuing requires a new client secret. A newly invited member cannot use a grant bound to their previous membership. Undated legacy grants without a verifiable issuer require replacement.

## Configure signing

1. Have the operator generate a dedicated Ed25519 keypair in the approved key-management environment. Provision the private key in PKCS#8 PEM as the server-only variable `FABRIC_AUDIT_SIGNING_KEY`. Multiline PEM and escaped newlines are supported. Do not reuse session, webhook, graph or connection keys.
2. Retain the public key in SPKI PEM, the workspace, approved operator, trust period and a SHA-256 fingerprint of the public SPKI DER in an independently controlled register. The signed-in UI displays a comparison fingerprint. A key downloaded with the file cannot independently establish trust.
3. Open **Settings → Audit log** on a verified installation. Filter by actor, action, workflow, outcome, transport or UTC time. Use **Export → Download signed record**. The private key stays on the server. Without a configured signer the export dialog still offers the existing CSV.
4. Use an independently reviewed copy of the Node verifier. To save the checked JSON, supply a new output filename. The verifier never overwrites an existing file.

```sh
node public/verify-audit.mjs activity.jws trusted.pem workspace-id
node public/verify-audit.mjs activity.jws trusted.pem workspace-id events.json
```

The verifier requires Node 20 or later and only uses built-in modules. It checks the compact JWS signature, protected algorithm, file type, key fingerprint, workspace, event count, distinct IDs and dates. Match the request ID to the separate `audit.export` receipt and check known event IDs against the original workspace. Store all evidence under the retention policy. Protect both signed and decoded records. Signatures do not encrypt content.

## Limits and recovery

Each export uses a fixed upper time bound and the chosen filters. An Admin or Owner must still hold the original membership when each subsequent page is requested and immediately before release. The service limits a reviewer to six export attempts per minute per workspace. It reads up to 40 pages of 500 records and includes up to 10,000 matching events. A sparse transport filter can need many pages. A repeated event, repeated cursor, excess results, lost access or a changed key requires another request. Split a busy period into smaller intervals. An export covers retained matching records returned at read time. It cannot establish completeness after deletion, backfill or an independent service failure.

The signed record preserves event IDs, dates, actions, outcomes, channels and a short allowlist of grant decisions. Actor and target references are local to this file. Raw metadata, token values, names, email addresses, workflow payloads and prompts are excluded. The separate CSV contains original IDs and metadata and quotes spreadsheet-sensitive fields. Restrict it to the smallest appropriate audience.

When rotating the key, record the cutover, preserve previous trusted public keys, verify a fresh sample and check the old evidence against its pinned key. If the key may have been exposed, stop signing, quarantine affected exports, retain independent evidence and involve the security owner before resuming. These controls support operational evidence. SOC 2 attestation needs a defined scope, effective procedures and an independent assessment.

## Checks

[Grant tests](../../tests/unit/agent-grants.test.ts) cover expiry, re-invitation, role changes, concurrent reviews and access checks. [Evidence tests](../../tests/unit/audit-evidence.test.ts) check sparse pages, truncation, unauthorized reads, altered files, record scope and key rotation. [Browser checks](../../tests/e2e/audit-export.spec.ts) retrieve the file, public key and verifier, compare the verifier with source and run it in a separate Node process against a disposable installation.
