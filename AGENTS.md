# Prism development contract
The permanent checkout is the directory containing this file. The absolute development path is recorded in docs/checkout.local.md on the development machine. Keep all project materials here. Resolve installed paths relative to the extension, XDG directories or GSettings. Inspect existing implementation before rewriting. Preserve settings and unrelated files across updates. Never commit credentials or personal information.

## Architecture and conventions
Use GNOME 48 ES modules, GJS, St and Clutter for the desktop, GTK4/Libadwaita for management, and GSettings for versioned, local-first state. Register trusted packaged modules explicitly. Never load executable code from imports or gallery data. Keep Shell integration behind the engine. Each widget owns a visible-lifetime resource scope. Isolate failures. Use small named functions, readable identifiers, asynchronous I/O and argument vectors. Heavy work belongs in short-lived helpers. No blocking I/O or shell evaluation in Shell callbacks.

## Product and efficiency
Never compromise visual quality or background efficiency. Maintain a consistent native visual system. Prefer real functionality over decorative placeholders. Stay responsive on modest hardware. Keep dependencies minimal, interfaces modular, operations event-driven and caches bounded. Disconnect signals, cancel I/O, remove timers, destroy actors and terminate unnecessary processes. Idle targets are under 0.5% incremental CPU, under 50 MB incremental core memory and under 100 MB with standard widgets. Measure Shell deltas and helper PSS. Never fabricate data, status or benchmarks.

## Changes
Never silently break existing functionality. Test through normal entry points before declaring work complete. Keep README, PROJECT_STATUS and relevant docs synchronized. Record untested desktop behavior explicitly. Do not restart the live compositor, enable integrations or change user accounts for testing without authorization.
