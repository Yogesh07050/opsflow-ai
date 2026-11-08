# OpsFlow AI — client showcase film

A 2½-minute product film in the style of the Groundline demo: dark glowing backdrop, numbered chapters
that pan and zoom over **real application screens**, a pipeline diagram, device mockups, an industries
scene and a services/CTA close, with neural voice-over and an ambient music bed.

Built with [Remotion](https://www.remotion.dev) (React → video), so every scene is code and the whole
film re-renders in minutes whenever the product changes.

> **What the film shows.** Fourteen chapters in 2:28. Every application screen is captured from the
> running build with the seeded demo history: the request form with an uploaded quotation, the request detail with AI
> insights and policy validation, a request sent back for information, the approval inbox and a
> decision, a workflow execution and the purchase register, analytics, policies, notifications and
> integrations, plus mobile views. Nothing is mocked; re-run the capture after `make seed`.

## Output

- `out/opsflow-showcase.mp4` — raw render (H.264, 1920×1080, 30 fps, AAC)
- `out/opsflow-showcase-final.mp4` — loudness-normalised master (`scripts/master.sh`)

## Regenerate everything

```bash
# 0. The app must be running with demo data (from the repository root):
docker compose up -d && make seed

cd video
npm install

# 1. Real screenshots → public/screens/*.png   (Playwright, 2× DPR)
npm run capture

# 2. Voice-over → public/audio/narration/*.mp3 + src/timeline.json (scene lengths follow the speech)
uv run --with edge-tts python scripts/generate-narration.py

# 3. Music bed → public/audio/music.wav (procedural, royalty-free by construction)
uv run --with numpy python scripts/generate-music.py

# 4. Preview in the browser, or render
npm run studio
npm run qa          # one still per scene → out/qa (fast visual check)
npm run render      # out/opsflow-showcase.mp4
./scripts/master.sh # out/opsflow-showcase-final.mp4 (-16 LUFS, -1.5 dBTP)
```

## Motion toolkit

`src/components/motion.tsx` holds the reusable animation primitives: `Counter` (eased numbers),
`Typewriter`, `Spotlight` (pulsing highlight with vignette over a screenshot region, in fractions of the
frame), `Cursor` (keyframed pointer with click ripples), `FieldChips` (extracted fields with confidence
meters), `Checklist` (drawn check marks), `StepRail` (workflow nodes with a travelling spark), `Tilt`
(3D drift) and `Words` (kinetic word reveal). `src/components/ScreenScene.tsx` frames a screenshot,
cross-fades between cuts and applies overlays that follow the frame's zoom.

## Editing the film

| Want to change… | Edit |
| --- | --- |
| Words spoken / scene order / pacing | `scripts/narration.json`, then step 2 (scene durations are derived from the clips) |
| Voice | `voice` in `scripts/narration.json` (any `edge-tts --list-voices` name); for a human recording, drop MP3s with the same names into `public/audio/narration/` and re-run step 2 with the synthesis call removed |
| Music | replace `public/audio/music.wav` with a licensed track (≥ film length); levels are set in `src/Showcase.tsx` (`MUSIC_HIGH`, `MUSIC_DUCKED`) |
| Colours, fonts | `src/theme.ts` |
| A scene's layout or copy | `src/scenes/*.tsx`; shared pieces live in `src/components/` |
| Which screens are shown | `scripts/capture-screens.ts` (what to capture) and the `screen=` props in the scenes |
| Resolution / fps | `src/theme.ts` → `VIDEO` (timeline frames are computed at 30 fps) |

Scene timing inside a chapter is expressed as a fraction of the narration (`atSpeech(0.5)` = half-way
through the sentence), so re-recording the voice keeps the choreography aligned.

## Notes

- Remotion is free for individuals and companies with up to three people; larger companies need a
  company licence (see remotion.dev/license).
- The voice is a Microsoft neural voice via `edge-tts`; the music is synthesised by
  `scripts/generate-music.py`, so no third-party media licence is involved in the generated assets.
- `public/audio/narration/` and `out/` are ignored by git; `src/timeline.json` is committed so the
  composition always type-checks.
