# Private trial reader

This optional Cloudflare Worker reads a single trial from a private R2 bucket through a service binding. It has no public route, model client or device connection. Use a separate deployment, bucket, grant and credential service for each tenant and environment. Keep the bucket private and restrict publishers to a trusted intake process. The binding permits object operations. The implementation uses only get.

## Before installation

1. Verify the Fabric1 installation, organization, access policy and MCP contract. Confirm that `project_queue` and `work_project` accept `measurement` and publish a measurement version after review. Use only records authorized for this workspace.
2. Copy [the reader configuration](wrangler.jsonc) and [the observer fleet configuration](../fleet/wrangler.observer.jsonc). Give each an organization-specific name. Set the R2 bucket and the OBSERVATIONS service to that private reader. Leave workers.dev, preview URLs and invocation logs off. Use private bindings or an explicitly authorized route for dispatch.
3. Follow the [fleet provisioning guide](../fleet/README.md) for the MCP endpoint, short-lived identity binding and dispatch credentials. Use the exact role Observer. Set runs read and write for queue access and receipt handling. Leave model credentials, model name and PERFORMER unset. Keep the fetch_redirect_error compatibility flag on the fleet deployment. Settings are deployment configuration, never task inputs.
4. Dry run both bundles. Verify destination, bucket, retention, private access and identities before releasing the reader, then the dedicated fleet. Start with one synthetic project. Check that trial values stay out of logs. Compare each dispatch receipt with its project. Disable dispatch and revoke the grant before rollback. Preserve evidence according to workspace policy.

## Record format

After launch, the trusted intake process places a JSON object at `projects/<project>/<task>.json`. Use the exact assigned task ID including any component namespace. An object belongs to one project and task. For example, the first temperature request in the sample uses a record like this one.

```json
{
  "format": "fabric1.trial.v1",
  "request": {
    "project": "prj_00000000000000000000000000000000",
    "task": "observe_1",
    "test": 0,
    "path": "outlet",
    "timeUnit": "hour",
    "unit": "k",
    "at": 2,
    "settings": { "load": 20, "speed": 1 },
    "cost": 1,
    "tolerance": 1
  },
  "trial": "simulated-rack-001",
  "value": 301.5
}
```

Replace the example identifiers, conditions and value. Use a separate independently reset trial per observation. Keep source evidence, reset records, calibration certificates and publisher identity under your retention controls. Preserve the exact object version and contents independently if objects can be overwritten. An R2 version reference does not preserve overwritten data. A project ticket identifies the current attempt. The reader inserts it at read time. Do not write tickets into the bucket.

The object must fit in 65,536 bytes. The reader compares every requested field, including original time and units. The settings object can have any key order. Unknown or duplicate properties, missing fields, mismatched conditions and oversized records do not produce a reading. Only the ticket, trial, R2 version reference, value, time and units return to Fabric1. Review references and source integrity independently. A trusted publisher could still submit false evidence.

## Local verification

Use Node and the repository dependencies. The following example uses a scratch directory outside the source tree. The verification installs no services. It uses a local R2 emulator and an intercepted MCP exchange with the real Fabric1 transition functions.

```sh
scratch="$(mktemp -d)"
npm install --prefix "$scratch" --no-save wrangler@4.177.0
wrangler="$scratch/node_modules/.bin/wrangler"
"$wrangler" deploy --dry-run --config workers/observations/wrangler.jsonc --outdir "$scratch/reader"
"$wrangler" deploy --dry-run --config workers/fleet/wrangler.observer.jsonc --outdir "$scratch/fleet"
NODE_PATH="$scratch/node_modules" node scripts/check-observation-worker.mjs "$scratch/fleet/index.js" "$scratch/reader/index.js"
```

The [recorded run](../../docs/product/review/observation-worker.json) checked four matching model cases, nine missing or malformed records and one out-of-range reading. No production installation is implied. The model token count is zero. R2, Workers, MCP and database operations still consume resources.
