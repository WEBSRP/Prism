# Changelog
## Unreleased

**Open player** now resumes Spotify in the background by default. Use **Desktop → Music → Playback** to restore the previous window behaviour.

Music now shows a moving, monochrome pattern that varies by track and follows playback position and speed. It uses no audio capture.

Choose widget colours from native GTK swatches in **Customize → Surface and typography**. Reset individual colours and see border changes in the preview.

Sticky note now has a **Clear** button in the header. Click **Undo** to restore the text before typing again or hiding the widget.

## 0.1.0-22 sticky note scrolling

Use the mouse wheel or a vertical touchpad gesture over a note. Press Page Up or Page Down while the note has focus. Scrolling keeps the same text buffer and cursor, with no arrows or visible scrollbar.

## 0.1.0-21 neon music bars

Music bars span mint, cyan, violet and pink. The glow softens and colors deepen on light backgrounds. Only bar height animates.

## 0.1.0-20 playback animation

Replaced the audio monitor with preset Clutter animations. Music uses no microphone or playback capture. The Music visualizer switch has moved to Appearance and power. Existing users who enabled the visualizer keep the effect.

## 0.1.0-19 team logos

Cricket and football cards show team logos next to the names in compact and expanded views. Only the selected match loads images. A local thumbnail cache keeps repeat visits light. Scores remain usable without artwork.

## 0.1.0-18 manual score refresh

Match Score defaults to a ten-minute interval. Each card can pause automatic updates and fetch once on demand. A relative label tracks the last successful check. Hiding and showing a card preserves its next scheduled check.

## 0.1.0-17 score providers

Added optional CricketData and API-Football keys stored in Secret Service, source selection and fallback with fixture checks, daily budgets and a connection test.

## 0.1.0-16 live match scores

Added the opt-in Match Score widget for cricket and football. Choose a fixture, follow player and score updates, and expand for innings, lineups, events or team comparisons. Visible cards refresh according to the power profile or a custom interval.

## 0.1.0-15 widget transitions

Expansion and collapse update the card layout and controls before animation starts. A reversal continues from the card’s current position and size.

## 0.1.0-14 public distribution

Added publishing metadata and an explicit disclosure of opt-in clipboard access. Public builds include an original offline quote collection. A separate GNOME Extensions review candidate omits installer files and the manually managed metadata version.

## 0.1.0-13 responsive desktop widgets

Removed desktop scrollbars across all nine widgets. Header arrows step through complete rows or pages of text. Compact views keep primary actions available. The expanded Clipboard fits ten standard entries, and long notes follow the caret. Player options and event creation have dedicated views.

## 0.1.0-12 clipboard history

Added opt-in, in-memory history for ten distinct copies. Code keeps its spacing, images keep their original bytes and Copy leaves items in place. Confidential entries support automatic and manual masking with an optional root-only polkit action.

## 0.1.0-11 coding agent session counts

Excluded Codex memory jobs from session tiles and notifications. The badge counts recent working and waiting sessions. Expand to see quiet sessions and completed turns. Duplicate events for one session keep the most recent status.

## 0.1.0-10 reminders, clock and opacity

Added a native digital and analog clock to the gallery. Every widget now has separate controls for the opacity of the whole card and its background. Reminders keeps quick entry visible, separates open and completed tasks, offers due-date shortcuts and protects recurring tasks from silent loss at capacity. Added a native widget preview and a GitHub publishing checklist.

## 0.1.0-9 offline quote shuffle

Added 1,000 short famous quotes with author credits, a searchable gallery collection, Play and Pause, shuffle history and a quick interval selector. Shuffle defaults to one minute. Saved intervals, personal entries and favourites remain available.

## 0.1.0-8 workspace transitions

Widgets stay visible on the outgoing and incoming desktops throughout GNOME workspace swipes. Temporary views follow the gesture through reversals and disappear when GNOME finishes or cancels the transition. Per-workspace visibility and window stacking still apply.

## 0.1.0-7 coding agent tiles

Added Antigravity, Cursor, OpenCode and GitHub Copilot CLI connectors. Coding agents now shows individual session tiles with original colored marks, provider-reported status and timestamps. Session-end events clear the matching tile.

## 0.1.0-6 automatic power switching

Added charger and battery driven profile switching, a one-minute low battery warning, automatic suspension below 10% and recovery. The previous manual choice remains available under Settings → Running mode.

## 0.1.0-5 desktop interactions, Sticky note and Music

Widget expansion and collapse now animate from the current position and size. Rounded shadows follow the card edges. Sticky note supports local multiline editing and autosave.

Music centers a larger record above the song and artist, remembers the last observed song and asks before reopening a closed player. Speaker controls include system volume, mute and a confirmed user audio service restart.

Adding a widget type already in the layout shows a message with the widget name. Duplicate still creates an independent copy from the Desktop tab or a widget’s context menu.

## 0.1.0-4 widget input repair

Fixed a pointer grab that could leave the desktop unresponsive after a click on a widget. Ordinary clicks use native press and release handling. Dragging and resizing now receive the release directly and give up the pointer on drop or cancellation.

## 0.1.0-3 launcher repair
The Prism gallery now opens immediately after a local installation. It shows when GNOME needs a new login to discover the extension and offers to enable recognized widgets. The user installer migrates previous launcher registrations and preserves settings.

## 0.1.0-2 packaging update
User, development and Debian installations now include a Prism Applications launcher and icon. Opening Prism launches the GTK widget gallery. The user uninstaller removes the managed launcher and retains settings.

## 0.1.0
First native GNOME 48 implementation. Includes the desktop engine, six widget types, Libadwaita management, local integration helpers, layout exchange, user installation and isolated native actor tests. Live-session qualification is tracked in PROJECT_STATUS.md.
