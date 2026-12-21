# Reader accuracy checks

These scripts measure the image-processing half of sheet reading against tunes
whose notes are known. They render generated tunes in the app's own notation,
screenshot them, run the app's measurement on the screenshot and compare.

They need Playwright with Chromium, and the built app being served:

```bash
npm run build --workspace @jcp/web
npx vite preview --port 4184 &        # from apps/web

# end to end: measurement + pairing, with the model's pitch guesses knocked off by up to N steps
node scripts/reader-e2e.cjs 4184 393 3 40 2     # port, viewport width, device scale, tunes, N

# how well accidental signs in front of notes are spotted
node scripts/reader-accidentals.cjs 4184 393 3 20
```

`393 3` is an iPhone-sized screenshot (staff lines about 15 px apart); `393 2`
is a lower-resolution one (about 10 px), where accuracy drops.

What these do not cover is the model's own reading of rhythms, chords and
accidentals; for that see the fixtures in `packages/core/test/fixtures`, which
are real replies for a handwritten sheet.
