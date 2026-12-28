# Granny Escape — Multiplayer Horror Escape

Server-authoritative multiplayer horror escape game built as a TypeScript monorepo with npm workspaces.

## Stack

- **`/shared` (`@escape/shared`)**: Shared domain types, netcode message contracts, role rules, audio/flashlight logic, nav grid/A* pathfinding, and data-driven map configs (`apartment`, `house`, `forest`, `office`)
- **`/server` (`@escape/server`)**: Node.js + Express + Colyseus (`@colyseus/core`, `@colyseus/ws-transport`, `@colyseus/schema`) authoritative simulation running at 20 Hz
- **`/client` (`@escape/client`)**: Vite + TypeScript + Three.js first-person blockout renderer, procedural Web Audio HRTF engine, lobby/settings UI, and snapshot interpolation

## Prerequisites

- Node.js 20+ (tested on Node v22.23.5)
- npm 10+

## Run Instructions

1. Install dependencies from the repository root:

   ```bash
   npm install
   ```

2. Start shared watcher, Colyseus server (`http://localhost:2567`), and Vite client (`http://localhost:5173`) with one command:

   ```bash
   npm run dev
   ```

3. Open two browser tabs at `http://localhost:5173`:
   - Tab 1: enter a name, select a map, pick **AI Granny** or **Player Granny**, choose max players (2–6), and click **Create Room**.
   - Tab 2: enter a different name, paste the 6-character room code, and click **Join Room**.
   - In **Player Granny** mode, the host picks a specific player or **Random** in the lobby.
   - The host can configure **Match Settings** (`Easy`, `Normal`, `Hard`, or `Custom` sliders for speed, hearing radius, lives, objective items, ability toggles, flashlight drain, and optional match timer); everyone sees the active settings.
   - Both players click **Mark Ready**, then the host clicks **Start Match**.
   - The lobby also supports persistent display names (`localStorage`), **Copy Link** invite URLs (`?room=CODE`), per-player ping badges, and host-only **Kick**.
   - Unexpected socket drops keep the player's seat and role for `30 s` (`Reconnecting...` overlay). If the host disconnects mid-match past the grace window, host transfers to the next player; if **Player Granny** disconnects mid-match, **AI Granny** takes over in place so the match does not freeze.
   - The first click in the lobby unlocks the browser `AudioContext`. Use **Settings** in the lobby or top-right in-game bar to adjust audio buses, brightness, mouse sensitivity, jump-scare toggle, flashlight mode, and **Graphics Quality** (`Low` / `Medium` / `High`, persisted in `localStorage`).

### Other Useful Scripts

```bash
npm run typecheck    # Builds @escape/shared, then type-checks server & client strictly
npm run build        # Builds @escape/shared, @escape/server, and @escape/client
npm run build:server # Builds @escape/shared and @escape/server
npm run build:client # Builds @escape/shared and @escape/client (static files in client/dist)
npm start            # Runs compiled server (node server/dist/index.js)
npm run loadtest     # Runs server/scripts/load_test.mjs against a running server
npm test             # Runs NavGrid/A*, audio/flashlight, M5, M7 security, AI lifecycle/abilities, & asset manifest tests
node client/scripts/generate_assets.mjs  # Regenerates CC0 placeholder .glb models in client/public/assets/models/
```

## Controls (In-Game)

- **Move**: `W` `A` `S` `D`
- **Sprint (Survivor)**: Hold `Shift`
- **Crouch (Survivor, silent)**: `C` (toggle)
- **Flashlight (Survivor)**: `F` (toggle or hold, configurable in Settings). Refilled only by `cell` (Flashlight Cell) pickups — objective `battery` items do not refill it.
- **Interact (Open/Close/Unlock Doors, Hide/Exit, Pick Up, Activate Station)**: `E`
- **Hold Interact (Survivor)**: Hold `E` for `2 s` to disarm a Bear Trap, or `4 s` near a downed teammate to revive them with 1 life (skipped in solo).
- **Slam Open Door Shut (louder noise)**: `Shift` + `E`
- **Drop Item + Loud Noise (Survivor)**: `G`
- **Throw Noise Maker (Survivor)**: Right-click (lands at aim point, pops loudly after `1 s` so Granny investigates)
- **Attack (Player Granny)**: Left-click (when pointer-locked) or `F`
- **Granny Abilities (Player Granny)**:
  - **Scent Pulse**: `Q` (rough direction of nearest non-hidden survivor for `3 s`, `25 s` cooldown)
  - **Lunge**: `Shift` (`+40%` speed burst for `1.2 s`, then `1.5 s` slow-down, `20 s` cooldown)
  - **Bear Trap**: `R` (place up to `2` active traps, `15 s` recharge; roots survivors `3 s`, stuns lured Granny `2 s`)
  - **Door Lock**: `T` (lock a closed unlocked door for `10 s`, `30 s` cooldown)
