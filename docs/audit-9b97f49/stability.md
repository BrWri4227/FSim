# Thirty-minute stability check

[Audit](README.md) · [Sample data](stability.csv)

**Both automated runs completed 1,821 seconds without an observed crash, freeze or renderer exit.** The active renderer returned to debrief 39 times and launched 40 sorties. Frame pacing remained consistent in the typical sample. Renderer memory continued rising through the final interval. A second, hidden window advanced much more slowly and reached only four debriefs in five launches.

## Method

Two separate temporary Electron profiles used the built main process on Windows, a 1280×800 window, muted audio and the default Head-On BVR mission. Each harness polled for debrief every two seconds, returned to loadout and relaunched. Neither manually piloted the aircraft. Both exited during the final flight. Runs overlapped, and a separate short profile overlapped startup. Treat this as a repeated creation and teardown test on one machine.

The active window was transparent and ignored mouse events, with renderer background throttling disabled and occlusion throttling suppressed. The comparison window was explicitly hidden. Even with an attempted throttling override, its callbacks settled near one per second. This comparison cannot isolate the effect of any single browser switch. It demonstrates sensitivity to actual callback cadence.

## Measurements

Each row summarizes about five minutes of samples. The two cadence columns are medians of per-window statistics for the active run. They include menus and loading. Memory is renderer process working set from Electron app metrics, converted from KiB to MiB. The initial single-callback sample is omitted from summaries.

| Elapsed minutes | Active median ms | Active p95 ms | Active median MiB | Active peak sampled MiB | Hidden median MiB |
|---|---:|---:|---:|---:|---:|
| 0–5 | 4.2 | 4.3 | 412 | 447 | 232 |
| 5–10 | 4.2 | 4.3 | 459 | 500 | 304 |
| 10–15 | 4.2 | 4.3 | 484 | 514 | 271 |
| 15–20 | 4.2 | 4.3 | 501 | 539 | 319 |
| 20–25 | 4.2 | 4.3 | 513 | 559 | 280 |
| 25–30.35 | 4.2 | 4.3 | 547 | 620 | 279 |

The active process gained about **135 MiB (33%)** between first and last interval medians. The reported JavaScript heap rose from 103 to 123 decimal MB. This browser metric is coarse. Working set includes more than live JavaScript objects. There were no forced collections, retained-object snapshots or GPU memory counters. The hidden run completed far fewer cycles and is unsuitable as a per-sortie memory baseline.

Maximum callback intervals reached 3,453 ms near initial launch and roughly 1.7–2.0 seconds in many later windows containing reloads. Those intervals include mission construction and screen switches. They do not establish equivalent stalls during active flying. Median and p95 results can hide these infrequent delays.

**Follow-up.** Repeat with identical foreground settings for a single uninterrupted mission and for a fixed number of retries. Capture the same loadout screen after each five sorties, compare post-collection retained objects, listeners, audio contexts, WebGL targets and renderer process memory. Verify pass disposal independently. Check whether memory reaches a stable range and measure time from launch click to first painted frame.

## CSV fields

- condition distinguishes active and hidden runs. seconds is elapsed wall time from each harness start. sortie is the number launched at sampling time.
- callbacks counts requestAnimationFrame observations since the last sample. median_ms, p95_ms and max_ms describe callback intervals in that window, including transitions.
- reported_heap_MB is performance.memory.usedJSHeapSize rounded to decimal megabytes. renderer_working_set_KiB is the renderer process metric. Neither includes a separate measurement of GPU residency.

