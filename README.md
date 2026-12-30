# csTimer Pro HUD

A Chrome extension (Manifest V3) that adds a speedsolving HUD, a Spotify now-playing widget and deep visual customization to [csTimer](https://cstimer.net).

Current version: **3.5.2.1** ([what changed](#changelog))

## Features

### Cross solver
- Optimal cross solutions (half-turn metric) for the **white** and **yellow** cross of the current 3x3 scramble.
- Shows the move count and which way to hold the cube.
- Each solution can be hidden or shown.

### Session pace
- Solve counts for **today**, **this week** (from Monday) and **this month**.
- Optional daily and weekly targets with progress bars.
- Counts are calculated from your csTimer history, so they survive closing the app.
- Reset from the extension popup.

### Monthly heatmap
- Calendar view of solves per day, opened with the flame button, with month navigation.
- Levels: 0, 1-19, 20-49, 50-99, 100+.

### Performance chart
- Graph of **single**, **ao5** and **ao12**.
- Click a legend item to show or hide its line.

### Spotify widget
- Track title and artist below the scramble, centered on the timer and kept clear of the right-side panels.
- Previous, play/pause and next buttons (with the bridge).
- Rhythm bars that follow the **actual audio of the Spotify desktop app only**, so calls and other sounds don't move them.
- Frosted-glass style that follows the HUD theme.

### Design panel
- **9 presets:** Mono, Snow, Stealth, Ocean, Sakura, Matrix, Sunset, Grape, Ice.
- **Colors and shape:** text, accent, background, border, opacity, blur, corner radius.
- **Timer stroke:** width and color.
- **Video background:** import an MP4 or WebM (up to 300 MB), looping and muted, with adjustable opacity.
- **HUD font:** 12 built-in options or your own file.
- **csTimer fonts:** separate settings for the timer, ao5/ao12, scramble, statistics table (auto-fitted so wide fonts don't stretch it), and menus and windows.
- **Custom timer:** size (30-250%), horizontal and vertical position, digit spacing, and whether ao5/ao12 move with it.

Font files can be `.ttf`, `.otf`, `.woff` or `.woff2`, up to 20 MB.

### Window and popup
- Drag the HUD by its header and resize it from the corner.
- Popup controls: show/hide the HUD, toggle the timer stroke, reset pace, and widget settings (rhythm bars, opacity, position, bridge port).

Buttons and sliders give focus back to the page, so **Space** still starts the timer.

## Installation

### Extension
1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. Open or reload csTimer.

To update, replace the files, click **Reload** on the extension, then reload csTimer.

### Music bridge (Windows, optional)
The bridge is a small local Python script that reads Spotify's audio and track info and sends them to the extension over `ws://127.0.0.1:8765`.

Requirements: Windows 10 (version 2004 or later) or Windows 11, Python 3.9+, and the Spotify desktop app.

| File | What it does |
|---|---|
| `start_bridge.bat` | Sets up the environment on first run (needs internet) and starts the bridge in a window |
| `chay_ngam.bat` | Runs the bridge hidden and starts it with Windows (run `start_bridge.bat` once first) |
| `tat_chay_ngam.bat` | Stops the hidden bridge and removes it from startup |

Don't copy the `.venv` folder between computers; delete it and run `start_bridge.bat` again.

### Spotify Web API (optional)
Only needed to show what is playing on another device. Create an app at [developer.spotify.com](https://developer.spotify.com/dashboard), add the Redirect URI shown in the popup, paste the Client ID and click connect. Spotify requires a Premium account for this. Rhythm bars and playback buttons need the bridge.

## Privacy
Your solve data, settings, videos and fonts stay in your browser. The bridge only listens on your own computer. The extension contacts Spotify only if you set up the Web API.

## Notes
- Parts of the interface are in Vietnamese.
- Some demo ("personal use") fonts replace digits with an advertisement and can't be used for the timer.
- This is an unofficial project, not affiliated with csTimer or Spotify.

## Changelog

<details open>
<summary><b>3.5.2.1</b></summary>

#### Fixed
- A wide custom font on the **statistics table** stretched the panel. The table font is now scaled down automatically to match the width of the original font.

</details>

<details>
<summary><b>3.5.2</b></summary>

#### Added
- **Custom timer** section in Design (switch it on to use it):
  - Size from 30% to 250%.
  - Move left, right, up or down.
  - Spacing between digits.
  - Choose whether the ao5/ao12 lines move with the timer.
  - Reset button. Switching the section off restores the original csTimer layout.

</details>

<details>
<summary><b>3.5</b></summary>

#### Added
- **csTimer fonts** section, with a separate font for each part:
  - Timer
  - Ao5 / Ao12
  - Scramble
  - Statistics table
  - Menus and windows (logo and icons stay unchanged)
- Each part can use a built-in font, an uploaded file or the original csTimer font.

</details>

<details>
<summary><b>3.4</b></summary>

#### Added
- Upload your own font for the HUD and music widget (`.ttf`, `.otf`, `.woff`, `.woff2`, up to 20 MB), with a Remove button.

</details>

<details>
<summary><b>3.3</b></summary>

#### Added
- 12 built-in fonts for the HUD and music widget: Default, Bahnschrift, Verdana, Trebuchet, Candara, Arial, Georgia, Cambria, Consolas, Courier, Comic and handwriting (Segoe Print).

</details>

<details>
<summary><b>3.2</b></summary>

#### Added
- **Video background:** import an MP4 or WebM (up to 300 MB). It loops, is muted, stays saved after closing csTimer, and has adjustable opacity.

</details>

<details>
<summary><b>3.1</b></summary>

#### Added
- **This Month** solve count, without making the panel taller.
- **Previous, play/pause and next** buttons on the Spotify widget (needs the updated bridge).
- 6 new presets: Ocean, Sakura, Matrix, Sunset, Grape and Ice (9 in total).
- New design controls: text color, accent color, blur and corner radius.

#### Fixed
- **This Week** was lost after closing csTimer. Today, week and month are now counted from your solve history.
- HUD buttons kept keyboard focus, so pressing Space could click them instead of starting the timer.

</details>

<details>
<summary><b>3.0</b></summary>

#### Changed
Three separate extensions were merged into one, **csTimer Pro HUD**:

| Merged extension | What it brought |
|---|---|
| **csTimer Pro HUD & Stroke 2.0.0** | The first HUD: timer text stroke, cross solver, session pace with targets, performance chart, 3 design presets |
| **csTimer Pro HUD & Stroke 2.2.0** | The newer HUD: exact (optimal) cross solver, chart of the last 100 solves, monthly heatmap, frosted-glass panel |
| **csTimer Now Playing 1.1.0** | Spotify widget: track title, artist and rhythm bars driven by Spotify's audio through the Windows bridge |

The two HUD extensions were versions of the same tool, so the newer features were kept.

- One popup now controls both the HUD and the music widget.
- The Spotify widget got the same frosted-glass style as the HUD.

</details>

<details>
<summary><b>Bridge updates (Windows script)</b></summary>

- Accepts previous, play/pause and next commands from the widget (needed for 3.1).
- Can run hidden in the background and start with Windows (`chay_ngam.bat`, `tat_chay_ngam.bat`).
- Uses fewer resources when idle or paused, writes `bridge.log` when hidden, and installs libraries only when they are missing.

</details>
