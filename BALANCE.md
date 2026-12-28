# Balance Knobs Reference

Every tunable gameplay, AI, horror-feedback, audio, match-flow, and per-map balance constant in one place. All shared runtime defaults live in [`shared/src/constants.ts`](file:///home/antigravity/shared/src/constants.ts), [`shared/src/matchSettings.ts`](file:///home/antigravity/shared/src/matchSettings.ts), [`shared/src/matchFlow.ts`](file:///home/antigravity/shared/src/matchFlow.ts), [`shared/src/audioLogic.ts`](file:///home/antigravity/shared/src/audioLogic.ts), and per-map files under `shared/src/maps/`.

> **Tip:** After editing any value in `shared/`, run `npm run build --workspace=@escape/shared` (or keep `npm run dev` running), then re-run `npm test` and `npm run test:live`.

---

## 1. Movement, Stamina, Lives & Combat

| Constant | File | Current Value | What Raising It Does |
| --- | --- | --- | --- |
| `SURVIVOR_WALK_SPEED` | `shared/src/constants.ts` | `4.2` m/s | Faster quiet exploration and base survivor escape speed (`ROLE_RULES.survivor.moveSpeed`). |
| `SURVIVOR_SPRINT_SPEED` | `shared/src/constants.ts` | `5.5` m/s | Larger speed gap over AI chase speed (`4.75`), making escapes easier. |
| `SURVIVOR_CROUCH_SPEED` | `shared/src/constants.ts` | `2.2` m/s | Faster silent movement while crouched. |
| `SURVIVOR_CROUCH_EYE_HEIGHT` | `shared/src/constants.ts` | `0.96` m | Higher camera when crouched (sees over slightly taller cover). |
| `SURVIVOR_CROUCH_HEIGHT_SCALE` | `shared/src/constants.ts` | `0.62` | Taller crouched collider/visual height ratio. |
| `SURVIVOR_MAX_STAMINA` | `shared/src/constants.ts` | `100` | Longer uninterrupted sprints before exhaustion. |
| `STAMINA_DRAIN_PER_SEC` | `shared/src/constants.ts` | `28` /s | Shorter sprints (~3.6 s continuous sprint at default). |
| `STAMINA_REGEN_PER_SEC` | `shared/src/constants.ts` | `18` /s | Faster recovery between sprints. |
| `STAMINA_EXHAUST_DELAY_SEC` | `shared/src/constants.ts` | `0.9` s | Longer pause before stamina starts refilling after hitting 0. |
| `STAMINA_MIN_TO_RESUME_SPRINT` | `shared/src/constants.ts` | `15` | Requires more recovered stamina before sprinting again. |
| `SURVIVOR_STARTING_LIVES` | `shared/src/constants.ts` | `3` | More catches allowed before entering downed/eliminated (overridden by match settings preset). |
| `SURVIVOR_CAUGHT_STUN_MS` | `shared/src/constants.ts` | `1600` ms | Longer screen-lock stun after a catch before respawn. |
| `SURVIVOR_RESPAWN_INVULN_MS` | `shared/src/constants.ts` | `2200` ms | Longer spawn protection window after respawning. |
| `ROLE_RULES.granny.moveSpeed` | `shared/src/constants.ts` | `3.35` m/s | Faster Player Granny walking speed (scaled by `grannySpeedMultiplier`). |
| `ROLE_RULES.granny.hearingRadius` | `shared/src/constants.ts` | `12.0` m | Base hearing distance scaled by noise loudness (overridden by match settings `hearingRadius`). |
| `ROLE_RULES.granny.attackRange` | `shared/src/constants.ts` | `1.65` m | More forgiving melee catch reach for both AI and Player Granny. |
| `ROLE_RULES.granny.attackCooldownMs` | `shared/src/constants.ts` | `1800` ms | Longer delay between consecutive attacks. |
| `ROLE_RULES.survivor.dimensions.radius` | `shared/src/constants.ts` | `0.36` m | Wider survivor capsule (tighter clearance in narrow aisles). |
| `ROLE_RULES.granny.dimensions.radius` | `shared/src/constants.ts` | `0.42` m | Wider Granny capsule and nav-grid inflation padding. |

---

## 2. Granny AI State Machine

| Constant | File | Current Value | What Raising It Does |
| --- | --- | --- | --- |
| `GRANNY_AI_CONFIG.viewAngleDeg` | `shared/src/constants.ts` | `100`° | Wider peripheral vision cone for spotting survivors. |
| `GRANNY_AI_CONFIG.viewRange` | `shared/src/constants.ts` | `12.0` m | Spots unlit survivors from farther away (flashlight adds bonus on top). |
| `GRANNY_AI_CONFIG.patrolSpeed` | `shared/src/constants.ts` | `2.65` m/s | Covers patrol loops faster, increasing map pressure. |
| `GRANNY_AI_CONFIG.investigateSpeed` | `shared/src/constants.ts` | `3.35` m/s | Arrives at noise sources faster. |
| `GRANNY_AI_CONFIG.searchSpeed` | `shared/src/constants.ts` | `3.0` m/s | Sweeps nearby search points faster after losing sight. |
| `GRANNY_AI_CONFIG.chaseSpeed` | `shared/src/constants.ts` | `4.75` m/s | Tighter chases; above `5.5` m/s survivors can no longer outrun Granny by sprinting. |
| `GRANNY_AI_CONFIG.turnSpeedRad` | `shared/src/constants.ts` | `4.2` rad/s | Snappier turning toward targets and doorways. |
| `GRANNY_AI_CONFIG.waypointReachRadius` | `shared/src/constants.ts` | `0.65` m | Advances waypoints sooner with looser corner cutting. |
| `GRANNY_AI_CONFIG.waypointPauseSec` | `shared/src/constants.ts` | `1.0` s | Longer pause at each patrol waypoint (easier to sneak past). |
| `GRANNY_AI_CONFIG.investigateDurationSec` | `shared/src/constants.ts` | `3.0` s | Lingers longer inspecting a noise source before resuming patrol. |
| `GRANNY_AI_CONFIG.searchDurationSec` | `shared/src/constants.ts` | `8.0` s | Searches longer after losing sight (and gives more time to trigger Scent Pulse). |
| `GRANNY_AI_CONFIG.searchSweepRadius` | `shared/src/constants.ts` | `5.5` m | Sweeps a wider area around the last known position. |
| `GRANNY_AI_CONFIG.loseSightGraceSec` | `shared/src/constants.ts` | `0.35` s | Retains target lock longer after LOS breaks around corners. |
| `GRANNY_AI_CONFIG.repathIntervalSec` | `shared/src/constants.ts` | `0.25` s | Less frequent A* recalculation (lower CPU, slightly slower reaction to jukes). |
| `GRANNY_AI_CONFIG.attackFacingDotMin` | `shared/src/constants.ts` | `0.25` | Requires Granny to face closer to center before landing an attack. |

---

## 3. Noise & Sound Occlusion

| Constant | File | Current Value | What Raising It Does |
| --- | --- | --- | --- |
| `NOISE_LOUDNESS.walk` | `shared/src/constants.ts` | `0.55` | Normal walking is audible from farther away (`hearingRadius * 0.55`). |
| `NOISE_LOUDNESS.sprint` | `shared/src/constants.ts` | `1.35` | Sprinting alerts Granny from farther away. |
| `NOISE_LOUDNESS.drop_item` | `shared/src/constants.ts` | `1.85` | Dropping items attracts Granny across more of the map. |
| `NOISE_LOUDNESS.door_toggle` | `shared/src/constants.ts` | `0.65` | Quietly opening/closing doors alerts Granny from farther away. |
| `NOISE_LOUDNESS.door_slam` | `shared/src/constants.ts` | `1.5` | Slamming a door carries farther. |
| `NOISE_LOUDNESS.trap_trigger` | `shared/src/constants.ts` | `1.75` | Bear trap snaps draw Granny from farther away. |
| `NOISE_LOUDNESS.trap_disarm` | `shared/src/constants.ts` | `0.55` | Disarming a trap becomes riskier to do nearby. |
| `NOISE_LOUDNESS.noise_maker` | `shared/src/constants.ts` | `1.55` | Thrown distractions pull Granny from farther away. |
| `NOISE_WALL_ATTENUATION_PER_WALL` | `shared/src/constants.ts` | `0.25` | Each wall reduces perceived noise more strongly (safer behind walls). |
| `NOISE_MIN_WALL_FACTOR` | `shared/src/constants.ts` | `0.2` | Raises minimum sound bleed-through even behind many walls. |
| `NOISE_CHASE_LOUDNESS_THRESHOLD` | `shared/src/constants.ts` | `1.6` | Makes it harder for loud noises to jump AI straight to `chase` (vs `investigate`). |
| `NOISE_VISUAL_TTL_MS` | `shared/src/constants.ts` | `2200` ms | Keeps F3 debug noise rings visible longer. |
| `DROP_ITEM_COOLDOWN_MS` | `shared/src/constants.ts` | `800` ms | Prevents spamming the drop-noise button. |
| `computeOcclusionAndAttenuation` `maxDistance` | `shared/src/audioLogic.ts` | `30` m | Client positional audio stays audible farther away. |
| `WALL_OCCLUSION_MIN_HEIGHT` | `shared/src/constants.ts` | `1.5` m | Taller objects are ignored by sight/sound raycasts unless flagged explicitly. |

---

## 4. Interaction, Doors & Hiding

| Constant | File | Current Value | What Raising It Does |
| --- | --- | --- | --- |
| `INTERACT_RANGE` | `shared/src/constants.ts` | `2.25` m | Allows picking up items, operating stations, and toggling doors from farther away. |
| `DOOR_UNLOCK_DEBOUNCE_MS` | `shared/src/constants.ts` | `1000` ms | Longer guard against accidentally re-closing a door right after unlocking it. |
| `MAX_INVENTORY_SIZE` | `shared/src/constants.ts` | `2` | Survivors can carry more items simultaneously (e.g., 2 fuses + key). |
| `GRANNY_DOOR_OPEN_RANGE` | `shared/src/constants.ts` | `1.65` m | AI Granny triggers opening closed doors from farther away. |
| `GRANNY_DOOR_OPEN_DELAY_SEC` | `shared/src/constants.ts` | `0.75` s | Longer pause before AI Granny pushes through a closed door (helps survivors kite). |
| `HIDE_REVEAL_RANGE` | `shared/src/constants.ts` | `1.5` m | Granny can inspect/reveal hiding spots from farther away. |
| `HIDE_REVEAL_FACING_DOT_MIN` | `shared/src/constants.ts` | `0.8` | Requires Granny to stare more directly into a hiding spot to reveal. |
| `HIDE_REVEAL_DURATION_SEC` | `shared/src/constants.ts` | `2.0` s | Gives hiding survivors more leeway before being dragged out. |
| `EXIT_TRIGGER_RADIUS` | `shared/src/constants.ts` | `1.45` m | Default escape-zone trigger radius fallback. |

---

## 5. Granny Abilities & AI Ability Rules

| Constant | File | Current Value | What Raising It Does |
| --- | --- | --- | --- |
| `GRANNY_ABILITIES.scentPulse.durationMs` | `shared/src/constants.ts` | `3000` ms | Reveals nearest unhidden survivor direction longer. |
| `GRANNY_ABILITIES.scentPulse.cooldownMs` | `shared/src/constants.ts` | `25000` ms | Less frequent Scent Pulse intel. |
| `GRANNY_ABILITIES.scentPulse.fuzzyOffsetRadius` | `shared/src/constants.ts` | `2.2` m | Less precise reveal indicator (easier for survivors to juke). |
| `GRANNY_ABILITIES.lunge.speedBoostMultiplier` | `shared/src/constants.ts` | `1.4`× | Stronger speed burst during Lunge. |
| `GRANNY_ABILITIES.lunge.boostDurationMs` | `shared/src/constants.ts` | `1200` ms | Longer burst window. |
| `GRANNY_ABILITIES.lunge.slowMultiplier` | `shared/src/constants.ts` | `0.65`× | Less punishing recovery slowdown after Lunge. |
| `GRANNY_ABILITIES.lunge.slowDurationMs` | `shared/src/constants.ts` | `1500` ms | Longer post-Lunge recovery penalty. |
| `GRANNY_ABILITIES.lunge.cooldownMs` | `shared/src/constants.ts` | `20000` ms | Less frequent Lunges. |
| `GRANNY_ABILITIES.bearTrap.maxActive` | `shared/src/constants.ts` | `2` | Allows more active Bear Traps on the map simultaneously. |
| `GRANNY_ABILITIES.bearTrap.cooldownMs` | `shared/src/constants.ts` | `15000` ms | Slower trap charge regeneration. |
| `GRANNY_ABILITIES.bearTrap.triggerRadius` | `shared/src/constants.ts` | `0.72` m | Wider hitbox for triggering traps. |
| `GRANNY_ABILITIES.bearTrap.survivorRootMs` | `shared/src/constants.ts` | `3000` ms | Roots trapped survivors longer. |
| `GRANNY_ABILITIES.bearTrap.grannyStunMs` | `shared/src/constants.ts` | `2000` ms | Longer stun when Granny is lured into her own armed trap. |
| `GRANNY_ABILITIES.bearTrap.grannyArmDelayMs` | `shared/src/constants.ts` | `2500` ms | Longer safe grace period after placing before Granny can self-trigger. |
| `GRANNY_ABILITIES.bearTrap.grannyArmClearDist` | `shared/src/constants.ts` | `1.25` m | Granny must step farther away before the trap arms against her. |
| `GRANNY_ABILITIES.bearTrap.survivorVisibleRange` | `shared/src/constants.ts` | `3.0` m | Survivors can spot armed traps from farther away. |
| `GRANNY_ABILITIES.bearTrap.disarmHoldSec` | `shared/src/constants.ts` | `2.0` s | Takes longer to disarm a trap. |
| `GRANNY_ABILITIES.bearTrap.minPlaceSpacing` | `shared/src/constants.ts` | `2.2` m | Forces traps to be spread farther apart. |
| `GRANNY_ABILITIES.doorLock.durationMs` | `shared/src/constants.ts` | `10000` ms | Keeps a closed door sealed against survivors longer. |
| `GRANNY_ABILITIES.doorLock.cooldownMs` | `shared/src/constants.ts` | `30000` ms | Less frequent Door Lock casts. |
| `GRANNY_AI_ABILITY_RULES.lungeMinDist` | `shared/src/constants.ts` | `2.6` m | AI avoids Lunging when already almost in attack range. |
| `GRANNY_AI_ABILITY_RULES.lungeMaxDist` | `shared/src/constants.ts` | `11.0` m | AI Lunges from farther out during `chase`. |
| `GRANNY_AI_ABILITY_RULES.trapNearTargetDist` | `shared/src/constants.ts` | `2.4` m | AI places traps from farther away from doors/hiding spots during `patrol`. |
| `GRANNY_AI_ABILITY_RULES.scentSearchElapsedSec` | `shared/src/constants.ts` | `4.0` s | AI waits longer in `search` before casting Scent Pulse. |

---

## 6. Survivor Counterplay & Rate Limits

| Constant | File | Current Value | What Raising It Does |
| --- | --- | --- | --- |
| `SURVIVOR_COUNTERPLAY.noiseMakerThrowRange` | `shared/src/constants.ts` | `10.0` m | Throws distractions farther from the survivor. |
| `SURVIVOR_COUNTERPLAY.noiseMakerDelayMs` | `shared/src/constants.ts` | `1000` ms | Longer fuse before the Noise Maker pops. |
| `SURVIVOR_COUNTERPLAY.noiseMakerCooldownMs` | `shared/src/constants.ts` | `1500` ms | Longer cooldown between throws. |
| `SURVIVOR_COUNTERPLAY.downedDurationMs` | `shared/src/constants.ts` | `20000` ms | Longer bleed-out window for co-op revives. |
| `SURVIVOR_COUNTERPLAY.reviveHoldSec` | `shared/src/constants.ts` | `4.0` s | Takes longer for a teammate to revive a downed survivor. |
| `SURVIVOR_COUNTERPLAY.reviveRange` | `shared/src/constants.ts` | `2.2` m | Teammate can revive from farther away. |
| `SURVIVOR_COUNTERPLAY.reviveLivesGranted` | `shared/src/constants.ts` | `1` | Grants more lives upon revival. |
| `SURVIVOR_COUNTERPLAY.interactRateLimitMs` | `shared/src/constants.ts` | `150` ms | Throttles repeated interact spam more strictly. |
| `SURVIVOR_COUNTERPLAY.abilityRateLimitMs` | `shared/src/constants.ts` | `200` ms | Throttles repeated ability packets more strictly. |

---

## 7. Flashlight, Fear Feedback & Audio Cues

| Constant | File | Current Value | What Raising It Does |
| --- | --- | --- | --- |
| `FLASHLIGHT_MAX_BATTERY` | `shared/src/constants.ts` | `100` | Larger battery meter ceiling. |
| `FLASHLIGHT_DRAIN_PER_SEC` | `shared/src/constants.ts` | `5.5` /s | Faster battery drain (~18 s continuous light at Normal). |
| `FLASHLIGHT_RECHARGE_PER_SEC` | `shared/src/constants.ts` | `3.2` /s | Faster passive recharge when turned off. |
| `FLASHLIGHT_BATTERY_PICKUP_REFILL` | `shared/src/constants.ts` | `65` | Flashlight Cell refills more battery (capped at max). |
| `FLASHLIGHT_MIN_TO_TURN_ON` | `shared/src/constants.ts` | `4` | Requires more charge before toggling back on after empty. |
| `FLASHLIGHT_VISIBILITY_RANGE_BONUS` | `shared/src/constants.ts` | `6.5` m | Increases risk of leaving flashlight on (adds to Granny's `viewRange`). |
| `FLASHLIGHT_LOW_FLICKER_THRESHOLD` | `shared/src/constants.ts` | `18` | Starts warning flicker earlier as battery runs low. |
| `LIGHT_FLICKER_DISTANCE` | `shared/src/constants.ts` | `12.0` m | Room lights flicker when Granny is farther away. |
| `MUSIC_TENSION_DISTANCE` | `shared/src/constants.ts` | `15.0` m | Tension music layer fades in earlier. |
| `HEARTBEAT_START_DISTANCE` | `shared/src/constants.ts` | `20.0` m | Heartbeat audio cue begins farther from Granny. |
| `JUMP_SCARE_DURATION_MS` | `shared/src/constants.ts` | `1000` ms | Longer camera snap/flash sequence on catch. |
| `GRANNY_CUE_INTERVAL_MIN_SEC` / `MAX_SEC` | `shared/src/constants.ts` | `8.0` / `15.0` s | Longer silence between Granny's ambient mutter/hum cues. |
| `CHASE_CAMERA_FOV_BOOST` | `shared/src/constants.ts` | `8`° | Stronger FOV kick during chase (on top of `BASE_CAMERA_FOV = 72`). |
| `GRANNY_PLAYER_AMBIENT_BOOST` | `shared/src/constants.ts` | `0.55` | Gives Player Granny brighter night vision relative to survivors. |
| `FOOTSTEP_INTERVAL_WALK_SEC` | `shared/src/constants.ts` | `0.55` s | Less frequent walking footstep audio. |
| `FOOTSTEP_INTERVAL_SPRINT_SEC` | `shared/src/constants.ts` | `0.34` s | Less frequent sprinting footstep audio. |
| `FOOTSTEP_INTERVAL_CROUCH_SEC` | `shared/src/constants.ts` | `0.72` s | Less frequent crouched footstep audio. |
| `FOOTSTEP_INTERVAL_GRANNY_SEC` | `shared/src/constants.ts` | `0.72` s | Slower base footstep cadence for Granny (scaled by current speed). |

---

## 8. Match Flow & Difficulty Presets

Defined in [`shared/src/matchSettings.ts`](file:///home/antigravity/shared/src/matchSettings.ts) and [`shared/src/matchFlow.ts`](file:///home/antigravity/shared/src/matchFlow.ts):

| Setting | Easy | Normal | Hard | Custom Limits (`MATCH_SETTINGS_LIMITS`) |
| --- | --- | --- | --- | --- |
| `grannySpeedMultiplier` | `0.85` | `1.0` | `1.18` | `0.7` – `1.4` |
| `hearingRadius` (m) | `9` | `12` | `15` | `6` – `20` |
| `survivorLives` | `4` | `3` | `2` | `1` – `5` (integer) |
| `objectiveItemCount` | `2` | `2` | `3` | `1` – `4` (integer) |
| `abilitiesEnabled.scentPulse` | `true` | `true` | `true` | boolean |
| `abilitiesEnabled.lunge` | `true` | `true` | `true` | boolean |
| `abilitiesEnabled.bearTrap` | `false` | `true` | `true` | boolean |
| `abilitiesEnabled.doorLock` | `false` | `true` | `true` | boolean |
| `flashlightDrainMultiplier` | `0.6` | `1.0` | `1.5` | `0.25` – `2.5` |
| `matchTimerSec` | `0` (off) | `0` (off) | `0` (off) | `0` or `10` – `1800` s |

Other flow constants in `shared/src/matchFlow.ts`:
- `PREMATCH_COUNTDOWN_SEC = 3` (role reveal countdown before `playing`).
- `LOBBY_CHAT_MAX_LENGTH = 160`, `LOBBY_CHAT_RATE_MAX = 5`, `LOBBY_CHAT_RATE_WINDOW_MS = 4000`.

---

## 9. Navigation & Netcode Performance Constants

| Constant | File | Current Value | What Raising It Does |
| --- | --- | --- | --- |
| `NETWORK_TICK_RATE_HZ` | `shared/src/constants.ts` | `20` Hz | Finer physics/snapshot resolution at higher CPU & bandwidth cost. |
| `INTERPOLATION_DELAY_MS` | `shared/src/constants.ts` | `110` ms | Smoother remote entities under jitter, higher visual latency. |
| `RECONNECT_GRACE_SEC` | `shared/src/constants.ts` | `30` s | Holds dropped players' seats/roles longer before removal. |
| `NAV_CELL_SIZE` | `shared/src/constants.ts` | `0.5` m | Coarser nav grid (faster A*, less tight doorway precision). |
| `COARSE_NAV_CELL_SIZE` | `shared/src/constants.ts` | `1.0` m | Coarser long-distance grid for large maps (`forest`). |
| `COARSE_NAV_MIN_DIST` | `shared/src/constants.ts` | `28.0` m | Switches to coarse A* only at longer path distances. |
| `ASTAR_MAX_EXPANDED_NODES` | `shared/src/constants.ts` | `5500` | Lets A* explore harder mazes before falling back (higher worst-case CPU). |
| `FOREST_CHUNK_SIZE` | `shared/src/constants.ts` | `20` m | Larger distance-culled terrain/tree chunks (fewer chunks, more tris per chunk). |

---

## 10. Per-Map Overrides & Acoustics

There are **no** per-map `hearingRadius` or `viewRange` numeric overrides — all maps inherit `ROLE_RULES.granny.hearingRadius` and `GRANNY_AI_CONFIG.viewRange`. Instead, per-map balance comes from layout dimensions, item pools, lighting/fog visibility, and per-collider acoustic/sight flags:

| Map (`shared/src/maps/`) | Size (m) | Fog & Visibility | Dynamic Lights (`High`) | Item Pool (beyond 2 obj + 1 key + 1 noise maker) | Special Collider / Acoustic Overrides |
| --- | --- | --- | --- | --- | --- |
| **Apartment** (`apartment.ts`) | `30 × 22` | Linear `3.5`–`21` m (`0x090a0e`), ambient `0.14` | `5` point lights | `2` fuses, `2` cells | Standard walls (`blocksSound: true`, full `1.0` attenuation). Tight hallways (`carpet`/`concrete`). |
| **House** (`house.ts`) | `36 × 28` | Linear `4.5`–`25` m (`0x0b0807`), ambient `0.14` | `5` point lights | `2` batteries, `2` cells | Standard walls (`blocksSound: true`). Two interior loops + garage wing (`wood`/`carpet`/`concrete`). |
| **Forest** (`forest.ts`) | `80 × 80` | Exponential `0.068` (`0x060b12`), moonlight `0.38`, ambient `0.14` | `5` point lights | `2` fuses, `3` cells | **Tree trunks (`0.5 m` AABBs)**: `blocksSound: false`, `blocksSight: true` (do not deafen Granny). **Sight bushes**: `collidable: false`, `blocksSound: false`, `blocksSight: true`. **Perimeter fence, shack & ruins walls**: `blocksSound: true`. **Pond & campfire**: `blocksSound: false`, `blocksSight: false`. |
| **Office** (`office.ts`) | `50 × 36` | Exponential `0.046` (`0x080c10`), ambient `0.14` | `5` point lights | `2` batteries, `3` cells | **Cubicle partitions (`1.5 m`)**: `blocksSight: true`, `blocksSound: true`, **`soundAttenuation: 0.3`** (open acoustics). **Glass walls**: **`blocksSight: false`**, `blocksSound: true`, **`soundAttenuation: 0.85`** (see-through, mostly soundproof). **Desks & tables**: `blocksSight: false`, `blocksSound: false`. |
