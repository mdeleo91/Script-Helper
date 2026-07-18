# Crash triage — Mithos "random crashes when using any feature" (report received 2026-07-18)

User report: *"Any time I use any of the features inside the software, it will more often
than not crash on me… I'm not sure if it's an issue on my end or something wrong with the
software itself."*

Log analyzed: `%APPDATA%\Mithos\logs\main.log`, spanning 2026-05-14 (v1.0.2) through
2026-07-14 (v1.1.18), Windows x64, Electron 37.3.1 / Chrome 138, Steam build (appId 3990740).

> Note: this repository only contains the early web prototype (v0.1.0, no Electron main
> process, no canvas drawing code). The code implicated below lives in the shipped Mithos
> codebase, so this document records the diagnosis and the fixes to apply there.

## What the log shows

### 1. The crash itself: native renderer/GPU process crashes, not a JS error

Every "crash to restart" event is a `render-process-gone` with `reason: 'crashed'` and one
of two exit codes:

| Exit code | Meaning | Count (approx.) |
|---|---|---|
| `-1073741819` | `0xC0000005` — STATUS_ACCESS_VIOLATION (native segfault) | ~12 |
| `-36861` | Non-NTSTATUS code Chromium emits for abnormal renderer death; in the wild it accompanies GPU/compositor-related kills | ~20 |

In addition the **GPU process itself dies** three times on 2026-07-14:

- `child-process-gone { type: 'GPU', exitCode: -1073741819 }` (access violation, twice)
- `child-process-gone { type: 'GPU', exitCode: -1073740791 }` (`0xC0000409`
  STATUS_STACK_BUFFER_OVERRUN — the code a GPU driver abort typically produces)

A JavaScript bug cannot produce these exit codes; this is native memory corruption or a
GPU driver fault inside Chromium's rendering pipeline. That matches the user's experience:
the window dies instantly with no error dialog, and only "using features" (i.e., causing
rendering work) triggers it.

### 2. Timeline: crashes begin at v1.1.13 and escalate

- v1.0.2 → v1.1.4 (May 14 – Jun 21): **zero** renderer crashes across ~10 sessions. Only
  benign noise (a `NotFoundError: Requested device not found` unhandled rejection on Jun 1 —
  a media-device request, unrelated; and pdf.js "Worker task was terminated" warnings).
- v1.1.13 (Jun 26): first crashes — 3 in one evening. This version also introduces the
  `[perf] frame-sample` instrumentation, i.e., it shipped renderer changes.
- v1.1.16 (Jul 2): burst of 9 crashes in ~15 minutes (18:47–19:02).
- v1.1.18 (Jul 14): worst day — ~15 renderer crashes plus all 3 GPU-process crashes.

So the regression window is **v1.1.4 → v1.1.13**, worsening through 1.1.18. It is not purely
"the user's machine": the same machine ran earlier versions cleanly for six weeks.

### 3. Correlated app-level canvas bugs (same feature area, likely the trigger)

Interleaved with the crashes, the renderer repeatedly throws:

```
Uncaught InvalidStateError: Failed to execute 'drawImage' on 'CanvasRenderingContext2D':
The image argument is a canvas element with a width or height of 0.
```

(9+ occurrences, v1.1.16 and v1.1.18, minified frames `Xu`/`Od` → `Va`/`Ps` in the main
bundle — a canvas-compositing helper drawing one canvas into another.)

Plus repeated Chromium warnings:

```
Canvas2D: Multiple readback operations using getImageData are faster with the
willReadFrequently attribute set to true.
```

Interpretation: some feature added around v1.1.13+ composites canvases (`drawImage`
canvas→canvas) and does repeated `getImageData` readbacks on GPU-accelerated canvases.

- The `drawImage` error means the code snapshots a canvas **before layout gives it a size**
  (hidden tab, collapsed panel, or first-frame race). It throws, but by itself only breaks
  that feature — it doesn't kill the process.
- The `getImageData` readbacks on accelerated canvases, however, hammer the
  GPU↔CPU transfer path, and the crashes cluster exactly around this activity (e.g.
  Jul 14 19:10:52 warning → 19:10:58 renderer crash; 19:05:22 warning → 19:05:44 GPU
  process crash). Heavy accelerated-canvas readback is a classic trigger for GPU-driver
  faults that take the renderer or GPU process down with an access violation.

## Verdict for the user

It's **not user error, and the app is materially involved**: v1.1.13+ introduced
canvas-heavy rendering work that is tickling a GPU-driver / Chromium-compositor fault on
their machine. Their GPU driver may well be a co-factor (worth updating), but the same
machine ran ≤v1.1.4 without a single crash, so the app should ship mitigations.

## Recommended fixes (in the Mithos app repo)

1. **Guard zero-size canvas draws.** Before any `ctx.drawImage(srcCanvas, …)`, skip (or
   defer to next frame) when `srcCanvas.width === 0 || srcCanvas.height === 0`. Fixes the
   recurring `InvalidStateError` and the broken feature behind it.
2. **Use `willReadFrequently` for readback canvases.** Create contexts that call
   `getImageData` with `canvas.getContext('2d', { willReadFrequently: true })`. This moves
   them to the CPU raster path — faster for readback and, importantly, it takes the
   GPU-transfer path implicated in the crashes out of the loop.
3. **Add a GPU-safe-mode escape hatch.** In the main process, count
   `render-process-gone`/`child-process-gone(GPU)` events; after N crashes in a session (or
   across recent sessions), relaunch with `app.disableHardwareAcceleration()` (persist a
   `gpu-safe-mode` flag) and surface a toggle in settings. This turns "unusable" into
   "degraded but stable" for affected machines.
4. **Capture native stacks.** Enable Electron's `crashReporter` (even with no upload
   server, minidumps land in `app.getPath('crashDumps')`), so the next report includes the
   actual faulting module (almost certainly a GPU driver DLL or Chromium's raster/tile code).
5. **Ask the user for two data points** to confirm: (a) GPU model + driver version /
   whether a driver update helps; (b) whether launching Mithos with `--disable-gpu`
   (Steam launch options) makes the crashes disappear. If yes, that confirms the
   accelerated-canvas path and validates fix 3.
