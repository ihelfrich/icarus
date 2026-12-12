# Elite Cockpit: experience target

This is the acceptance target for Dr. Helfrich's Elite companion. It describes the experience to build and verify, not a claim that the current app already delivers it.

## The three surfaces

| Surface | Job | Primary interaction |
| --- | --- | --- |
| Mac game display | Fly and fight in Elite at a legible, stable frame rate | Game controls and Frontier's own maps |
| External monitor | Understand the situation and decide what to do next | Large interactive atlas with a persistent mission rail |
| iPad Pro | Make quick decisions by touch, and optionally play the streamed game with a controller | A deliberately composed touch console, with 44 px or larger targets |

Each surface must work independently. The external monitor must explain missing or stale telemetry instead of showing a large blank field. The iPad must reconnect after the Mac sleeps or its network address changes without silently becoming an unauthenticated network control surface.

## The operating loop

The initial screen answers four questions in one glance: **Where am I? What is happening now? Where should I go next? What action can I take?** It should present a concise ship and mission strip around a map that can actually be explored. Role modes change the decision tools, not the basic navigation grammar:

| Mode | Decision to support | Required evidence and action |
| --- | --- | --- |
| Journey | Choose the next leg and avoid fuel or range failures | Journal route, jump range, fuel state, scoopable stars, last update time; copy a destination for plotting in Elite |
| Trade | Decide whether a trip is worth the hold space and time | Buy and sell quotes with station, pad, distance, volume, age, source, estimated net profit and fill assumptions |
| Explorer | Choose a survey target and avoid missing valuable bodies | FSS progress, body list, mapping state, biological signals, codex, candidate credits and local prospecting yield |
| Hunter | Choose a lawful patrol and track the current fight | Target legal status and scan stage, shields and hull, active missions, bounty and bond ledger, stale-data warnings |
| Ship | Prepare the vessel for the selected trip | Fuel, cargo, hull, modules, jump range, rebuy estimate when available, and explicit unknowns |
| Ground | Keep the on-foot task readable | Suit vitals and consumables when the journal or status files expose them; no invented live enemy positions |

The atlas needs a clear distinction between **ship position**, **plotted route**, **visited systems**, **community-reported systems**, and **inferred leads**. Selecting a system should show a useful detail card, nearest reported ports, market opportunities, and one clear handoff to Elite. A community database's absence is never labelled an undiscovered system. A candidate first-discovery body is only a scan-time candidate until the game records its award.

## Visual and interaction rules

* Use an original visual language built around readable cartography, restrained motion, depth, and typography. Do not imitate Elite's orange cockpit or fill the screen with empty starfield decoration.
* Put information on the map itself: meaningful marks, scale, distance, route sequence, risk, and freshness. When there is no live route, show a navigable neighborhood or a useful launch state rather than a dead canvas.
* Keep one primary decision per view. Reveal technical detail on selection; do not bury the next useful action in many equal-looking panels.
* Provide a global text-size control that scales labels, controls, map annotations, and detail cards without horizontal overflow. Preserve the setting on Mac and iPad separately.
* Allow keyboard, pointer, and touch operation. Maintain visible focus, readable contrast, reduced-motion support, and a clear way back from expanded maps.
* Use animation to explain a state change or aid spatial orientation. A static view should stop drawing frames. Cap map resolution and point density to the display and actual need.

## Control boundary for online play

Read-only journal, Status.json, NavRoute.json, and the game's published sidecar files are the live state source. Community services may augment them, with source and age attached to each result. Never modify the Elite executable, memory, network traffic, or server state.

The companion may prepare a destination, copy a system name, show the exact key or control sequence, and follow a journey as the user flies. A custom autopilot, unattended jumps, scripted combat, automatic docking, or a chain of injected inputs is outside the online build: Frontier's [moderation guidance](https://customersupport.frontier.co.uk/hc/en-us/articles/25580652532764-Moderation-Support-Guide) treats client manipulation and automated scripts that generate an advantage as violations. A physical controller used through a supported game-streaming path is the preferred route for playing on the iPad; test it on this Highball installation before promising it works. Any companion touch control sent to Elite must be a single deliberate user action, and still needs an explicit compatibility and policy check before release.

## Data contract

Every dynamic card carries a state: **live local**, **last recorded**, **community report**, **estimate**, or **unavailable**. Market data additionally carries the quote timestamp, source station, pad, demand or supply, and volume limits. Route and fuel estimates state ship assumptions and never masquerade as Frontier's plotted route. The [player journal](https://hosting.zaonce.net/community/journal/v37/Journal_Manual_v37.pdf) and Status.json do not expose a continuous galaxy-wide live radar; the app must not imply they do.

## Acceptance sessions

1. **Idle and disconnected:** With Elite closed, both companion screens remain useful and explicitly show the last observed system and timestamp. No fabricated live status appears.
2. **Flight:** Load the commander in the isolated Highball environment. Verify steering, window size, side-screen visibility, a fresh LoadGame event, and matching ship telemetry. Record frame-time and FPS while stationary, rotating, in supercruise, and in a station.
3. **Navigation:** Plot a route in Elite. Verify the atlas follows each journal leg, identifies scoopable stars, updates remaining fuel and distance, and handles route clearing. Find a nearby port, inspect provenance, and hand its system name to Elite without claiming an in-game plot occurred.
4. **Trade:** Compare at least two real source quotes under different pad, cargo, freshness, and fill assumptions. Trace the displayed arithmetic to the source records.
5. **Exploration:** Scan and map a system, then verify FSS/body/biological states, candidate versus confirmed discovery language, and prospecting coverage. Test an empty or unknown system.
6. **Combat and ground:** Verify target legality and mission/bounty updates against recorded events; on-foot vitals appear only when supported by fresh Status.json data.
7. **iPad:** On the physical iPad, verify pairing, reconnect, text scaling, touch map interaction, trade and navigation decisions, and controller streaming if the host route proves workable. Measure Mac CPU, GPU, memory, and battery impact with game plus both companion screens active.

Passing unit tests or a desktop browser preview does not replace the physical multi-display and live-game sessions above.
