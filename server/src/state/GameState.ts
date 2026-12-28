import { ArraySchema, MapSchema, Schema, type } from '@colyseus/schema';
import {
  DEFAULT_GRANNY_NAME,
  GRANNY_ABILITIES,
  GRANNY_AI_ENTITY_ID,
  ROLE_RULES,
  SURVIVOR_MAX_STAMINA,
  SURVIVOR_STARTING_LIVES,
} from '@escape/shared';

export class InventoryItemSchema extends Schema {
  @type('string') id = '';
  @type('string') kind = 'fuse';
  @type('string') name = '';
  @type('string') keyId = '';
  @type('number') colorHex = 0x5ca6d6;
}

export class DoorSchema extends Schema {
  @type('string') id = '';
  @type('string') state = 'closed';
  @type('boolean') slammed = false;
  @type('number') lockedByGrannyUntil = 0;
}

export class HidingSpotSchema extends Schema {
  @type('string') id = '';
  @type('string') occupantSessionId = '';
}

export class WorldItemSchema extends Schema {
  @type('string') id = '';
  @type('string') kind = 'fuse';
  @type('string') name = '';
  @type('string') keyId = '';
  @type('number') colorHex = 0x5ca6d6;
  @type('string') slotId = '';
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
}

export class BearTrapSchema extends Schema {
  @type('string') id = '';
  @type('number') x = 0;
  @type('number') z = 0;
  @type('number') placedAtMs = 0;
  @type('boolean') ownerCleared = false;
}

export class ThrownNoiseMakerSchema extends Schema {
  @type('string') id = '';
  @type('number') x = 0;
  @type('number') y = 0.2;
  @type('number') z = 0;
  @type('number') detonateAtMs = 0;
}

export class GrannyAbilityStatusSchema extends Schema {
  @type('number') scentPulseReadyAt = 0;
  @type('number') scentPulseActiveUntil = 0;
  @type('number') lungeReadyAt = 0;
  @type('number') lungeBoostUntil = 0;
  @type('number') lungeSlowUntil = 0;
  @type('number') trapCharges: number = GRANNY_ABILITIES.bearTrap.maxActive;
  @type('number') trapNextChargeAt = 0;
  @type('number') activeTrapCount = 0;
  @type('number') doorLockReadyAt = 0;
  @type('number') stunnedUntil = 0;
}

export class MatchSettingsSchema extends Schema {
  @type('string') preset = 'normal';
  @type('number') grannySpeedMultiplier = 1.0;
  @type('number') hearingRadius = 12;
  @type('number') survivorLives = 3;
  @type('number') objectiveItemCount = 2;
  @type('boolean') scentPulseEnabled = true;
  @type('boolean') lungeEnabled = true;
  @type('boolean') bearTrapEnabled = true;
  @type('boolean') doorLockEnabled = true;
  @type('number') flashlightDrainMultiplier = 1.0;
  @type('number') matchTimerSec = 0;
}

export class PlayerSchema extends Schema {
  @type('string') sessionId = '';
  @type('string') name = '';
  @type('boolean') isHost = false;
  @type('boolean') ready = false;
  @type('string') role = 'survivor';
  @type('string') status = 'alive';
  @type('number') lives = SURVIVOR_STARTING_LIVES;
  @type('number') stamina = SURVIVOR_MAX_STAMINA;
  @type('boolean') crouching = false;
  @type('boolean') sprinting = false;
  @type('number') caughtUntil = 0;
  @type('number') downedUntil = 0;
  @type('number') rootedUntil = 0;
  @type('number') holdProgress = 0;
  @type('string') holdLabel = '';
  @type('string') hidingSpotId = '';
  @type('boolean') flashlightOn = false;
  @type('number') flashlightBattery = 100;
  @type([InventoryItemSchema]) inventory = new ArraySchema<InventoryItemSchema>();
  @type('number') colorHex = ROLE_RULES.survivor.capsuleColorHex;
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
  @type('number') yaw = 0;
  @type('number') pitch = 0;
  @type('number') lastProcessedSeq = 0;
  @type('number') pingMs = 0;
  @type('boolean') reconnecting = false;
  @type('boolean') backgrounded = false;
  @type('number') timeSurvivedSec = 0;
  @type('number') itemsFound = 0;
  @type('number') timesCaught = 0;
  @type('number') escapes = 0;
}

export class AiGrannySchema extends Schema {
  @type('boolean') active = false;
  @type('string') id = GRANNY_AI_ENTITY_ID;
  @type('string') name = DEFAULT_GRANNY_NAME;
  @type('string') aiState = 'patrol';
  @type('string') debugPathJson = '[]';
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
  @type('number') yaw = 0;
  @type('number') pitch = 0;
  @type('number') colorHex = ROLE_RULES.granny.capsuleColorHex;
}

export class NoiseEventSchema extends Schema {
  @type('number') id = 0;
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
  @type('number') loudness = 0;
  @type('number') radius = 0;
  @type('string') source = 'walk';
  @type('number') time = 0;
}

export class GameState extends Schema {
  @type('string') phase = 'lobby';
  @type('string') winner = '';
  @type('string') endReason = '';
  @type('number') seed = 0;
  @type('string') roomCode = '';
  @type('string') mapId = 'apartment';
  @type('string') mapSelectionMode = 'fixed';
  @type('string') resolvedMapId = 'apartment';
  @type({ map: 'string' }) mapVotes = new MapSchema<string>();
  @type('string') grannyMode = 'ai';
  @type('string') grannySelectionMode = 'random';
  @type('string') selectedGrannySessionId = '';
  @type('string') grannySessionId = '';
  @type('string') lastGrannySessionId = '';
  @type('string') hostSessionId = '';
  @type('number') maxPlayers = 6;
  @type('boolean') solo = false;
  @type('number') serverTick = 0;
  @type('number') serverTime = 0;
  @type('number') countdownEndsAtMs = 0;
  @type('number') matchStartedAtMs = 0;
  @type('number') matchEndsAtMs = 0;
  @type('number') matchNumber = 0;
  @type('string') currentObjectiveLabel = '';
  @type('number') objectiveCurrentCount = 0;
  @type('number') objectiveRequiredCount = 1;
  @type(['string']) completedStepIds = new ArraySchema<string>();
  @type({ map: 'number' }) stepProgress = new MapSchema<number>();
  @type({ map: 'number' }) stationProgress = new MapSchema<number>();
  @type({ map: DoorSchema }) doors = new MapSchema<DoorSchema>();
  @type({ map: HidingSpotSchema }) hidingSpots = new MapSchema<HidingSpotSchema>();
  @type({ map: WorldItemSchema }) worldItems = new MapSchema<WorldItemSchema>();
  @type({ map: BearTrapSchema }) traps = new MapSchema<BearTrapSchema>();
  @type([ThrownNoiseMakerSchema]) thrownItems = new ArraySchema<ThrownNoiseMakerSchema>();
  @type({ map: PlayerSchema }) players = new MapSchema<PlayerSchema>();
  @type(AiGrannySchema) aiGranny = new AiGrannySchema();
  @type(GrannyAbilityStatusSchema) grannyAbilities = new GrannyAbilityStatusSchema();
  @type(MatchSettingsSchema) matchSettings = new MatchSettingsSchema();
  @type([NoiseEventSchema]) noises = new ArraySchema<NoiseEventSchema>();
}