- **Spectate Cycle (Eliminated / Escaped Survivor)**: `Q` / `E`
- **Settings Menu**: **Settings** button in lobby or top-right in-game HUD
- **Debug Overlay (NavGrid, Path, View Cone, Noise Rings, Collider Wireframes, FPS/Draws/Tris/Lights, Rooms, Network Stats)**: `` ` `` (backtick), `F3`, or top-right **Debug (` / F3)** button
- **Dev-Only Controls (stripped from production builds)**: `F4` / `+ Fuse`..`+ Exit Key` item grant buttons (server rejects with `DEBUG_DISABLED` in production) and **Latency Sim** toggle (`150 ms ± 25 ms`, `5%` outbound packet loss) inside the debug panel
- **Look**: Click the canvas for Pointer Lock mouse-look, click-and-drag fallback, or `Arrow` keys
- **Release Cursor**: `Esc`

## Environment Variables & Deployment

See [DEPLOY.md](DEPLOY.md) for full deployment steps (Cloudflare Pages / Netlify / Vercel + Fly.io / Railway / Render, or single VPS with Docker + Caddy automatic HTTPS), monitoring endpoints (`/health`, `/metrics`), load test numbers, and the manual browser test checklist.

Key variables:
- `PORT` (server): HTTP/WebSocket port (default `2567`)
- `NODE_ENV` (server): Set to `production` to disable `debug:giveItem`, require `protocolVersion`, and tighten origin checks
- `CLIENT_URL` / `ALLOWED_ORIGINS` (server): Allowed browser origin(s) for Express, Colyseus `/matchmake/*`, and WebSocket upgrades
- `TRUST_PROXY` (server): Set to `1` (or hop count / `true`) when behind a reverse proxy so per-IP rate limits use `X-Forwarded-For` safely (default `false`)
- `SNAPSHOT_RATE_HZ`, `RECONNECT_GRACE_SEC`, `MAX_ROOMS`, `MAX_ROOMS_PER_IP`, `LOOKUP_RATE_LIMIT_PER_MIN`, `IDLE_LOBBY_TIMEOUT_MS`, `IDLE_MATCH_TIMEOUT_MS` (server, optional)
- `VITE_SERVER_URL` (client build-time): Backend base URL with protocol (`https://...` maps automatically to `wss://...`; defaults to `http://<current-hostname>:2567` for dev)

## Adding a New Map

1. Add the new map ID literal to `MapId` in `shared/src/types.ts`.
2. Create a map config file in `shared/src/maps/<mapId>.ts` conforming to `MapConfig` (bounds, spawn points, Granny spawn & waypoints, objectives, doors, hiding spots, item slots/pool, lighting, fog, blockout planes/boxes).
3. Register it in `shared/src/maps/index.ts`.
4. Create a builder function in `client/src/maps/builders/<mapId>Builder.ts` implementing `MapBuilderFn` (reusing `client/src/maps/blockoutHelpers.ts`).
5. Register the builder in `client/src/maps/mapRegistry.ts`.

## Granny Role Architecture

Both AI Granny and Player Granny use the exact same `GrannyActor` (`server/src/game/GrannyActor.ts`) and `ROLE_RULES.granny` (`shared/src/constants.ts`) — identical movement speed, dimensions, hearing radius, and attack range/cooldown. Only the `GrannyController` input source differs (and can be swapped live mid-match if Player Granny disconnects):

- `AIGrannyController` (`server/src/game/AIGrannyController.ts`): `PATROL -> INVESTIGATE -> CHASE -> SEARCH -> PATROL` FSM with door-aware A* and flashlight-adjusted vision range
- `PlayerGrannyController` (`server/src/game/PlayerGrannyController.ts`): consumes validated `game:input` messages from the assigned human player
