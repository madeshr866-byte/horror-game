# Production Deployment Guide

This guide covers two production hosting setups for **Granny Escape**:

1. **Option A**: Managed static hosting for the client (Cloudflare Pages, Netlify, or Vercel) + managed container hosting for the Colyseus server (Fly.io, Railway, or Render).
2. **Option B**: A single VPS running Docker Compose + Caddy with automatic HTTPS.

> **Important (`wss://` and HTTPS)**
> Browsers block insecure `ws://` WebSocket connections from `https://` pages (Mixed Content).
> When your client is hosted on `https://...`, `VITE_SERVER_URL` **must** use `https://...` (the client automatically maps `https://` → `wss://` and `http://` → `ws://` when constructing the Colyseus socket client).

---

## Deploy from a Phone (One-Click Blueprints)

This repo ships with [render.yaml](render.yaml) (Colyseus server) and [netlify.toml](netlify.toml) (static client). Follow this exact order from your phone browser:

1. **Deploy the server first (Render)**:
   - Open Render → **New → Blueprint** and select this GitHub repo. Render detects `render.yaml` (`runtime: docker`, `plan: free`, `healthCheckPath: /health`, `NODE_ENV=production`, `PORT=2567`, `TRUST_PROXY=1`).
   - When prompted for `CLIENT_URL` and `ALLOWED_ORIGINS`, enter a temporary placeholder (e.g. `https://placeholder.netlify.app`) so the first deploy succeeds.
   - Wait for the deploy to go live and copy your Render HTTPS URL (e.g. `https://granny-escape-server.onrender.com`).

2. **Deploy the client second (Netlify)**:
   - Open Netlify → **Add new site → Import an existing project** and select this repo. Netlify auto-loads `netlify.toml` (`npm ci && npm run build:client`, publish `client/dist`, Node `22`, SPA fallback preserving `sw.js` and `manifest.webmanifest`, and `Cache-Control: no-cache` on `sw.js`).
   - Before tapping **Deploy**, add one environment variable:
     - `VITE_SERVER_URL` = `https://<your-render-service>.onrender.com` *(no trailing slash; the client automatically upgrades `https://` → `wss://`)*
   - Deploy and copy your Netlify HTTPS URL (e.g. `https://<your-site>.netlify.app`).

3. **Connect the server back to the client & redeploy (Render)**:
   - Return to your Render service → **Environment**.
   - Update both variables to your exact Netlify origin *(no trailing slash)*:
     - `CLIENT_URL` = `https://<your-site>.netlify.app`
     - `ALLOWED_ORIGINS` = `https://<your-site>.netlify.app` *(comma-separate if adding custom domains)*
   - Save and trigger a **Redeploy**.

