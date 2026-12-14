# Performance and validation

## Eight-widget run with Clock and Reminders

The version 8 native test ran on Debian 13 with Mutter 48.7, Eco mode and a 1280 × 720 virtual display. The harness uses a software renderer and a media fixture. Each row summarizes 20 seconds in the same process. The raw local report is in `dist/clock-benchmark.jsonl`.

| Harness state | Median process PSS | Increase over empty stage | CPU, one core |
|---|---:|---:|---:|
| Empty test stage | 66.04 MiB | 0.00 MiB | 99.43% |
| Starter three widgets | 113.14 MiB | 47.10 MiB | 92.04% |
| All eight widgets | 129.76 MiB | 63.72 MiB | 93.93% |
| All eight suspended | 129.73 MiB | 63.69 MiB | 91.66% |

The empty stage already used nearly one CPU core. The CPU percentages cannot establish incremental idle usage on the desktop. Suspending all eight cards released the actors and timers while the process retained almost all of its allocated memory. Starter setup took 828 ms including 75 ms of explicit waits. Across 90 offscreen drag samples, median submission took 69.37 ms and p95 took 104.33 ms. This run was substantially slower than the older seven-widget run. The workload and host conditions differ. A controlled hardware-composited test is still needed to isolate the cause and verify real frame timing.

## Earlier seven-widget measurements
Debian 13.8 x86-64, GNOME Shell/Mutter 48.7, GJS 1.82.3, Intel Core i3-1115G4. The actor harness uses Mutter's surfaceless software renderer with a 1280 × 720 virtual monitor, Eco mode, native St actors and test-host desktop signals. Its media transport is a fixture. The infrastructure widget runs its actual local probe. All results below are measurements from this environment.

| Actor harness state | Median process PSS | Increase over empty stage | CPU, one core |
|---|---:|---:|---:|
| Empty native stage | 64.64 MiB | — | 99.38% |
| Music, calendar and quotes | 108.09 MiB | 43.45 MiB | 99.01% |
| All seven widget types | 115.79 MiB | 51.15 MiB | 97.87% |
| Seven suspended, actors released | 115.64 MiB | 51.00 MiB | 99.73% |

Each steady phase lasted 20 seconds. The harness sampled process PSS once per second and used process CPU ticks divided by elapsed time. Modules, allocator arenas and renderer caches remain resident after suspension. Helper processes are measured separately. The empty renderer consumed approximately one CPU core throughout. Its CPU deltas cannot establish the target of less than 0.5% incremental idle Shell CPU. Production Shell PSS targets also need real-session measurements.

The version 3 development run is in dist/native-benchmark-v3.jsonl. Three-widget setup measured 504 ms including 75 ms of explicit harness waits, module loading and software-renderer startup work. A synthetic drag submitted 90 native offscreen renders. Median submission time was 16.51 ms and the 95th percentile was 20.09 ms. An earlier six-widget run measured 7.24 ms and 12.60 ms respectively. The workload and host activity differed between runs. Physical presentation latency and on-screen frame rate require a display capture. The suspension measurement runs before this workload because screenshot textures can affect allocator high-water marks.

| Short-lived helper | Median elapsed | Median process CPU | Median sampled peak PSS |
|---|---:|---:|---:|
| Local Linux probe | 28.60 ms | 27.06 ms | 8.23 MiB |
| Disk-cached artwork lookup | 29.87 ms | 29.28 ms | 8.77 MiB |

The helper benchmark launches 12 fresh processes per case after one warm-up, samples PSS from the parent every 2 ms and reads child CPU using wait4. Earlier runs on this machine spent 40.02 ms of median CPU on the local probe and 66.68 ms on an artwork cache hit. Delaying HTTP, ctypes and image decoder imports until needed reduced interpreter work on these paths. A hot in-process artwork hit skips the helper entirely. With standard visibility settings, hidden widgets cancel their one-shot work. Explicitly enabled essential monitoring continues until sleep or removal.

## Lifecycle stress
A 60-second run completed 971 mount/expand/collapse/destroy cycles across Quotes, Calendar and Reminders. PSS rose from 73,075 to 87,809 KiB. A fresh 120-second run completed 1,937 cycles with zero child cards remaining. PSS started at 73,209 KiB, measured 86,978 KiB after 17 seconds and ended at 87,418 KiB. The sampled peak was 90,550 KiB. The second run retained approximately 13.9 MiB over its early warm-up baseline and ended within 0.5 MiB of its 17-second sample. Longer runs in a complete GNOME login are still needed to establish long-term stability.

## Repeat the isolated measurements
From the checkout:

```sh
./scripts/test-native.sh --bench
./scripts/test-native.sh --soak 60
./scripts/benchmark-helpers.py
./scripts/test-native.sh --capture
```

The soak exercises repeated mount, expansion, collapse and destruction. Increase its duration for a longer test. Raw reports from the development run are under dist/. Offscreen image capture writes dist/native-preview.png. The test launcher runs inside private temporary XDG settings/cache directories and selects the installed Mutter 16 and St 16 typelibs. Optional system service warnings are expected in the isolated environment.

## Measure the actual GNOME session
Use a disposable GNOME 48 Wayland login. Keep the same Shell process, display arrangement, wallpaper, open applications, enabled extensions and power profile across samples. Let the desktop settle after each change. The sampler reads /proc and leaves extension state under user control.

```sh
./scripts/benchmark.sh baseline --seconds 120
./scripts/benchmark.sh three-visible --seconds 120
./scripts/benchmark.sh eight-visible --seconds 120
./scripts/benchmark.sh covered --seconds 120
./scripts/benchmark.sh dragging --seconds 60
./scripts/benchmark.sh overnight --seconds 28800
```

Capture the baseline with Prism disabled, enable it for subsequent measurements and repeat the baseline at the end. Compare the median of at least three runs and record the range. Subtract baseline CPU percentage points and PSS from each enabled result. If multiple Shell processes are visible, use --pid. Use a user-owned HTTP endpoint with access logs to count actual requests over a known interval, then cover the desktop and repeat. Measure essential and nonessential targets separately. Capture Mutter frame timings with Sysprof for a real drag and resize. Repeat under fractional scaling and on battery. Live network frequency, physical frame timing and overnight incremental Shell memory remain unmeasured here.
