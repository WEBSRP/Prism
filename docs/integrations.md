# Integrations and permissions

## Match Score

Adding a card makes no request. Selecting a sport grants all Match Score cards permission to fetch scores and team logos. Turn off **Allow Match Score downloads** under **Settings → Integrations** to stop them. The permission stays local. Portable configuration includes the sport, source-specific match ID, pause preference, team names and start time when available. Keys, API budgets, source preferences and network consent stay out of portable exports.

By default cricket reads the public [Cricbuzz scoreboard](https://www.cricbuzz.com/cricket-match/live-scores) and JSON embedded in match pages. Football reads [ESPN football scores](https://www.espn.com/soccer/scoreboard/) from the scoreboard and summary endpoints at `site.api.espn.com`. The hosts receive the usual connection information and requested fixture ID. No login, location, browser cookies, API keys or desktop content are sent to these two public sources. A short-lived helper uses fixed HTTPS destinations, rejects redirects and limits response size and time. Prism never runs page scripts.

Only a selected match can load team logos. The image hosts are `static.cricbuzz.com`, `a.espncdn.com`, `h.cricapi.com` and `media.api-sports.io`, according to the provider that supplied the score. Each receives the requested image path and ordinary connection information. The image helper sends no score API key, follows no redirects and accepts only matching HTTPS team image paths. It limits each download to 512 KiB and each dimension to 2,048 pixels. Optional `python3-pil` fits static images into 80 × 80 PNGs. Up to 64 thumbnails are cached under `$XDG_CACHE_HOME/prism/teams` (default `~/.cache/prism/teams`) for reuse for seven days. Team marks are supplied by the providers at runtime and are absent from distribution packages. The card falls back to text if an image is unavailable. A manual score check while paused can load missing logos.

These are unofficial, polled integrations. The services can change their formats, restrict requests or omit matches and individual fields. The clock and recent deliveries reflect the latest published snapshot. Football shows the latest attributed event, without guessing possession by an individual player. The default automatic interval is ten minutes for all profiles. Custom intervals are subject to minimums of 90 seconds for lists, two minutes for upcoming matches and stumps, and one minute in Eco. Final results stop automatic checks. Network errors mark a visible last result stale and slow retries. The footer shows the age of the last successful check, even when the score stayed the same. It updates the label locally without a network request. Offline and hidden cards stop scheduling requests. A short shared in-memory cache reuses identical results for ten seconds.

**Pause** cancels this card’s pending read and removes its automatic schedule, including reconnect retries. Other cards can continue an identical shared read. An API call already sent may still count. The current match remains in memory while the card is hidden. After a login the saved pause setting prevents any automatic request and the first manual refresh loads the score. **Refresh** bypasses completed cached results and joins a request already in progress. It leaves the pause setting unchanged. **Play** resumes from the last successful check, requesting an overdue score immediately. Explicitly opening the fixture list or selecting a new match may make a one-time request in either mode.

### Optional keyed providers

Open **Settings → Integrations → Match Score sources**. Each sport has independent public-only, public-first, API-first and API-only choices. Saving a key while in public-only mode selects public-first. Removing the key restores public-only. Saving a key leaves the separate download grant unchanged. The Test control makes one keyed request if downloads are allowed. Check the provider’s terms before distributing scores.

- [CricketData](https://cricketdata.org/pricing/) uses the first current-match page and match information at `api.cricapi.com`. Its HTTPS query includes the key as required by the service. Prism discards the echoed key. This adapter shows scores and innings. Data can lag by minutes. Use Cricbuzz for current batters, bowlers and delivery chips.
- [API-Football](https://www.api-football.com/documentation_v3) uses the fixtures endpoint at `v3.football.api-sports.io` with a direct API-Sports key in the request header. The picker lists live matches. Individual fixtures may include team statistics, events and starting lineups.

Prism uses Secret Service via Python GI and libsecret (`python3-gi` and `gir1.2-secret-1` on Debian). Only the gallery can save or remove credentials through the key management helper. The score helper reads keys without prompting to unlock. A locked or unavailable keyring prevents keyed calls. No key is passed as a command-line argument, returned to Shell, written into GSettings or logged. Desktop keyring access is governed by the system’s Secret Service implementation.

On failure Prism tries the second source if configured. Match IDs are provider-specific. Cross-provider lookup requires one unambiguous fixture with the same two normalized team names and a start within five minutes. The detail response must also match. Missing fixtures, alternate spellings and rescheduled starts can prevent switching. Use **Change match** to select directly from the desired source. Older selections acquire matching information on the next successful original-source read.

A shared counter per sport under the Prism XDG state directory reserves each attempted API call, including tests and cross-provider searches. It resets at UTC midnight. The local daily cap defaults to 100 and can be adjusted for the account. Provider limits can be lower. For custom intervals, a 100-call budget spaces keyed automatic refreshes at least 152 seconds apart for cricket or 76 seconds for football. The ten-minute default already exceeds both minimums. Multiple cards share the same daily cap. Manual refresh can spend extra calls. Prism obeys the cap, backs off on rate limits and stops retrying a rejected key until replacement or the next UTC day.

Run `./scripts/test-score-keys.sh` to exercise the gallery and Secret Service with dummy keys in a temporary home and private session. It requires Xvfb and gnome-keyring-daemon. Run `./scripts/test-native.sh --live-scores` to opt into a live check using a private test stage and temporary settings. Append `--verify-logos` to require two visible logos on the first match of each sport. That check depends on the available fixtures and requires python3-pil. Normal tests use local fixtures. Reproduce the preview with `./scripts/test-native.sh --capture --scores-preview --preview-only`.

## Media
The session bus is the discovery boundary. Prism subscribes to MPRIS owner, properties and seek signals, with an asynchronous snapshot on discovery. The expanded player uses capability properties. A provider may decline a command. Apple Music is accessible when the user's already-running browser publishes its web playback as an MPRIS media session. Apple Music account access, DRM handling and a direct Apple Music API are outside Prism. Queue and lyrics availability depend on the player. [MPRIS specification](https://www.freedesktop.org/specifications/mpris-spec/)

Local artwork uses optional python3-pil. Grant HTTPS artwork access in Settings for remote images. The worker caps input bytes, dimensions and processing time. Thumbnails live under the user cache directory.

**Settings → Appearance and power → Music visualizer** shows ivory or charcoal bars on music cards with enough space in Performance mode. The track ID, title and artist vary the pattern. Prism uses the player’s MPRIS position and rate to advance it between updates. Seeking back restores the shape at that point. For players that omit position, a local clock drives the motion during playback.

The bars are decorative. Prism never samples speaker output or the microphone. One Clutter timeline updates the bar heights while the card is visible and playing. Pausing or enabling reduced motion leaves a still pattern. Hiding the card stops the timeline.

The new `music-bars` setting defaults to off. Opening the updated gallery or loading the extension transfers a previous opt-in and resets the legacy `visualizer` setting. Changing the new switch cannot activate the old recorder in a running GNOME session. Sign out and back in to load the updated extension.

Music keeps one local song snapshot per widget in GSettings. It includes the title, artist, player name, MPRIS bus name and desktop ID. No media URLs are saved in that snapshot. Portable exports exclude it. The user installer backs up the full settings, which can include the snapshot and sticky notes. Treat these backups as private. Artwork can remain visible in the same session. A new login may initially show the generic vinyl. Prism only tracks sessions while the widget is active.

**Desktop → Music → Playback → Play Spotify in the background** defaults to on for each widget. **Open player** sends the MPRIS Play command to a running Spotify session and leaves the window alone. From a last-song card, click **Play** and confirm **Open player**. If Spotify is closed, Prism launches its installed desktop entry, asks GNOME to minimize the first matching normal window and waits up to 15 seconds for playback. The widget uses the existing MPRIS subscription. You can cancel the pending playback request. Spotify decides which song resumes and may require sign-in or a queue.

With background playback disabled, or for other players, **Open player** raises the existing window or activates the locally registered application. Without a matching application, the prompt asks you to open it manually. Relaunching a browser cannot restore a particular tab or force a specific song to resume.

The speaker panel uses GNOME Shell’s existing mixer connection to control the default output. Restart requires a separate confirmation. It invokes systemctl with a fixed argument list for the user's pipewire.service, pipewire-pulse.service and wireplumber.service. It never elevates privileges. The client times out after 15 seconds. Systemd can finish an already submitted job even after the client exits.

## Calendar
GNOME Calendar and GNOME Online Accounts own authentication, selection of remote accounts and keyring storage. Prism reads the Shell date menu's existing event source. Dates outside its loaded range can lack remote events. Local events are independent of that cache. Opening a local event in Calendar hands off a private iCalendar file and lets the calendar application handle confirmation and destination selection.

## Coding agents
The executable hook sink is installed at `~/.local/share/gnome-shell/extensions/prism@local.widgetkit/helpers/agent-event.py` for a standard user install. Adapt this path for custom XDG locations. Enable “Read local agent hook activity” in Prism and configure the desired CLI hooks yourself.

### Antigravity, Cursor, OpenCode and Copilot CLI

Run the following from the checkout after a standard user install. Include only the tools you want to connect. Review any trust prompts in the tools. Restart an already open CLI or editor to pick up new hooks.

```sh
./scripts/connect-agents.py --dry-run antigravity cursor opencode copilot
./scripts/connect-agents.py antigravity cursor opencode copilot
```

The connector merges dedicated entries into existing Antigravity and Cursor JSON and adds dedicated OpenCode and Copilot files. It backs up changed existing files in the private Prism state directory. Use `./scripts/connect-agents.py --remove antigravity cursor opencode copilot` before uninstalling. Disabling the widget only stops reading events. Remove the hooks to stop local writes.

| Tool | User configuration | Activity |
|---|---|---|
| [Antigravity](https://antigravity.google/docs/hooks/?tab=cli) | `~/.gemini/config/hooks.json` | SessionStart, PreInvocation (Thinking), PostInvocation (Working), Stop |
| Cursor | `~/.cursor/hooks.json` | sessionStart, beforeSubmitPrompt, stop, sessionEnd |
| [OpenCode](https://opencode.ai/docs/plugins/) | `~/.config/opencode/plugins/prism.js` | Local plugin for busy, reasoning, permission, question, error, idle and deletion events |
| [Copilot CLI](https://docs.github.com/en/copilot/reference/hooks-configuration) | `~/.copilot/hooks/prism.json` | sessionStart, userPromptSubmitted, agentStop, sessionEnd |

Prism groups events by provider and session ID. Two sessions in the same project remain separate. The active count includes Working, Thinking, Approval requested and Waiting for input within the last 15 minutes. A start event can appear before a prompt. A finished or interrupted turn leaves the count immediately and remains on the compact card for six seconds. Expand for recent history. A session with no new events for 15 minutes moves to Recent, even if the agent is still working silently. The next event can bring it back. Working means the CLI observed a submitted prompt or activity. Thinking reflects a model invocation or an open reasoning part. Prism never reads reasoning text from OpenCode. Explicit session-end events remove the tile. Antigravity and OpenCode use a six-second completion display after Stop or idle because a reliable terminal-close event is unavailable. Missed closes can leave a tile behind. The widget drops history after 12 hours. No continuous scanning is used.

### Codex, Claude Code and Gemini CLI

The Codex adapter skips hook events whose working directory is within the `memories` or `memories_v2` tree under `~/.codex` or the configured `CODEX_HOME`. It checks the directory before reducing it to a basename. A regular project named `memories_v2` elsewhere gets a workspace flag. Old Codex entries named `memories_v2` lack the full directory and are treated as internal until the next project event. The adapter does not read memory contents or session logs.

For Codex CLI versions with the notify setting, provide the sink's absolute path and the adapter name as the command, e.g. in config.toml:

```toml
notify = ["/absolute/path/to/agent-event.py", "codex"]
```

The adapter recognizes agent-turn-complete as a finished turn. For Codex versions supporting command hooks, SessionStart, UserPromptSubmit, PermissionRequest, Stop, Interrupt and SessionEnd are also understood from standard input.

Claude Code accepts command hooks in settings.json. A minimal example:

```json
{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"'/absolute/path/to/agent-event.py' claude"}]}]}}
```

Other supported Claude events are SessionStart, UserPromptSubmit, PermissionRequest, StopFailure, Notification and SessionEnd. For Gemini CLI use the same hook structure with BeforeAgent, AfterAgent, Notification, SessionStart or SessionEnd and pass gemini as the final command argument. Configure only events your installed version supports. [Claude Code hooks](https://code.claude.com/docs/en/hooks) · [Gemini CLI hooks](https://geminicli.com/docs/hooks/writing-hooks/) · [Codex hooks](https://developers.openai.com/codex/hooks)

The sink drops prompts, code, credentials and full paths. It records a hashed session ID, project basename, event status and timestamp. A locked atomic write keeps the latest 32 sessions under XDG_STATE_HOME/prism/activity.json. The widget reports the latest observed event. It cannot infer continued execution, a lost session, exact terminal identity or completion of an entire project. The sink never approves an action. Remove hooks in the CLI before uninstalling to avoid broken command paths.

## Infrastructure
Local probes read procfs and filesystem counters. CPU and network rates require two successful samples. Docker, SSH, WireGuard and AWS use their installed command-line clients as the current user. SSH requires an existing known host and uses batch authentication. Local configuration grants target access one widget at a time. HTTP checks support credential-free HTTP(S) URLs without query strings. The check time includes the whole request or command. Failure, denied access and stale samples have explicit states.

Detailed metrics are optional. Linux SSH probes use fixed read-only procfs and df commands. Docker uses a single stats snapshot. AWS uses dated CloudWatch observations for CPU and network traffic on EC2, or CPU, free memory and free storage on RDS. Detailed CloudWatch checks have a five-minute interval floor. The Essential monitoring switch retains checks when the desktop is hidden. Sleep pauses all work.

In the instance editor, select the provider, apply the target field and save the target. To operate a server, enable management and confirm each operation. AWS CLI retains responsibility for credentials and the selected region. EC2 with a configured RDS dependency starts the database and waits for availability before starting compute. On stop it waits for compute shutdown before stopping the database. Partial failures return the failed step. Check provider state before retrying. Management operations share a user-level lock. Custom scripts require an explicit local executable owned by the current user. There is no privilege elevation. Commands run in a separate helper and may finish after closing preferences.

## Storage and trust
Installed modules run with Shell privileges. Review code before installing an extension update. Layout JSON permits only registered widget types and whitelisted appearance values. Imports receive fresh IDs, isolating them from existing operational grants. dconf stores settings, local content and target identifiers as the desktop user. Use the system keyring, SSH agent or AWS credential mechanism for secrets. Prism implements no telemetry or external logging. Sensitive operations are opt-in.