4. **Verify on your phone**:
   - Visit `https://<your-render-service>.onrender.com/health` first (Render's free plan sleeps when idle, so the first wake-up takes ~30–60 s).
   - Open `https://<your-site>.netlify.app`, confirm the lobby shows **Server online · 20 Hz**, and try **Practice (Solo)**.

> **Note:** Render's `free` plan spins down after inactivity and can interrupt live matches during restarts. Upgrade the server plan when you want always-on multiplayer.

---

## Required Environment Variables

### Server (`@escape/server`)
| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | — | Set to `production`. Disables debug item grant (`DEBUG_DISABLED`), enforces `protocolVersion`, and tightens CORS/origin checks. |
| `PORT` | Yes | `2567` | HTTP & WebSocket bind port. |
| `CLIENT_URL` | Recommended | — | Primary client origin (automatically added to `ALLOWED_ORIGINS`). Example: `https://game.example.com`. |
| `ALLOWED_ORIGINS` | Yes (prod) | — | Comma-separated allowlist of origins permitted for REST CORS and WebSocket upgrades (no trailing slashes). Example: `https://game.example.com,https://preview.example.com`. |
| `SNAPSHOT_RATE_HZ` | Optional | `20` | Colyseus state patch broadcast rate. |
| `RECONNECT_GRACE_SEC` | Optional | `30` | Seconds to hold a disconnected player's seat and role. |
| `MAX_ROOMS` | Optional | `60` | Maximum concurrent active rooms per server process. |
| `MAX_ROOMS_PER_IP` | Optional | `8` | Maximum concurrent rooms created from one IP address. |
| `LOOKUP_RATE_LIMIT_PER_MIN` | Optional | `40` | Rate limit on `/api/rooms/by-code/:code` per IP per minute. |
| `IDLE_LOBBY_TIMEOUT_MS` | Optional | `600000` | Closes inactive lobbies after 10 min. |
| `IDLE_MATCH_TIMEOUT_MS` | Optional | `300000` | Closes inactive matches after 5 min. |
| `TRUST_PROXY` | Recommended (behind proxy) | `false` | Set to `1` (or hop count / `true`) behind Caddy, Fly.io, Railway, or Render so per-IP rate limits read `X-Forwarded-For` safely. Leave `false` if exposed directly. |

### Client (`@escape/client` build-time)
| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `VITE_SERVER_URL` | Yes (prod) | `http://<host>:2567` | Full server URL **with protocol**, e.g. `https://api.example.com`. Baked into the static bundle at build time. |

---

## Option A: Static Client + Managed Server

### Step 1: Deploy the Server (`Dockerfile`)

#### Fly.io
1. Install `flyctl` and sign in: `fly auth login`.
2. From the repo root, initialize (do not deploy yet):
   ```bash
   fly launch --no-deploy --dockerfile Dockerfile
   ```
3. Configure `fly.toml` internal port as `2567` with HTTP service health check on `GET /health` and auto-stop disabled (so live games do not drop):
   ```toml
   [http_service]
     internal_port = 2567
     force_https = true
     auto_stop_machines = "off"
     auto_start_machines = true
     min_machines_running = 1
   ```
4. Set environment variables (replace with your client URL after Step 2 if needed):
   ```bash
   fly secrets set NODE_ENV=production CLIENT_URL=https://game.example.com ALLOWED_ORIGINS=https://game.example.com
   ```
5. Deploy:
   ```bash
   fly deploy
   ```
6. Verify:
   - `curl https://<your-app>.fly.dev/health` → `{"status":"ok",...}`
   - `curl https://<your-app>.fly.dev/metrics` → room, tick, memory JSON.

#### Railway
1. Create a new project from the repo; Railway detects the root `Dockerfile`.
2. Under **Settings → Networking**, generate a public domain (exposes port `2567` over HTTPS / WSS).
3. Under **Variables**, set:
   - `NODE_ENV=production`
   - `PORT=2567`
   - `CLIENT_URL=https://game.example.com`
   - `ALLOWED_ORIGINS=https://game.example.com`
4. Set the healthcheck path to `/health`.

#### Render
1. Create a **New Web Service** using **Docker** runtime pointing to `./Dockerfile`.
2. Choose **Starter** or higher (free tier spins down on idle and interrupts active matches).
3. Set `NODE_ENV=production`, `CLIENT_URL=https://game.example.com`, `ALLOWED_ORIGINS=https://game.example.com`.
4. Set Health Check Path to `/health`.

> Note: Update `ALLOWED_ORIGINS` / `CLIENT_URL` on the server once your client's exact production domain is known (exact scheme + host, no trailing slash).

### Step 2: Deploy the Static Client

All three providers use the same build settings from the repo root:
- **Build command**: `npm ci && npm run build:client`
- **Output directory**: `client/dist`
- **Environment variable**: `VITE_SERVER_URL=https://<your-server-domain>`
- **Node version**: `22`

#### Cloudflare Pages
1. Connect the repo in **Workers & Pages → Create → Pages**.
2. Enter build command `npm ci && npm run build:client`, output directory `client/dist`.
3. Add `VITE_SERVER_URL=https://<your-server-domain>` and `NODE_VERSION=22`.
4. Deploy. Cloudflare Pages serves SPA routes automatically when `index.html` is at the root.

#### Netlify
1. **Add new site → Import an existing project**.
2. Build command: `npm ci && npm run build:client`. Publish directory: `client/dist`.
3. Add env var `VITE_SERVER_URL=https://<your-server-domain>` and `NODE_VERSION=22`.

#### Vercel
1. **New Project → Import repo**.
2. Framework preset: **Other**.
3. Build command: `npm ci && npm run build:client`. Output directory: `client/dist`.
4. Add env var `VITE_SERVER_URL=https://<your-server-domain>`.

---

## Option B: Single VPS with Docker + Caddy (Automatic HTTPS)

### Local Production Test (HTTP)
```bash
VITE_SERVER_URL=http://localhost:2567 npm run build:client
docker compose up --build
```
- Client: `http://localhost:8080`
- Server health: `http://localhost:2567/health`
- Server metrics: `http://localhost:2567/metrics`

### Live VPS Deployment
1. Point DNS `A`/`AAAA` records:
   - `game.example.com` → `<VPS_IP>`
   - `api.example.com` → `<VPS_IP>`
2. Open firewall ports `80/tcp` and `443/tcp` (keep `2567` internal to Docker).
3. Build the client bundle with your HTTPS server URL:
   ```bash
   VITE_SERVER_URL=https://api.example.com npm run build:client
   ```
4. Update `Caddyfile` with your real domains (`game.example.com` and `api.example.com`).
5. Create a `docker-compose.prod.yml` override (or edit `docker-compose.yml`):
   ```yaml
   services:
     server:
       expose:
         - "2567"
       ports: []
       environment:
         NODE_ENV: production
         CLIENT_URL: https://game.example.com
         ALLOWED_ORIGINS: https://game.example.com
     web:
       ports:
         - "80:80"
         - "443:443"
       volumes:
         - ./client/dist:/srv/client:ro
         - ./Caddyfile:/etc/caddy/Caddyfile:ro
         - caddy_data:/data
         - caddy_config:/config
   volumes:
     caddy_data:
     caddy_config:
   ```
6. Start everything:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   ```
7. Caddy provisions Let's Encrypt TLS certificates automatically and proxies `wss://api.example.com` to `server:2567`.

---

## Monitoring & Health Checks

- **`GET /health`**: returns HTTP `200` JSON with `ok`, `protocolVersion`, `uptimeSec`, `rooms`, `players`, `activeMatches`.
- **`GET /metrics`**: returns JSON with `rooms`, `players`, `activeMatches`, `totalTicks`, `avgTickMs`, `maxTickMs`, `slowTicks` (`> 50 ms` budget warnings), and Node memory (`rssMb`, `heapUsedMb`, `heapTotalMb`).
- **Structured JSON logs** (`stdout`): includes `server_started`, `server_status` (every 60 s), `room_created`, `room_disposed`, `room_idle_cleanup`, `player_joined`, `player_disconnected_grace`, `player_reconnected`, `player_reconnect_expired`, `player_kicked`, `malformed_message`, `client_kicked_malformed`, `tick_budget_exceeded`, `origin_rejected`, `ws_origin_rejected`, and `room_lookup_rate_limited`.
- **Single-process scaling limit**: rooms and room codes live in memory (`roomCodeStore`), so run **1 server instance** per region unless you add Redis presence/driver support in a future milestone.

---

## Running the Load Test

```bash
# Against a server started with raised MAX_ROOMS / MAX_ROOMS_PER_IP:
NODE_ENV=production PORT=2588 MAX_ROOMS=100 MAX_ROOMS_PER_IP=100 node server/dist/index.js
node server/scripts/load_test.mjs --url http://127.0.0.1:2588 --tiers 2,5,10,20,30 --bots 4 --holdMs 3500 --out load-test-results.json
```

### Measured Baseline (`load-test-results.json`, Apartment + AI Granny)

| Rooms | Players | Active Matches | Avg Tick (ms) | Max Tick (ms) | Slow Ticks (`> 50 ms`) | RSS (MB) | Heap Used (MB) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 8 | 2 | 0.559 | 4.743 | 0 | 71.56 | 18.97 |
| 5 | 20 | 5 | 0.369 | 4.743 | 0 | 73.29 | 18.28 |
| 10 | 40 | 10 | 0.311 | 4.743 | 0 | 81.34 | 22.98 |
| 20 | 80 | 20 | 0.290 | 4.743 | 0 | 92.03 | 27.56 |
| 30 | 120 | 30 | 0.248 | 4.743 | 0 | 99.48 | 29.94 |

**What the load-test bots actually do**:
- Each bot connects over WebSocket, marks ready, and sends `game:input` at `20 Hz` (`50 ms` interval).
- Bots move continuously with oscillating `moveForward`/`moveRight` and sweeping `yaw` (`sprint: i % 2 === 0`, so half sprint continuously and half walk).
- Server runs full collision resolution, stamina drain/regen, walk/sprint footstep noise emission, wall-occluded hearing, and `AIGrannyController` FSM ticks (including A* pathfinding/repaths triggered when bots are heard or spotted).
- Bots do **not** open/close doors manually, pick up items, enter hiding spots, throw noise makers, trigger traps intentionally, or send `net:ping`. Peak real-world tick time during heavy simultaneous door-repathing/traps can be somewhat higher than these baseline numbers.
- Aggregate per-tick CPU across 30 rooms is roughly `30 × 0.248 ms ≈ 7.4 ms` per `50 ms` frame (~15% of one core), so a small 1 vCPU / 512 MB VPS can comfortably hold ~20–30 concurrent rooms (and likely more, though this script has not yet pushed past 30 rooms to hit saturation).

---

## Manual Test Checklist (Step 2b)

Automated browser verification was skipped in this environment due to browser subagent quota exhaustion. Run these checks manually with two browser tabs (`npm run dev` on `http://localhost:5173`):

- [ ] **Lobby QOL & `localStorage` name**: Enter a name on Tab 1, reload, and confirm the name persists (`granny_escape_player_name` in `localStorage`).
- [ ] **Invite link (`?room=CODE`)**: Create a room on Tab 1, click **Copy Link**, open the URL in Tab 2, and confirm the room code is prefilled with `"Invite link ready for room <CODE>"` and highlighted **Join Room** button.
- [ ] **Ping badges & Host Kick**: Wait ~1–2 s in lobby; confirm each player displays a live `XX ms` badge, Tab 1 (host) sees **Kick** next to Tab 2 only, and Tab 2 (guest) sees no **Kick** buttons. Test kicking a player returns them to menu without auto-reconnecting.
- [ ] **Teammate name tag (AI Granny mode)**: Start an **Apartment** match in **AI Granny** mode with 2 survivors. Turn/move Tab 1 to look at Tab 2 and capture a screenshot confirming Tab 2's character model and floating name tag are visible. Confirm Granny does **not** have a name tag for survivors.
- [ ] **Low vs High graphics at exact same position**: Open the debug overlay (`` ` `` or `F3`) without moving. Record `Perf:` (`draws`, `tris`, `Lights X/Y`) on **High**, switch Settings → Graphics Quality to **Low** without moving, close Settings, wait ~1 s, and confirm `Lights` drops to `2/Y` (from all active lights on High) and `draws` differs.
- [ ] **Network debug & Latency Simulator (`150 ms + 5% loss`)**: Record the `Net:` line (`ms · loss % · snap ms · buf`). Click **Latency Sim: OFF** inside the debug panel (dev build only) to turn on `150ms + 5% loss`. Hold `W` for ~1.5 s on Tab 1 and verify ping rises toward ~150+ ms, Tab 2 sees smooth movement with no severe teleport/desync, and toggle it back off.
- [ ] **Player Granny mode**: Create a room with **Player Granny**, assign Tab 2 as Granny, start match. Confirm Tab 2 shows `ROLE: GRANNY` and `#hud-ability-bar` (`Q`/`Shift`/`R`/`T`), and Tab 1 shows `ROLE: SURVIVOR`.
- [ ] **Production build in browser**: Run `VITE_SERVER_URL=http://localhost:2567 npm run build:client`, start `NODE_ENV=production ALLOWED_ORIGINS=http://localhost:4173 npm start`, and serve via `npm run preview --workspace=@escape/client -- --host 127.0.0.1 --port 4173 --strictPort`. Verify `+ Fuse`..`+ Exit Key` and `Latency Sim` buttons are absent from the debug panel and two tabs can join and play cleanly with zero console errors.

---

## Manual Test Checklist — House Map (`house`, Milestone 8a)

Run `npm run dev` on `http://localhost:5173`, create a **House** match, and check the following:

- [ ] **Front porch atmosphere**: Spawn/walk near `Front Porch` and confirm the porch lamp (`house-porch-lamp`) flickers intermittently on its own, even when Granny is far away.
- [ ] **Dust motes & interior darkness**: Walk through the Foyer, Living Room, Dining Room, Kitchen, and Hallway. Confirm faint drifting dust motes catch the light, warm lamps + floor light pools read clearly, and the flashlight (`F`) remains essential in darker corners.
- [ ] **Per-room ambience filter**: Walk from `front_porch` → `foyer` → `bedroom_1` → `bathroom` → `garage` → `laundry`. Confirm ambience subtly shifts (brighter/airier outdoors & bathroom, muffled/deeper hum inside garage/laundry and bedrooms).
- [ ] **All 5 hiding spots & peek overlays**: Enter/exit with `E` at **Master Wardrobe** (`closet`), **Guest Bed** (`under_bed`), **Kitchen Pantry** (`pantry`), **Laundry Hamper Shelf** (`laundry`), and **Garage Cabinet** (`garage_cabinet`). Confirm each looks distinct and shows its matching limited-visibility peek overlay.
- [ ] **Chase loops & clearances**: Verify smooth movement without snagging through doorways and around all 3 loops (Kitchen ↔ Dining ↔ Foyer ↔ Hallway; Hallway ↔ Back Door ↔ Garage ↔ Laundry ↔ Living Room ↔ Foyer; Bedroom 1 ↔ Bedroom 2).
- [ ] **Garage & utility props**: Confirm the parked sedan, workbench, storage shelves, washer, and dryer appear with no missing-model warnings in DevTools Console (and collider alignment matches via F3/`\`` debug boxes).
- [ ] **Low vs High graphics at 3 fixed spots**: Open the debug panel (`` ` `` or `F3`) at Foyer looking North, Hallway Center looking West, and Garage looking South to Laundry. Record `Lights` (`2/5` on Low vs `5/5` on High), `roomsVisible` (`5/12`, `9/12`, `3/12`), texture sharpness (`256 px` vs `1024 px`), and confirm shadows turn off on Low.
- [ ] **Full House objective chain**: Collect 2 Batteries → power **Porch Keypad** (`foyer`) → flip **Backup Breaker** (`garage`) → collect **Front Door Key** → unlock & open **Front Porch Door** → escape into the Front Porch exit zone.
- [ ] **Apartment regression check**: Start an **Apartment** match after the `sharedMapBuilder.ts` refactor and confirm rooms, props, doors, hiding spots, light pools, and room culling look and behave identically.

---

## Manual Test Checklist — Forest Map (`forest`, Milestone 8b)

Run `npm run dev` on `http://localhost:5173`, create a **Forest** (`Blackpine Clearing`) match, and check the following:

- [ ] **Moonlight, exponential fog & flashlight**: Confirm visibility feels like ~25–35 m in dark blue exponential fog, the flashlight (`F`) is essential in dark woods, and shadows render for the flashlight + closest point light on **High** with zero shadows on **Low**.
- [ ] **Instanced trees, wind sway & LOD**: Walk along the dirt trail loop and west dark woods. Confirm pine trees, bare dead trees, and dense bushes gently sway in the wind, swap cleanly from LOD0 near to LOD1 far, and spawn **no** missing-model console warnings.
- [ ] **Campfire flicker & sparks**: Visit the **Campsite** (`east-south-east`) and confirm the campfire light flickers continuously with rising orange spark particles.
- [ ] **Visual terrain & flat collision**: Confirm gentle height bumps appear in the woods while trails, clearing, shack, ruins, campsite, and dock stay flat with smooth movement. Confirm the pond basin blocks walking without cutting off sounds or distant sightlines.
- [ ] **All 5 hiding spot types & peek overlays**: Test entering/exiting (`E`) at **Fern Thicket** (`bush`), **Hollow Log** (`hollow_log`), **Ranger Shack Closet** (`closet`), **Campsite Tent** (`tent`), and **Campsite Dumpster** (`dumpster`). Confirm distinct 3D models and matching peek masks (curved log rim, tent flap slit, slats, bush vignette).
- [ ] **Footstep surfaces & ambience**: Walk across grass (clearing/woods), dirt trail loop, wooden shack floor / pond dock, and stone ruins; confirm distinct footstep sounds and ambience (wind, crickets, owl, distant branch snaps, slightly muffled inside the shack).
- [ ] **Low vs High chunk culling at 3 fixed spots**: Open the debug panel (`` ` `` or `F3`) at Starting Clearing, Dense Woods West, and Ranger Shack Interior. Confirm `Lights` drops from `5/5` (High) to `2/5` (Low), `roomsVisible` (chunks `/16`) drops on Low, and grass tufts hide on Low.
- [ ] **Objective chain & door debounce**: Collect 2 Fuses → start **Shack Generator** → release **Gate Winch** → collect **Trail Gate Key** → press `E` twice rapidly at **Perimeter Trail Gate** and confirm it stays open (1 s unlock debounce) → escape via the exit zone.

---

## Manual Test Checklist — Office Map (`office`, Milestone 8c)

Run `npm run dev` on `http://localhost:5173`, create an **Office** (`Northbridge Suite 4F`) match, and check the following:

- [ ] **Zones, glass walls & sightlines**: Walk from Lobby through the open-plan cubicle maze into **Meeting Room A**, **Manager Office 1↔2**, **Meeting Room B**, **Break Room**, **Supply Closet**, **Server Room** (two doors), **Restrooms**, **Copier/Print Room**, and **Service Elevator** alcove. Confirm you can see Granny through Meeting Room / Manager glass walls while sounds remain muffled behind them.
- [ ] **Cubicle partitions & desks**: Confirm you can see over desks while `1.5 m` cubicle partitions block line of sight and attenuate sound lightly (so footsteps remain audible nearby). Check the back stairwell door is visibly locked and marked as decorative/emergency exit.
- [ ] **Fluorescent flicker, exit signs & server room accents**: Confirm buzzing fluorescents flicker (with some dead tubes), 3 glowing `EXIT` signs are visible, server racks display LED strips, and the server room point light pulses red/blue. Check max `5` dynamic lights on **High**.
- [ ] **All 6 hiding spots & peek overlays**: Enter/exit (`E`) at **Cubicle Desk** (`desk`), **Supply Closet** (`closet`), **Server Rack Cage** (`server_cage`), **Copier Supply Cabinet** (`cabinet`), **Break Room Locker** (`locker`), and **Restroom Stall** (`restroom_stall`). Confirm distinct 3D models and matching limited-visibility peek overlays.
- [ ] **Footstep surfaces & office ambience**: Walk across carpet (cubicles/offices), scuffed linoleum tile (lobby/break room/restrooms/copier), and raised metal floor (server room); confirm distinct footstep sounds (hollow metallic step in server room) and ambience layers (HVAC hum, fluorescent buzz, distant printer feed, faint elevator chime).
- [ ] **Low vs High graphics at 3 fixed spots**: Open the debug panel (`` ` `` or `F3`) at **Lobby (E)**, **Cubicles Center (E)**, and **Server Room (NE)**. Confirm `Lights` drops from `5/5` (High) to `2/5` (Low), `zonesVisible` reports `/15` (rooms + `2×2` open-plan chunks), texture resolution drops (`1024 px` → `256 px`), and draw calls stay well under `150`.
- [ ] **Full Office objective chain & debounce**: Collect 2 Backup Batteries → power **Server Terminal** (`server room`) → override **Security Console** (`manager/NW`) → collect **Elevator Keycard** (check keycard visual model) → press `E` twice rapidly at **Service Elevator Door** to confirm the 1 s unlock debounce keeps it open → escape via the Service Elevator alcove.
- [ ] **No missing-model warnings**: Open DevTools Console and confirm zero missing-model warnings for all 67 `.glb` assets (including `item_keycard` and the new office props/hiding spots).

---

## Manual Test Checklist — Map Selection, Onboarding & Match Flow (Milestone 9)

Run `npm run dev` on `http://localhost:5173` and test with two (or three) browser tabs:

- [ ] **Map preview cards (Create Room & Lobby)**: Verify all 4 map cards show name, theme tag, size (`26 × 18 m`, `38 × 26 m`, `80 × 80 m`, `50 × 36 m`), difficulty badge (`Easy` / `Normal` / `Hard`), and recommended player count.
- [ ] **Fixed / Random / Map Vote modes**:
  - In **Fixed**, confirm only the host can switch the chosen map in the lobby and all tabs see the update.
  - In **Random**, confirm all tabs show `"Random on start"` and the chosen map is revealed during the pre-match countdown.
  - In **Vote**, vote from multiple tabs and confirm live vote counts update, ties break randomly on start, and disconnecting a voter clears their vote.
- [ ] **Lobby-only text chat**: Send messages in the lobby from both tabs. Confirm HTML tags are stripped (`<b>hi</b>`), placeholder profanity (`badword`) is masked, rapid spam triggers a rate-limit toast, and sending chat does not work outside the lobby. Confirm typing stays focused when another player sends a message.
- [ ] **How to Play & First-Run Hint**: Open **How to Play** from the main menu, room lobby, and mid-match Pause menu (`P`). On a fresh browser profile (or after clearing `granny_escape_first_run_dismissed` in `localStorage`), confirm the dismissible first-run hint banner appears on entering Match 1 and stays dismissed on Match 2.
- [ ] **Pre-match countdown & Role Reveal**: Start a match and confirm the 3-second countdown displays the **chosen map name/theme/size** and bold role reveal (**"YOU ARE GRANNY"** vs **"SURVIVE"**), while inputs stay locked until `playing` starts.
- [ ] **Contextual HUD hints & Pause menu**: Confirm subtle contextual hints appear (e.g., crouch/flashlight/sprint/noise maker) and pressing `P` (or clicking **Pause (P)**) opens the Pause/Settings menu mid-match **without freezing the server**.
- [ ] **Spectator objective HUD & follow cam**: Become eliminated or escape; confirm the top-left **OBJECTIVE** tracker stays visible, `Q`/`E` (or **Prev/Next**) cycles alive survivors first (with `(survivor)` / `(granny)` role tag), and camera clamps cleanly against walls.
- [ ] **Post-match stats & Rematch rotation**: Finish a match and confirm the post-match stats table displays **Role, Status, Survived, Items, Caught, Escapes** for every player. In **Player Granny** mode, click **Rematch** as host and verify a new match begins immediately in the same room with **Granny rotated to a different player** and per-match stats reset. Confirm **Return to Lobby** and **Leave Room** work cleanly.
- [ ] **Loading screen tips**: Clear cache/reload and enter a match to confirm the asset loading bar displays a gameplay **TIP** while loading.

---

## Manual Phone Checklist (Milestone 10 — Mobile-First)

Open the production build (or HTTPS tunnel/deployed URL — HTTPS is required for Service Worker, PWA install, and `screen.orientation`) on a real iOS Safari and Android Chrome phone:

- [ ] **Landscape prompt & fullscreen**: Load the menu in portrait (confirm menu scrolls/taps cleanly with `>= 44 px` controls). Start a **Solo Practice** match in portrait and verify the **"Rotate to Landscape"** overlay appears; rotate sideways to confirm it dismisses and the **Fullscreen** button (`⛶`) toggles fullscreen without breaking layout or notch safe areas (`viewport-fit=cover`).
- [ ] **No browser interference during play**: Drag on the left joystick and right look zone; verify zero pinch-zoom, double-tap zoom, text selection, pull-to-refresh, or scroll bounce, and `dvh` sizing keeps HUD anchored inside visible bounds.
- [ ] **Virtual joystick & right-side look feel**: Confirm simultaneous multi-touch (move forward + drag look + tap button) feels smooth, deadzone prevents drift, releasing snaps back cleanly, and **Touch Look Sensitivity** in Settings adjusts turning speed noticeably.
- [ ] **All survivor touch buttons**: Test **Sprint** (toggle on/off, moving backward disables sprint), **Crouch** (toggle on/off, mutually exclusive with Sprint), **USE** (context-aware label updates to match `E` prompt; tap picks up/opens/hides and **hold** disarms traps/revives), **Light** (flashlight toggle), **Drop**, and **Throw** (noise maker disabled when none carried). Confirm **Touch Button Size** (`Small`/`Medium`/`Large`) and **Left-Handed Touch Layout** (`Mirrored`) persist across reloads.
- [ ] **All Player Granny touch buttons**: Start a Player Granny match on phone and confirm **ATTACK**, **Door**, **Scent**, **Lunge**, **Trap** (shows charges `X/2`), and **Lock** render with SVG cooldown rings and remain easy to reach with one thumb.
- [ ] **Haptics**: On Android Chrome, confirm gentle vibration fires on **interact**, stronger pulse on **caught**, and double-pulse on **trap**. Toggle **Haptic Feedback (Vibrate)** off in Settings and verify vibrations stop. (iOS Safari does not expose `navigator.vibrate`, so verify no errors occur.)
- [ ] **Auto quality preset & FPS on each map**: Clear `localStorage`, load on a phone, and confirm Settings → **Graphics Quality** defaults to **Mobile** (adaptive render scale `0.75×`, `dpr <= 1.5`, `256 px` textures, max `2` dynamic lights, no shadows, reduced vegetation). Enable **Show FPS Counter** and test **Apartment**, **House**, **Forest**, and **Office**; test **30 FPS Cap (Battery Saver)** and verify frame pacing drops smoothly to ~30 fps and adaptive scale steps down when throttled.
- [ ] **Lock-screen / app-switch reconnect**:
  - Switch apps or lock the screen for **~5–10 s** during a multiplayer match, then return. Verify local rendering paused while backgrounded, your survivor stayed in place and was not kicked, and your seat/role/position restore automatically.
  - Repeat and stay away **> 30 s**. On return, confirm a clear expiry message appears (**"Away too long..."**) rather than spinning indefinitely.
  - Toggle **Wi-Fi → Mobile Data** mid-match and confirm reconnection completes automatically within the 30 s window.
- [ ] **Add to Home Screen (PWA)**: On Android Chrome ("Install app" / "Add to Home Screen") and iOS Safari (Share → "Add to Home Screen"), launch from the home-screen icon and confirm standalone full-screen mode, dark theme color (`#110f0e`), valid icon (`192`/`512`), and cached static shell (verify offline reload shows the shell while never caching `/api/` or WebSocket traffic).
- [ ] **Audio on iOS & Android**: Tap once on the menu (**first touch**) and confirm Web Audio unlocks (`AudioContext` running) with lobby/match sounds, footsteps, and ambience audible on both **iOS Safari** (check silent switch off) and **Android Chrome**. Hide the tab/lock the phone and verify audio suspends cleanly and resumes on return.
- [ ] **On-screen keyboard in lobby chat**: Open a room lobby in portrait and landscape, tap the chat input, and verify the input stays visible above the software keyboard (`visualViewport` `--app-vh` adjustment), font size `16 px` prevents iOS auto-zoom, and **Send** works without trapping focus.
- [ ] **Solo Practice flow**: From the main menu, pick a map card and difficulty (`Easy`/`Normal`/`Hard`), tap **Practice (Solo)**, confirm instant 1-player start vs AI Granny with no ready step, confirm escape/loss ends cleanly, and verify `/matches` excludes solo runs.
