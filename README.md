# csTimer Pro HUD

A Chrome extension (Manifest V3) that adds a speedsolving HUD, a Spotify now-playing widget and deep visual customization to [csTimer](https://cstimer.net).

Current version: **3.5.2**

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
- **csTimer fonts:** separate settings for the timer, ao5/ao12, scramble, statistics table, and menus and windows.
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
