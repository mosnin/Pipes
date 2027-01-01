# Studio loading and recovery

On first open, the map remains visible while the controls load. The standalone sample replaces an inert snapshot with the live editor. The authenticated application hydrates with Next.js. Structure, routes and the analysis panels load on demand. Six related control analyses use a single cached program. Each invocation gets its own worker, model and termination signal. No work is sent to a server by the sample.

If a connection drops during navigation, the boundary keeps the shell and study state mounted. Use **Back to map** or **Download model** to keep a copy before reloading. A failed script may stay failed until the tab reloads. The model file contains the current system, including unsaved changes. It does not contain every transient panel setting or a worker's current result. Do not publish files with sensitive model information.

## Public sample

A single ES module build shares code between the sample, its deferred panels and its analysis workers. A worker still runs in a separate JavaScript context. Shared bytes do not give it access to another worker’s state. Only the sample route, public tool and skill descriptions, and locally bundled assets go into the download. The export checks static imports, worker destinations, fonts and the prerendered workspace before replacing `out`. Module links stay relative when the host moves the lab under another path.

The document denies API connections, form submissions, embeds and external scripts. Its only inline script sets the initial theme and is bound to a SHA-256 digest. The host can impose further restrictions. Workers load same-origin modules and need their own response policy on a host that supplies headers. Review new worker dependencies for network use. This sample is for non-sensitive examples.

## Reproduction

Run `npm run test:preview` to check the sample boundary. Build with `npm run build:preview`. This runs `node scripts/preview-cost.mjs` on the exported site. The report includes HTML, the site icon, the entry module and its transitive imports, both fonts and the combined sheet. It estimates gzip sizes per file. It fails if raw entry files exceed 3 MiB or entry scripts exceed 2,300 KiB. It also checks the sum of individual gzip sizes, with a limit of 1 MiB on entry and 2.5 MiB for all assets. Actual transfer depends on browser cache and server compression.

The complete sample includes the analysis tools and proof exporters that open on demand. The 6 MiB release limit includes an allowance of 8 KiB for directory headers and padding. The size check fails the build on an overrun. The documentation build limits the compressed download to 3 MiB, binds decompression to the exact reviewed tar length and checks its digest before extraction. Check the final compressed and inflated archive separately before pinning it.

## Opening an analysis

Each analysis loads through its own import. Related code can still be cached and shared. In particular, opening Capacity no longer loads Timing, Reliability, Experiment and the rest of the operations panels together. The sample also waits to load the agent catalog until the first visit to the product map, Agents or Settings. A project that needs a signal, handoff or measurement compiler loads it on demand and still performs the source checks before saving.

An empty-cache comparison in Chromium started in [the regional grid](https://docs.admetos.si/pipes/lab#/studio?example=region), opened the capacity proof and then searched for `check-continuous-limits` in the product map. Both 1,440 px and 390 px windows gave the same JavaScript byte counts. These are incremental response bodies after decompression, including newly requested worker scripts. Gzip estimates compress each script separately at level six. Browser caches, codecs and network latency can change delivery time.

| Action | Before, bytes | After, bytes | After, files | After, gzip estimate |
| --- | ---: | ---: | ---: | ---: |
| Open map | 1,742,049 | 1,597,010 | 32 | 515,633 |
| Open capacity proof | 1,391,476 | 39,867 | 3 | 13,920 |
| Search the product map | 101,565 | 148,776 | 6 | 47,450 |
| All three | 3,235,090 | 1,785,653 | 41 | 577,003 |

The baseline was [4bffdf1](https://github.com/mosnin/Pipes/commit/4bffdf19b3467417e8066bb8466b97fd33db92b8). The first directory visit is larger because it now pays the catalog cost. The comparison covers this route sequence. Visiting every panel can cost more compressed bytes and requests due to module boundaries. It does not measure total session latency.

The [standalone compiler](../../scripts/preview/elements.mjs) also shares repeated element creation calls within each module. It passes the original factory and values in evaluation order. It leaves getters, computed properties, inferred method names and spreads alone. The transformation runs before minification and asset hashing. It adds no external dependency, script evaluation or browser decoder. The normal Next.js build uses its own compiler.

[Graph tests](../../scripts/preview/graph.test.mjs) follow actual static imports and fail if one independent view loads another or pulls in the catalog. [Element tests](../../scripts/preview/elements.test.mjs) compare the original and compact modules including nested expressions, keys, order, shadowed bindings, exception handling and skipped forms.

For a browser check, run [view-recovery.spec.ts](../../tests/e2e/view-recovery.spec.ts) with `FABRIC1_PREVIEW` pointing to a served export. Interrupting a view after an edit must leave the current model available to download. Interrupting the public catalog must leave Studio accessible. Repeat on desktop and phone.
