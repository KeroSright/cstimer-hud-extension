# Changelog

## 3.5.2.1
### Fixed
- A wide custom font on the **statistics table** stretched the panel. The table font is now scaled down automatically to match the width of the original font.

## 3.5.2
### Added
- **Custom timer** section in Design (switch it on to use it):
  - Size from 30% to 250%.
  - Move left, right, up or down.
  - Spacing between digits.
  - Choose whether the ao5/ao12 lines move with the timer.
  - Reset button. Switching the section off restores the original csTimer layout.

## 3.5
### Added
- **csTimer fonts** section, with a separate font for each part:
  - Timer
  - Ao5 / Ao12
  - Scramble
  - Statistics table
  - Menus and windows (logo and icons stay unchanged)
- Each part can use a built-in font, an uploaded file or the original csTimer font.

## 3.4
### Added
- Upload your own font for the HUD and music widget (`.ttf`, `.otf`, `.woff`, `.woff2`, up to 20 MB), with a Remove button.

## 3.3
### Added
- 12 built-in fonts for the HUD and music widget: Default, Bahnschrift, Verdana, Trebuchet, Candara, Arial, Georgia, Cambria, Consolas, Courier, Comic and handwriting (Segoe Print).

## 3.2
### Added
- **Video background:** import an MP4 or WebM (up to 300 MB). It loops, is muted, stays saved after closing csTimer, and has adjustable opacity.

## 3.1
### Added
- **This Month** solve count, without making the panel taller.
- **Previous, play/pause and next** buttons on the Spotify widget (needs the updated bridge).
- 6 new presets: Ocean, Sakura, Matrix, Sunset, Grape and Ice (9 in total).
- New design controls: text color, accent color, blur and corner radius.

### Fixed
- **This Week** was lost after closing csTimer. Today, week and month are now counted from your solve history.
- HUD buttons kept keyboard focus, so pressing Space could click them instead of starting the timer.

## 3.0
### Changed
Three separate extensions were merged into one, **csTimer Pro HUD**:

| Merged extension | What it brought |
|---|---|
| **csTimer Pro HUD & Stroke 2.0.0** | The first HUD: timer text stroke, cross solver, session pace with targets, performance chart, 3 design presets |
| **csTimer Pro HUD & Stroke 2.2.0** | The newer HUD: exact (optimal) cross solver, chart of the last 100 solves, monthly heatmap, frosted-glass panel |
| **csTimer Now Playing 1.1.0** | Spotify widget: track title, artist and rhythm bars driven by Spotify's audio through the Windows bridge |

The two HUD extensions were versions of the same tool, so the newer features were kept.

- One popup now controls both the HUD and the music widget.
- The Spotify widget got the same frosted-glass style as the HUD.

## Bridge updates (Windows script)
- Accepts previous, play/pause and next commands from the widget (needed for 3.1).
- Can run hidden in the background and start with Windows (`chay_ngam.bat`, `tat_chay_ngam.bat`).
- Uses fewer resources when idle or paused, writes `bridge.log` when hidden, and installs libraries only when they are missing.
