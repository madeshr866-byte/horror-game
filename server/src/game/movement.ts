import {
  type BlockoutBoxConfig,
  type ControlInput,
  MAX_PITCH_RADIANS,
  type MapConfig,
  type RoleRules,
  type SpatialColliderHash,
  clamp,
  computeDesiredVelocity,
  normalizeAngle,
  resolveCircleCollisions,
} from '@escape/shared';

export interface MovableEntityState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export function stepEntityMovement(
  state: MovableEntityState,
  input: ControlInput,
  dt: number,
  rules: RoleRules,
  map: MapConfig,
  speedOverride?: number,
  colliders?: readonly BlockoutBoxConfig[],
  spatialHash?: SpatialColliderHash,
): void {
  const safeYaw = normalizeAngle(input.yaw);
  const safePitch = clamp(input.pitch, -MAX_PITCH_RADIANS, MAX_PITCH_RADIANS);
  const effectiveSpeed = speedOverride ?? input.speedOverride ?? rules.moveSpeed;
  const velocity = computeDesiredVelocity(
    input.moveForward,
    input.moveRight,
    safeYaw,
    effectiveSpeed,
  );

  const nextPosition = resolveCircleCollisions(
    {
      x: state.x + velocity.x * dt,
      z: state.z + velocity.z * dt,
    },
    rules.dimensions.radius,
    map.bounds,
    colliders ?? map.boxes,
    spatialHash,
  );

  state.x = nextPosition.x;
  state.y = 0;
  state.z = nextPosition.z;
  state.yaw = safeYaw;
  state.pitch = safePitch;
}
