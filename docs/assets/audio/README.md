# Audio setup for The Physician’s Trail

The practice game enables music, lab results and XP sounds. The island map and encounters share one track so moving between them keeps the playback position. The **Audio** button in the navigation bar enables or mutes playback. **Settings → Audio** contains independent music and sound effects volume sliders. Preferences are saved in this browser separately from trail progress. On a return visit, the browser may require a click or a keyboard action before playing audio.

## Add audio through GitHub

1. Open the repository branch that publishes GitHub Pages. Upload music to `docs/assets/audio/music/` and sound effects to `docs/assets/audio/sfx/`.
2. Edit `docs/assets/audio/manifest.json` in GitHub. Set the slot’s `file` to the exact uploaded filename and `enabled` to `true`.
3. Commit the edits and wait for GitHub Pages to finish deploying. Reload the game and turn **Audio** on to listen.

Use a filename such as `island-map.mp3`. The manifest expects a filename with an extension, without a folder, URL, or query string. Filenames can contain letters, numbers, periods, underscores, and hyphens and must begin with a letter or number. Match capitalization exactly. An absent slot or a slot with `"enabled": false` stays silent.

To give the map its own music, upload a separate track and change its slot as shown below. Leave the other entries in the manifest as they are.

```json
"island-map": {
  "enabled": true,
  "file": "island-map.mp3"
}
```

| Manifest group | Slot | Suggested file | When it plays |
| --- | --- | --- | --- |
| `music` | `main-menu` | `main-menu.mp3` | Main menu |
| `music` | `island-map` | `clinical-encounter.mp3` | Island map and waypoint exploration |
| `music` | `clinical-encounter` | `clinical-encounter.mp3` | Episode introductions, encounters, feedback, and patient transitions |
| `music` | `chapter-complete` | `chapter-complete.mp3` | Episode debrief and completion screen |
| `effects` | `ui-click` | `ui-click.mp3` | Standard button or disclosure interactions |
| `effects` | `dialogue` | `dialogue.mp3` | Dialogue progression and episode or patient introductions |
| `effects` | `lab-results` | `lab-results.mp3` | Newly available lab results |
| `effects` | `correct-answer` | `correct-answer.mp3` | Correct submission |
| `effects` | `incorrect-answer` | `incorrect-answer.mp3` | Incorrect submission |
| `effects` | `xp-earned` | `xp-earned.mp3` | Newly earned XP |
| `effects` | `codex-unlock` | `codex-unlock.mp3` | First unlock of a Medical Codex entry |
| `effects` | `chapter-complete` | `chapter-complete.mp3` | Completion of the chapter’s final encounter |

## Formats and encoding

MP3 is the recommended format for broad browser support. The manifest also accepts Ogg Vorbis (`.ogg`), Ogg Opus (`.opus`), AAC in MP4 (`.m4a`), PCM WAV (`.wav`), and audio-only WebM (`.webm`) where the browser supports the codec.

- **Music** works well at 30–120 seconds, about 0.5–2 MB per track. For MP3, use stereo at 44.1 or 48 kHz and 96–128 kbps. Trim silence at loop boundaries and test the exported loop in a browser. WAV and some compressed formats can offer cleaner loop boundaries, depending on the encoder and browser.
- **Sound effects** work well at 0.1–1.5 seconds and under 80 KB each. Use mono at 44.1 or 48 kHz and 64–96 kbps for MP3. Keep the cue levels consistent so an effect stays comfortable over music.

## Defaults and replacements

In the manifest’s `defaults` object, set `musicVolume` and `effectsVolume` to numbers from `0` (silent) to `1` (full). The initial defaults are `0.4` and `0.65`. New players start with audio on. The player’s saved mute setting and slider values take precedence on return visits.

To replace a track, upload a new file, update the slot’s `file`, and commit. A new filename such as `island-map-v2.mp3` avoids a browser or CDN serving an older copy. You can also set `enabled` to `false` without deleting the file. These edits take effect on the next page load after Pages deploys them and require no application rebuild. Missing or unsupported files stay silent for that page load. Reload after correcting a filename or upload.

The public practice build checks the manifest and requires every enabled file. Remove unused tracks when replacing them or keep them assigned to a disabled slot. The separate authoring build retains uploaded audio files in the two audio folders. If you upload the entire `docs/` folder from a separate local copy, keep the GitHub copies of the manifest and audio files or sync them into that workspace first.
