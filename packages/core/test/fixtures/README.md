# Reader fixtures

Everything here comes from one tune, written for these tests (it is not an existing song):

- `testTune.ts`: the tune, in the app's chart format. This is the answer the reader should arrive at.
- `test-tune-page.png`: that tune engraved by the app's own sheet view and turned 0.4°, as a scanned page usually is.
- `measured-7-lines.json`: what the app's image processing measured on that page (`prepareImage` in `apps/web/src/lib/image.ts`): for each of the 7 lines, the bar lines and every notehead with its height on the staff. It includes a few stray detections (a sharp sign, a beam, marks beside the clef), as real measurements do.
- `lines-1-4.json`, `lines-5-7.json`: what Claude replied when given the app's close-ups of those lines with the app's prompt (`systemReadPrompt`), in the two requests the app makes. They are kept exactly as returned, mistakes included: both notes hanging under the first ledger line were read one step too high.

To regenerate after changing the prompt or the measuring code, load the tune in the app, screenshot the full-page sheet, and run the reader on it (`apps/web/scripts/README.md` describes the tooling).
