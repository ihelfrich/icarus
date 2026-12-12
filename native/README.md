# Elite Cockpit source

This repository contains the custom Elite Cockpit code installed on Dr. Helfrich's Mac. The native wrapper is `native/EliteCockpit.swift`. The companion service extensions are in `src/service/`, and the original cockpit panels are in `src/client/public/`. The installed app currently loads the repository's `build/client/` export and the service at `127.0.0.1:3300`.

Keep `src/client/public/` as the source for custom static panels. Copy or rebuild those assets into `build/client/` before running the installed app. The iPad gateway is read-only, bound to the current LAN IPv4 address on demand, and requires a short-lived pairing link from the native app. The main service stays on loopback.

The Elite Cockpit menu's **Reload Data Service** action restarts only the local journal/API service, waits for its health endpoint, then reloads the Mac panels. It keeps the iPad gateway process and its existing pairing session running. Use **Reload Current Panel** for a static page refresh that does not restart either service.

Links between local Cockpit panels select the corresponding native sidebar item. A mission destination link opens Stellar Atlas with that system as an EDSM preview; it does not set a route in Elite.

Stellar Atlas can load up to 240 nearby EDSM-reported systems on demand at a 20, 40, or 80 light-year radius. When EDSM's sphere endpoint fails, eleven bounded Spansh nearest-system probes produce a sparse sample instead. Only on a user click, it sends coordinates for the chosen area, caches a successful result for ten minutes, and leaves the journal map intact if both sources are unavailable. Community coverage cannot establish first discovery.

The cockpit reads Elite journal and status exports, plus bounded community market and system reports. It does not hook the game process, change flight controls, or issue game commands. Route and fuel estimates, market prices, and tactical status are advisory; the game remains the authority for flight and trade decisions.
