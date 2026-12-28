export type MapId = 'apartment' | 'house' | 'forest' | 'office';

export type MapSelectionMode = 'fixed' | 'random' | 'vote';

export type MapDifficultyTag = 'Easy' | 'Normal' | 'Hard';

export type GrannyMode = 'ai' | 'player';

export type GrannySelectionMode = 'host' | 'random';

export type EntityRole = 'survivor' | 'granny';

export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'ended';

export type MatchWinner = '' | 'granny' | 'survivors';

export type PlayerLifeState = 'alive' | 'caught' | 'downed' | 'eliminated' | 'escaped';

export type GrannyAiState = 'patrol' | 'investigate' | 'chase' | 'search';

export type GrannyAbilityId = 'scent_pulse' | 'lunge' | 'bear_trap' | 'door_lock';

export type MatchDifficultyPreset = 'easy' | 'normal' | 'hard' | 'custom';

export type DoorState = 'open' | 'closed' | 'locked';

export type HidingSpotKind =
  | 'closet'
  | 'under_bed'
  | 'locker'
  | 'bush'
  | 'dumpster'
  | 'shower'
  | 'pantry'
  | 'laundry'
  | 'garage_cabinet'
  | 'hollow_log'
  | 'tent'
  | 'desk'
  | 'server_cage'
  | 'cabinet'
  | 'restroom_stall';

export type ItemKind = 'key' | 'fuse' | 'battery' | 'cell' | 'noise_maker';

export type SurfaceType =
  | 'wood'
  | 'concrete'
  | 'grass'
  | 'carpet'
  | 'dirt'
  | 'stone'
  | 'tile'
  | 'metal';

export type SoundId =
  | 'footstep_wood_walk'
  | 'footstep_wood_sprint'
  | 'footstep_wood_crouch'
  | 'footstep_concrete_walk'
  | 'footstep_concrete_sprint'
  | 'footstep_concrete_crouch'
  | 'footstep_grass_walk'
  | 'footstep_grass_sprint'
  | 'footstep_grass_crouch'
  | 'footstep_carpet_walk'
  | 'footstep_carpet_sprint'
  | 'footstep_carpet_crouch'
  | 'footstep_dirt_walk'
  | 'footstep_dirt_sprint'
  | 'footstep_dirt_crouch'
  | 'footstep_stone_walk'
  | 'footstep_stone_sprint'
  | 'footstep_stone_crouch'
  | 'footstep_tile_walk'
  | 'footstep_tile_sprint'
  | 'footstep_tile_crouch'
  | 'footstep_metal_walk'
  | 'footstep_metal_sprint'
  | 'footstep_metal_crouch'
  | 'footstep_granny'
  | 'door_open'
  | 'door_close'
  | 'door_slam'
  | 'door_locked'
  | 'key_pickup'
  | 'item_pickup'
  | 'item_drop'
  | 'hide_enter'
  | 'hide_exit'
  | 'fuse_activate'
  | 'generator_start'
  | 'exit_unlock'
  | 'flashlight_toggle'
  | 'granny_mutter'
  | 'granny_hum'
  | 'granny_screech'
  | 'caught_hit'
  | 'eliminated'
  | 'escape_success'
  | 'match_survivors_win'
  | 'match_granny_win'
  | 'scent_pulse'
  | 'lunge'
  | 'trap_place'
  | 'trap_trigger'
  | 'trap_disarm'
  | 'door_lock_cast'
  | 'noise_maker_throw'
  | 'noise_maker_pop'
  | 'revive_done';

export type NoiseSource =
  | 'walk'
  | 'sprint'
  | 'drop_item'
  | 'door_toggle'
  | 'door_slam'
  | 'trap_trigger'
  | 'trap_disarm'
  | 'noise_maker';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface EntityDimensions {
  radius: number;
  height: number;
  eyeHeight: number;
}

export interface RoleRules {
  moveSpeed: number;
  hearingRadius: number;
  attackRange: number;
  attackCooldownMs: number;
  dimensions: EntityDimensions;
  capsuleColorHex: number;
  accentColorHex: number;
}

export interface PlayerLobbyInfo {
  sessionId: string;
  name: string;
  isHost: boolean;
  ready: boolean;
  role: EntityRole;
}

export interface EntitySnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  role: EntityRole;
  isAi: boolean;
  serverTime: number;
}

export interface ControlInput {
  moveForward: number;
  moveRight: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  crouch: boolean;
  attack: boolean;
  /** Optional server-internal speed override (never accepted from network). */
  speedOverride?: number;
}

export interface NoiseEvent {
  id: number;
  position: Vec3;
  loudness: number;
  radius: number;
  source: NoiseSource;
  emitterId: string;
  time: number;
}

export interface InventoryItemSnapshot {
  id: string;
  kind: ItemKind;
  name: string;
  keyId: string;
  colorHex: number;
}

export interface MatchSummaryCounters {
  catches: number;
  escapes: number;
  abilitiesUsed: number;
  doorEvents: number;
  trapTriggers: number;
  trapDisarms: number;
  hideEnters: number;
  hideReveals: number;
  disconnects: number;
}

export interface MatchSummaryPlayerRecord {
  name: string;
  role: EntityRole;
  status: string;
  livesRemaining: number;
  timeSurvivedSec: number;
  itemsFound: number;
  timesCaught: number;
  escapes: number;
}

export interface MatchSummaryRecord {
  matchId: string;
  endedAt: string;
  roomCode: string;
  mapId: MapId;
  grannyMode: GrannyMode;
  playerCount: number;
  settingsPreset: MatchDifficultyPreset;
  durationSec: number;
  winner: MatchWinner;
  endReason: string;
  counts: MatchSummaryCounters;
  players: MatchSummaryPlayerRecord[];
  solo?: boolean;
}
