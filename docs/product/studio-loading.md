# Studio loading and recovery

On first open, the installed map and shell work immediately after hydration. Structure, routes and the analysis panels load on demand. Six related control analyses use a single cached program. Each invocation gets its own worker, model and termination signal. No work is sent to a server by the sample.

If a connection drops during navigation, the boundary keeps the shell and study state mounted. Use **Back to map** or **Download model** to keep a copy before reloading. A failed script may stay failed until the tab reloads. The model file contains the current system, including unsaved changes. It does not contain every transient panel setting or a worker's current result. Do not publish files with sensitive model information.

## Reproduction

Build with `npm run build:preview`, then run `node scripts/preview-cost.mjs`. The report includes HTML, the site icon, preloads, both fonts, scripts and styles. It counts the legacy fallback even in a modern browser, and reports gzip estimates per file. It fails if raw entry files exceed 3 MiB or entry scripts exceed 2,300 KiB. It also checks the sum of individual gzip sizes, with a limit of 1 MiB on entry and 2.5 MiB for all assets. These estimates include the legacy fallback and may differ from the bytes negotiated by one client.

The complete sample includes the analysis tools and proof exporters that open on demand. The 6 MiB full archive target includes an allowance of 8 KiB for directory headers and padding. The report keeps the target and reports any excess separately from the 7 MiB release ceiling. The target is currently exceeded. The documentation build limits the compressed download to 3 MiB, binds decompression to the exact reviewed tar length and checks its digest before extraction. Check the final compressed and inflated archive separately before pinning it.

An empty-cache Chromium comparison on the same machine used the electric drivetrain and the sample export. These are cumulative uncompressed response bytes without headers. Client caches, network compression and server timing affect transfer and latency.

| Screen | Eager load | On demand |
| --- | ---: | ---: |
| First map at 1440 and 390 px | 5,116,653 | 2,578,918 |
| Structure, then Routes at 1440 px | 5,157,676 | 2,661,255 |
| Return to map, Structure, Routes and Balance | 5,157,676 | 2,821,517 |

Run the browser tests in [view-recovery.spec.ts](../../tests/e2e/view-recovery.spec.ts) on the built preview. They block the next view's script after editing a quantity and compare the exported file with the last visible source. The operating limits, stability, switching, adaptive, joint and signal tests exercise each worker across four screen widths. The editor opens independently of optional screens. This is not an offline guarantee.
