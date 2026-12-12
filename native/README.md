# Elite Cockpit source

This repository contains the custom Elite Cockpit code installed on Dr. Helfrich's Mac. The native wrapper is `native/EliteCockpit.swift`. The companion service extensions are in `src/service/`, and the original cockpit panels are in `src/client/public/`. The installed app currently loads the repository's `build/client/` export and the service at `127.0.0.1:3300`.

Keep `src/client/public/` as the source for custom static panels. Copy or rebuild those assets into `build/client/` before running the installed app. The iPad gateway is read-only, bound to the current LAN IPv4 address on demand, and requires a short-lived pairing link from the native app. The main service stays on loopback.

The cockpit reads Elite journal and status exports, plus bounded community market and system reports. It does not hook the game process, change flight controls, or issue game commands. Route and fuel estimates, market prices, and tactical status are advisory; the game remains the authority for flight and trade decisions.
