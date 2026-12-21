# Phase 8 — Code Review Disposition

Findings are in `08-REVIEW.md`. Fixes landed in `08245d4`.

| Finding | Disposition | Note |
| --- | --- | --- |
| WR-01 | fixed | `updatePilotOut` stops the brief; Say Again then has no tasking to replay |
| WR-02 | fixed | A click picks the nearest point within 8 screen pixels, tasking points included |
| WR-03 | fixed | Tests drive `startInternal`, `finishMission`, `dispose`, `updatePilotOut` and the flight panel clicks. The one call to `showTasking` in `render()` and `HUD.drawSteerpoint` still have no unit test |
| IN-01 | fixed | Counts are said digit by digit, minus is spoken, unspeakable values throw |
| IN-02 | fixed | A sortie the pilot can continue keeps its tasking |
| IN-03 | fixed | The briefing text no longer names keys |
| IN-04 | fixed | Clip load and decode failures are logged |
| IN-05 | fixed | A closed debugger connection fails the pending calls |
