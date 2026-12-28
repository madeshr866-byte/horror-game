import type { EntityRole, NoiseSource, RoleRules } from './types.js';

export const PROTOCOL_VERSION = '1.0.0';

export const NETWORK_TICK_RATE_HZ = 20;
export const SIMULATION_STEP_MS = 1000 / NETWORK_TICK_RATE_HZ;
export const SNAPSHOT_PATCH_RATE_MS = 1000 / NETWORK_TICK_RATE_HZ;
export const MAX_SIMULATION_DT_SEC = 0.1;
export const TICK_BUDGET_MS = 50;

export const CLIENT_INPUT_SEND_RATE_HZ = 20;
export const INTERPOLATION_DELAY_MS = 110;
export const MAX_SNAPSHOT_BUFFER_SIZE = 32;
export const RECONNECT_GRACE_SEC = 30;
export const MAX_MALFORMED_MESSAGES = 10;

export const ROOM_NAME = 'escape_room';
export const DEFAULT_SERVER_PORT = 2567;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS_HARD_LIMIT = 6;
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const MAX_PLAYER_NAME_LENGTH = 20;
export const MAX_PITCH_RADIANS = Math.PI * 0.44;
export const MOUSE_SENSITIVITY = 0.0024;
export const TOUCH_LOOK_SENSITIVITY = 0.0052;
export const TOUCH_JOYSTICK_DEADZONE = 0.14;
export const KEYBOARD_LOOK_SPEED_RAD = 1.9;
export const SOLO_IDLE_TIMEOUT_MS = 2 * 60_000;
export const MAX_ACTIVE_AUDIO_VOICES_MOBILE = 6;
export const MAX_ACTIVE_AUDIO_VOICES_DESKTOP = 24;

export const GRANNY_AI_ENTITY_ID = 'granny-ai';
export const DEFAULT_GRANNY_NAME = 'Granny';

// Interaction, inventory, doors, and hiding constants
export const INTERACT_RANGE = 2.25;
export const DOOR_UNLOCK_DEBOUNCE_MS = 1000;
export const MAX_INVENTORY_SIZE = 2;
export const DOOR_OPEN_ANGLE_RAD = Math.PI * 0.5;
export const GRANNY_DOOR_OPEN_RANGE = 1.65;
export const GRANNY_DOOR_OPEN_DELAY_SEC = 0.75;

export const HIDE_REVEAL_RANGE = 1.5;
export const HIDE_REVEAL_FACING_DOT_MIN = 0.8;
export const HIDE_REVEAL_DURATION_SEC = 2.0;

export const EXIT_TRIGGER_RADIUS = 1.45;

// Flashlight and fear feedback constants
export const FLASHLIGHT_MAX_BATTERY = 100;
export const FLASHLIGHT_DRAIN_PER_SEC = 5.5;
export const FLASHLIGHT_RECHARGE_PER_SEC = 3.2;
export const FLASHLIGHT_BATTERY_PICKUP_REFILL = 65;
export const FLASHLIGHT_MIN_TO_TURN_ON = 4;
export const FLASHLIGHT_VISIBILITY_RANGE_BONUS = 6.5;
export const FLASHLIGHT_LOW_FLICKER_THRESHOLD = 18;

export const LIGHT_FLICKER_DISTANCE = 12.0;
export const MUSIC_TENSION_DISTANCE = 15.0;
export const HEARTBEAT_START_DISTANCE = 20.0;
export const JUMP_SCARE_DURATION_MS = 1000;
export const GRANNY_CUE_INTERVAL_MIN_SEC = 8.0;
export const GRANNY_CUE_INTERVAL_MAX_SEC = 15.0;

export const BASE_CAMERA_FOV = 72;
export const CHASE_CAMERA_FOV_BOOST = 8;
export const GRANNY_PLAYER_AMBIENT_BOOST = 0.55;

// Navigation grid and occlusion constants
export const NAV_CELL_SIZE = 0.5;
export const COARSE_NAV_CELL_SIZE = 1.0;
export const COARSE_NAV_MIN_DIST = 28.0;
export const ASTAR_MAX_EXPANDED_NODES = 5500;
export const FOREST_CHUNK_SIZE = 20;
export const WALL_OCCLUSION_MIN_HEIGHT = 1.5;

// Survivor movement, stamina, and life rules
export const SURVIVOR_WALK_SPEED = 4.2;
export const SURVIVOR_SPRINT_SPEED = 5.5;
export const SURVIVOR_CROUCH_SPEED = 2.2;
export const SURVIVOR_CROUCH_EYE_HEIGHT = 0.96;
export const SURVIVOR_CROUCH_HEIGHT_SCALE = 0.62;

export const SURVIVOR_MAX_STAMINA = 100;
export const STAMINA_DRAIN_PER_SEC = 28;
export const STAMINA_REGEN_PER_SEC = 18;
export const STAMINA_EXHAUST_DELAY_SEC = 0.9;
export const STAMINA_MIN_TO_RESUME_SPRINT = 15;

