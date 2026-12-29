# Prism

Interactive Linux desktop widgets for **GNOME Shell 48 on Wayland**. Prism draws directly above the wallpaper and below application windows. A native GTK4 and Libadwaita gallery manages the layout, themes and integrations.

[Install Prism](#install-for-your-account) · [Customize colours](#colours-and-opacity) · [Music and Spotify](#music) · [Match Score](#match-score) · [Clipboard](#clipboard)

**New on the main branch** — Pick widget colours from native GTK swatches, resume Spotify in the background and watch monochrome bars move with playback. These changes are available when you build from this checkout.

![Prism on a native GNOME test stage with eight widgets](docs/prism-preview.png)

*Native St and Clutter render with sample tasks, notes, media and coding sessions. Reproduce it with* `./scripts/test-native.sh --capture --fixtures` *after building.*

| Widget | What you can do |
| --- | --- |
| Reminders | Add tasks in place, organize lists, set recurrence and review due items |
| Match Score | Pick a live cricket or football match and follow scores, players and key events |
| Clock | Switch between analog and digital time, show the local date and compare UTC |
| [Music](#music) | Resume Spotify in the background, control MPRIS players and adjust system audio |
| Calendar | Browse dates and view local events alongside the GNOME calendar cache |
| Clipboard | Reuse the last ten distinct copies, preserve code formatting and mask confidential entries |
| Sticky note | Write and autosave a multiline note locally, clear it or undo a clear |
| Quotes | Shuffle offline quotes or add your own |
| Coding agents | Follow local session updates from seven opt-in agent integrations |
| Infrastructure | Check local resources and configured SSH, Docker, HTTP, WireGuard and AWS targets |

Prism starts with Music, Calendar and Quotes. Add the others from **Gallery**. A running gallery is optional. Widgets suspend their visual work when hidden, and providers use local signals or bounded refresh intervals. See [performance measurements and limitations](docs/performance.md).

## Requirements

The tested target is Debian 13 Trixie on x86-64 with GNOME Shell 48, Wayland, GJS, GTK4, Libadwaita, GLib schema tools, Python 3 and `flock`. The build uses `zip` and `unzip`. `dpkg-deb` and Python Pillow are optional for Debian packaging and artwork thumbnails, respectively. The installer checks the desktop version and dependencies. Integrations are [configured separately](docs/integrations.md).

## Install for your account
Run these commands from the checkout.

```sh
./scripts/build.sh
./scripts/install.sh
```

Press **Super**, search for **Prism** and open the gallery immediately after installation. You can add widgets and save your layout in the current session. If Prism is missing from **Extensions**, save your work and sign out and back in when convenient. GNOME discovers locally installed extensions at session startup. Open **Prism → Enable Prism** to show your widgets, or use the terminal after GNOME lists the extension.

```sh
gnome-extensions enable prism@local.widgetkit
```

The Applications launcher and the preferences button in Extensions open the same gallery and settings. Closing the gallery leaves enabled desktop widgets available.

The user installer (including `--dev`) and the Debian package register the Applications entry and icon. Installing the extension ZIP alone installs files into Shell's extension directory. Use Prism's preferences button in GNOME Extensions to reach the same gallery with that installation method.

The installer checks GNOME compatibility, saves the previous installation and exports existing dconf settings under the XDG state directory. For a checkout-linked installation use `./scripts/install.sh --dev`. The extension loader caches ES modules during a login. Apply code updates at a convenient normal logout and login. The build produces an extension ZIP and, with dpkg-deb available, a Debian package in `dist/`. The scripts keep installation user-local. Run `./scripts/uninstall.sh` to remove it and retain settings. Choose a single installation method.

## Quick controls

All ten desktop widgets fit their contents without scrollbars. Resize a card from the header in **Edit layout**, or right-click and choose **Change size**. Small cards use shorter headings and tighter spacing. Use the header arrows to move through long lists and text. Expand for additional controls. Resizing leaves the underlying entries intact.

### Music

Start playback in Spotify or another player that supports MPRIS. Use the widget to pause, resume or skip tracks. Expand it to seek, shuffle or repeat where supported. Open **⋯** to switch players, adjust player volume, view the queue or lyrics, or forget the last song.

![Music widgets with ivory and charcoal bars on Vibrant, Light and OLED backgrounds](docs/music-preview.png)

#### Background playback for Spotify

**Open player** resumes Spotify in the background by default. If Spotify is closed, click **Play** on the last song and confirm **Open player**. Prism asks GNOME to minimize the new window and waits up to 15 seconds for playback. Spotify chooses which track resumes. If playback stalls, check that you’re signed in and have a track in the queue.

To bring the window forward instead, go to **Desktop → Music → Playback** and turn off **Play Spotify in the background**. Each Music widget has its own setting. Other players keep their usual window behaviour.

#### Music visualizer

Turn on **Settings → Appearance and power → Music visualizer**. In Performance mode, cards with enough space show ivory bars on dark backgrounds and charcoal bars on light ones. The pattern varies by track and follows playback speed and seeks when the player reports its position. It uses no microphone or speaker capture.

Pausing or enabling reduced motion keeps the bars still. If the bars are missing, enlarge the widget and check the [active power profile](#automatic-power-switching).

#### Sound and artwork

Click the **speaker** above the record for system volume and mute. **Restart audio services** requires confirmation and interrupts calls, recording and playback. Use the back arrow to return to Music. To load remote album covers, enable **Settings → Integrations → Download HTTPS album artwork**.

### Match Score

Choose **Gallery → Add Match Score**, then select **Cricket** or **Football** on the desktop to allow scores and team logos. Live games appear first. Use the header arrows for more fixtures. Select a match to remember it. Use the list icon to switch, or **Duplicate** to follow a second game independently.

![Native Match Score cards showing example cricket and football games in compact and expanded views](docs/scores-preview.png)

*The preview uses fictional teams and original example logos.*

Prism loads logos only for the selected match and caches small copies locally. Team names and scores stay visible if the provider has no logo or the optional `python3-pil` package is missing. Logo downloads use public image servers without your API key or extra score requests.

- **Cricket** shows runs, wickets, overs, the current innings, the striker marked with an asterisk, the second batter and bowler figures. Recent balls highlight boundaries and wickets. Expand for rates and innings totals.
- **Football** shows the reported match clock and latest player event. Expand for comparative stats, the event timeline and lineups with substitutions. Availability depends on the competition.

Scores refresh every **10 minutes** by default while visible. Existing custom intervals stay in effect. Change the interval under **Desktop → Match Score → Live scores**.

- **Pause** at bottom left stops automatic requests for just that card. The choice survives restarts. **Play** resumes the schedule.
- **Refresh** at bottom right checks once, even while paused. Opening the match list or choosing another match can also fetch data. Manual checks count against applicable API quotas.
- **Updated 3 min ago** measures time since the last successful check. A failed check keeps the previous score and time. Provider data may lag.

Revoke access for all cards under **Settings → Integrations**. See [score sources and privacy](docs/integrations.md#match-score).

**Optional API keys** are under **Settings → Integrations → Match Score sources**. Enter a [CricketData](https://cricketdata.org/signup.aspx) key or a direct [API-Football](https://www.api-football.com/pricing) key and click **Save**. Prism stores keys in the desktop keyring. With **Allow Match Score downloads** enabled, click **Test** to check the saved key using one request.

Each sport starts with its public source. Saving a key enables automatic fallback. Choose the API first or API only to use it immediately. The default cap of 100 API calls per sport per UTC day slows refreshes on keyed feeds. Expand a card to see the current provider and available quota. See [provider details](docs/integrations.md#match-score) for timing and coverage.

### Clipboard

Choose **Gallery → Add Clipboard → Enable history**. Use the rightmost Copy button to reuse an item without moving it. Expand for up to ten rows at once. Click a text entry to read its full contents with the original indentation. The last ten distinct copies stay in memory until displaced, history is turned off, the last card is removed or Prism exits.

![Compact and expanded Clipboard widgets with sample code and a masked entry](docs/clipboard-preview.png)

Use the padlock to mark an entry confidential or choose **Mask all** before copying secrets. Automatic masking can miss passwords. Masking protects the Prism view only. Other apps can still paste the active system clipboard.

Confidential items stay locked until you install the optional root authentication policy from the trusted checkout with `sudo ./scripts/clipboard-auth.sh install`. See [Clipboard setup and privacy](docs/clipboard.md) for supported formats, authentication requirements and removal.

### Reminders

Type a task and press **Enter** or click **+**. The field stays ready for another task. Tap the calendar next to the field to make just the next task due today. Check a task to complete it and use the undo arrow to bring it back.

- Click a title to edit the task. Choose **Today**, **Tomorrow**, **No date** or enter a date as `YYYY-MM-DD`. Set category, priority and repetition together, then click **Save changes**.
- Expand the card to search **Open**, **Due** or **Done**. Due includes overdue tasks. Drag a handle in the unfiltered Open view to reorder items on the page. Use the folder button to switch lists or create one.
- Each instance holds 256 tasks including completed items. When full, delete an old completed item before adding a task or completing a recurring one. Undoing a recurring completion removes its unedited next occurrence.

### Clock

Choose **Gallery → Add Clock**. Use the face button to switch between digital and analog. Expand for UTC and a choice of system, 12-hour or 24-hour formatting. The clock reads local system time, updates at minute boundaries and stops its timer while suspended.

### Colours and opacity

Right-click a widget and choose **Customize → Surface and typography**. You can also open the editor from **Desktop** by selecting the widget.

1. Click the swatch for the surface, gradient end, text, accent, border or shadow.
2. Pick a colour and confirm to update the preview and widget. Cancel to keep the previous colour.
3. To restore a single default, click the reset arrow beside that swatch. Other custom colours stay in place.

Existing layouts and saved appearances keep their colours. Changing the theme updates the swatches that still use defaults.

Right-click a widget and choose **Widget opacity** for a preset. For exact values open **Desktop → select a widget → Appearance**. Widget opacity (10–100%) fades the whole card. Background opacity (0–100%) lets the wallpaper show through while text and controls stay legible. Both settings are per instance.

## Automatic power switching

**Settings → Running mode** enables automatic switching by default. Prism listens to UPower and leaves the system power profile unchanged.

| Power source | Prism profile |
|---|---|
| Plugged in at any charge, or battery at least 50% | Performance |
| Battery from 30% to below 50% | Balanced |
| Battery from 10% to below 30% | Eco |
| Battery below 10% | Eco with a one-minute warning, then suspended |

Plugging in or reaching 10% cancels the countdown or resumes the desktop. Suspension stops widgets, audio visualization and even essential monitoring. The extension stays loaded to detect recovery. The gallery remains available. Turn off automatic switching to restore your manual choice. If battery data is unavailable, Prism uses the manual profile and honors GNOME power saver. Performance can animate decorative music bars if enabled.

## Use the desktop
- Click a card header to expand or collapse it. Set the duration in **Desktop → select a widget → Interaction duration**. The default is 320 ms. Eco and reduced motion turn transitions off. Drag the header or an empty surface to move the card. The preview turns red over occupied space. Release to place it or press Escape to cancel. Right-click and select **Edit layout** to show resize handles.
- Use the expand control or click the background of a card. Escape, the collapse control or an outside click restores the compact position. Controls inside cards handle their own input.
- In **Gallery**, **Add** checks the whole saved layout and shows “Music widget already exists” (or the corresponding widget name) if that type is present. To create another instance deliberately, use **Duplicate** in the **Desktop** tab or the widget’s right-click menu. This also lets you monitor several infrastructure targets. The layout supports up to 64 instances.
- During a three-finger workspace swipe, widgets move with each desktop. Keep **Workspace** at **−1** to show a widget on every workspace. A specific workspace number keeps it on that desktop, including during the animation.
- **Desktop** provides size, position, monitor, workspace and appearance editors. Entries with an apply button commit when applied. The desktop and appearance preview update after each change.
- Use **Desktop → Portable configuration** to export or restore local content, appearances and geometry together. The separate layout export contains only widget placement and style.
- **Sticky note** lets you type directly on the desktop. Enter starts a new line. Scroll over the card to read a long note, or click inside and press **PgUp** or **PgDn**. Scrolling leaves the insertion point in place. Typing brings it back into view. The note saves locally after a short pause and when leaving the editor. Click **Clear** in the header to empty just that note and save immediately. The button switches to **Undo** until you type again or the widget is hidden. Each note holds up to 4,096 characters. Duplicate a note to make an independent copy. Portable configuration includes the note text.
- **Calendar** shows a Monday-first month grid. Select a day for the weekly agenda. Choose **Add event** to create local events, including recurring and all-day events. Open a local event in the system calendar importer to add it to an account. Existing GNOME events come from the date menu's current EDS cache.
- **Quotes** shuffles the bundled starter collection offline. You can add personal quotes or use a local collection. Click **Pause** to hold a quote, **Play** to resume, or either arrow to browse the shuffled order. The star saves a favourite. Each round visits every entry once. The timer stops when the widget is suspended.
- Click the **1 min** button to cycle through 5, 15 or 30 seconds, 1, 5 or 15 minutes and 1 hour. Existing custom intervals are preserved. Right-click **Quotes → Customize** to set any interval from 5 seconds to 24 hours. Choose **Browse offline quotes** to search by author or text. Selecting a result shows that quote and pauses playback.
- Expand **Quotes** and click **Collection** to cycle through Famous, All, the three original categories, Personal and Favourites. Existing category selections are preserved. The editor also supports personal imports, fade and typewriter transitions.
- **Coding agents** counts recent working and waiting sessions and filters out Codex memory jobs. Expand for recent history and event times. Quiet sessions move to history after 15 minutes. Enable **Settings → Integrations → Read local agent hook activity**. After a user install, run `./scripts/connect-agents.py antigravity cursor opencode copilot` for the desired tools, then restart those tools. For Codex, Claude Code and Gemini CLI or to disconnect, see [agent setup](docs/integrations.md#coding-agents). **Infrastructure** starts with local measurements. Select a provider and apply its target in the instance editor. Setting up or changing the target resets management permission.

## Development and verification

The extension is in [extension/](extension/). The GTK gallery shares layout and appearance models with the desktop. The full test suite needs Node.js for syntax checks and the GNOME 48 Mutter libraries. The gallery test exercises the native colour chooser on a private Xvfb display with D-Bus and AT-SPI. The GNOME session test uses a silent test player to check minimized startup and playback controls. Live Spotify sign-in and queue restoration still need a desktop check.

```sh
./scripts/build.sh
./scripts/test.sh
./scripts/test-native.sh --capture
./scripts/test-gallery.sh
./scripts/test-session.sh
./scripts/benchmark.sh baseline --seconds 120
```

[Publishing to GitHub](docs/publishing.md) · [Project status](PROJECT_STATUS.md) · [Architecture](docs/architecture.md) · [Widget API](docs/widget-api.md) · [Integrations and permissions](docs/integrations.md) · [Performance](docs/performance.md) · [Troubleshooting and live checks](docs/troubleshooting.md)

Prism code is licensed under [GPL-3.0-or-later](LICENSE). See the [quote source notes](extension/assets/quotes-source.txt) for collection attribution. A GNOME Extensions listing is pending maintainer review.