export const SURVIVOR_STARTING_LIVES = 3;
export const SURVIVOR_CAUGHT_STUN_MS = 1600;
export const SURVIVOR_RESPAWN_INVULN_MS = 2200;

// Milestone 5: Granny abilities (shared by AI and Player Granny)
export const GRANNY_ABILITIES = {
  scentPulse: {
    durationMs: 3000,
    cooldownMs: 25_000,
    fuzzyOffsetRadius: 2.2,
  },
  lunge: {
    speedBoostMultiplier: 1.4,
    boostDurationMs: 1200,
    slowMultiplier: 0.65,
    slowDurationMs: 1500,
    cooldownMs: 20_000,
  },
  bearTrap: {
    maxActive: 2,
    cooldownMs: 15_000,
    triggerRadius: 0.72,
    survivorRootMs: 3000,
    grannyStunMs: 2000,
    grannyArmDelayMs: 2500,
    grannyArmClearDist: 1.25,
    survivorVisibleRange: 3.0,
    disarmHoldSec: 2.0,
    minPlaceSpacing: 2.2,
  },
  doorLock: {
    durationMs: 10_000,
    cooldownMs: 30_000,
  },
} as const;

export const GRANNY_AI_ABILITY_RULES = {
  lungeMinDist: 2.6,
  lungeMaxDist: 11.0,
  trapNearTargetDist: 2.4,
  scentSearchElapsedSec: 4.0,
} as const;

// Milestone 5: Survivor counterplay & rate limits
export const SURVIVOR_COUNTERPLAY = {
  noiseMakerThrowRange: 10.0,
  noiseMakerDelayMs: 1000,
  noiseMakerCooldownMs: 1500,
  downedDurationMs: 20_000,
  reviveHoldSec: 4.0,
  reviveRange: 2.2,
  reviveLivesGranted: 1,
  interactRateLimitMs: 150,
  abilityRateLimitMs: 200,
} as const;

// Noise system tuning
export const NOISE_LOUDNESS: Readonly<Record<NoiseSource, number>> = {
  walk: 0.55,
  sprint: 1.35,
  drop_item: 1.85,
  door_toggle: 0.65,
  door_slam: 1.5,
  trap_trigger: 1.75,
  trap_disarm: 0.55,
  noise_maker: 1.55,
};
export const NOISE_WALL_ATTENUATION_PER_WALL = 0.25;
export const NOISE_MIN_WALL_FACTOR = 0.2;
export const NOISE_CHASE_LOUDNESS_THRESHOLD = 1.6;
export const NOISE_VISUAL_TTL_MS = 2200;
export const NOISE_MAX_ACTIVE_COUNT = 24;

export const FOOTSTEP_INTERVAL_WALK_SEC = 0.55;
export const FOOTSTEP_INTERVAL_SPRINT_SEC = 0.34;
export const FOOTSTEP_INTERVAL_CROUCH_SEC = 0.72;
export const FOOTSTEP_INTERVAL_GRANNY_SEC = 0.72;
export const DROP_ITEM_COOLDOWN_MS = 800;

// Granny AI state machine tuning
export const GRANNY_AI_CONFIG = {
  viewAngleDeg: 100,
  viewRange: 12.0,
  patrolSpeed: 2.65,
  investigateSpeed: 3.35,
  searchSpeed: 3.0,
  chaseSpeed: 4.75,
  turnSpeedRad: 4.2,
  waypointReachRadius: 0.65,
  waypointPauseSec: 1.0,
  investigateDurationSec: 3.0,
  searchDurationSec: 8.0,
  searchSweepRadius: 5.5,
  loseSightGraceSec: 0.35,
  repathIntervalSec: 0.25,
  attackFacingDotMin: 0.25,
  maxPlayerSpeed: 4.75,
  debugPathMaxPoints: 48,
} as const;

export const GRANNY_WAYPOINT_REACH_RADIUS = GRANNY_AI_CONFIG.waypointReachRadius;
export const GRANNY_WAYPOINT_PAUSE_SEC = GRANNY_AI_CONFIG.waypointPauseSec;

export const ROLE_RULES: Readonly<Record<EntityRole, RoleRules>> = {
  survivor: {
    moveSpeed: SURVIVOR_WALK_SPEED,
    hearingRadius: 0,
    attackRange: 0,
    attackCooldownMs: 0,
    dimensions: {
      radius: 0.36,
      height: 1.75,
      eyeHeight: 1.52,
    },
    capsuleColorHex: 0x4d8a9e,
    accentColorHex: 0xd5e3e8,
  },
  granny: {
    moveSpeed: 3.35,
    hearingRadius: 12.0,
    attackRange: 1.65,
    attackCooldownMs: 1800,
    dimensions: {
      radius: 0.42,
      height: 1.92,
      eyeHeight: 1.66,
    },
    capsuleColorHex: 0x9e2f2f,
    accentColorHex: 0xf2b591,
  },
};

export const SURVIVOR_SWATCHES: readonly number[] = [
  0x4d8a9e,
  0x6a936a,
  0xb68b56,
  0x847e96,
  0x5f7d99,
  0x8b725e,
];
