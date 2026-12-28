import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ADAPTIVE_RES_PRESETS,
  AdaptiveResolutionController,
  BackgroundReconnectStateMachine,
  MAX_PITCH_RADIANS,
  TOUCH_JOYSTICK_DEADZONE,
  TOUCH_LOOK_SENSITIVITY,
  canStartMatch,
  detectDeviceTier,
  evaluateSoloMatchOutcome,
  isSoloRoomExcludedFromStats,
  mapTouchToInputState,
} from '../dist/index.js';
import {
  parseBackgroundStateMessage,
  parseCreateRoomOptions,
} from '../../server/dist/rooms/handlers.js';
import { aggregateMatchSummaries } from '../../server/dist/monitoring/matchHistory.js';

describe('Milestone 10 Mobile — Touch input mapping', () => {
  it('applies deadzone and clamps tiny drift to zero', () => {
    const out = mapTouchToInputState({
      joyX: TOUCH_JOYSTICK_DEADZONE * 0.5,
      joyY: -TOUCH_JOYSTICK_DEADZONE * 0.5,
      lookDx: 0,
      lookDy: 0,
      currentYaw: 0.2,
      currentPitch: 0.1,
      sprint: false,
      crouch: true,
      sensitivityMultiplier: 1.0,
    });
    assert.equal(out.moveForward, 0);
    assert.equal(out.moveRight, 0);
    assert.equal(out.crouch, true);
    assert.equal(out.sprint, false);
    assert.ok(Math.abs(out.yaw - 0.2) < 1e-6);
    assert.ok(Math.abs(out.pitch - 0.1) < 1e-6);
  });

  it('normalizes diagonal joystick vector and respects forward/right signs', () => {
    const out = mapTouchToInputState({
      joyX: 0.9,
      joyY: -0.9,
      lookDx: 0,
      lookDy: 0,
      currentYaw: 0,
      currentPitch: 0,
      sprint: true,
      crouch: true,
      sensitivityMultiplier: 1.0,
    });
    assert.ok(out.moveForward > 0.65 && out.moveForward < 0.75);
    assert.ok(out.moveRight > 0.65 && out.moveRight < 0.75);
    assert.ok(Math.hypot(out.moveForward, out.moveRight) <= 1.001);
    assert.equal(out.sprint, true);
    assert.equal(out.crouch, false, 'sprint must override crouch');
  });

  it('disables sprint when moving backward', () => {
    const out = mapTouchToInputState({
      joyX: 0,
      joyY: 0.8,
      lookDx: 0,
      lookDy: 0,
      currentYaw: 0,
      currentPitch: 0,
      sprint: true,
      crouch: false,
      sensitivityMultiplier: 1.0,
    });
    assert.ok(out.moveForward < -0.5);
    assert.equal(out.sprint, false);
  });

  it('applies look sensitivity, wraps yaw, and clamps pitch', () => {
    const out = mapTouchToInputState({
      joyX: 0,
      joyY: 0,
      lookDx: -100,
      lookDy: -5000,
      currentYaw: Math.PI - 0.1,
      currentPitch: 0,
      sprint: false,
      crouch: false,
      sensitivityMultiplier: 1.5,
    });
    const expectedRawYaw = Math.PI - 0.1 + 100 * TOUCH_LOOK_SENSITIVITY * 1.5;
    assert.ok(out.yaw <= Math.PI && out.yaw >= -Math.PI, `yaw wrapped: ${out.yaw} from ${expectedRawYaw}`);
    assert.equal(out.pitch, MAX_PITCH_RADIANS);
  });
});

describe('Milestone 10 Mobile — Device tier detection & adaptive resolution', () => {
  it('defaults phones and compact touch screens to mobile tier', () => {
    assert.equal(
      detectDeviceTier({
        isTouch: true,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
        screenMinDim: 390,
      }),
      'mobile',
    );
    assert.equal(
      detectDeviceTier({
        isTouch: true,
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
        screenMinDim: 760,
      }),
      'mobile',
    );
  });

  it('classifies desktop hardware tiers using GPU, memory, cores, and frame probe', () => {
    assert.equal(
      detectDeviceTier({
        isTouch: false,
        userAgent: 'Desktop',
        screenMinDim: 1080,
        deviceMemoryGb: 2,
        hardwareConcurrency: 4,
      }),
      'low',
    );
    assert.equal(
      detectDeviceTier({
        isTouch: false,
        userAgent: 'Desktop',
        screenMinDim: 1080,
        deviceMemoryGb: 8,
        hardwareConcurrency: 8,
        gpuRenderer: 'SwiftShader',
      }),
      'low',
    );
    assert.equal(
      detectDeviceTier({
        isTouch: false,
        userAgent: 'Desktop',
        screenMinDim: 1080,
        deviceMemoryGb: 8,
        hardwareConcurrency: 8,
        probeAvgFrameMs: 36,
      }),
      'low',
    );
    assert.equal(
      detectDeviceTier({
        isTouch: false,
        userAgent: 'Desktop',
        screenMinDim: 1080,
        deviceMemoryGb: 8,
        hardwareConcurrency: 8,
        gpuRenderer: 'NVIDIA GeForce RTX 4070',
      }),
      'high',
    );
    assert.equal(
      detectDeviceTier({
        isTouch: false,
        userAgent: 'Desktop',
        screenMinDim: 1080,
        deviceMemoryGb: 4,
        hardwareConcurrency: 4,
      }),
      'medium',
    );
  });

  it('steps render scale down after 3 s over budget and up after 4 s headroom', () => {
    const ctrl = new AdaptiveResolutionController({ ...ADAPTIVE_RES_PRESETS.mobile });
    const initial = ctrl.getScale();
    assert.equal(initial, 0.75);

    // 2.5 s over budget (25 ms/frame @ 60 fps budget 16.67 ms) should not step yet
    let changed = false;
    for (let i = 0; i < 100; i += 1) {
      changed = ctrl.recordFrame(25).changed || changed;
    }
    assert.equal(changed, false);

    // Push past 3.0 s over budget -> step down by 0.08
    for (let i = 0; i < 30; i += 1) {
      changed = ctrl.recordFrame(25).changed || changed;
    }
    assert.equal(changed, true);
    assert.equal(ctrl.getScale(), 0.67);

    // Reset via headroom frames (8 ms/frame < 16.67 * 0.72 = 12 ms)
    let steppedUp = false;
    for (let i = 0; i < 650; i += 1) {
      if (ctrl.recordFrame(8).changed) {
        steppedUp = true;
        break;
      }
    }
    assert.equal(steppedUp, true);
    assert.equal(ctrl.getScale(), 0.72);
  });

  it('doubles frame budget when targetFps is set to 30 fps cap', () => {
    const ctrl = new AdaptiveResolutionController({
      ...ADAPTIVE_RES_PRESETS.mobile,
      targetFps: 30,
    });
    assert.ok(Math.abs(ctrl.getTargetBudgetMs() - 33.333) < 0.05);
    // 28 ms/frame is within 30 fps budget so scale holds steady
    for (let i = 0; i < 200; i += 1) {
      assert.equal(ctrl.recordFrame(28).changed, false);
    }
    assert.equal(ctrl.getScale(), 0.75);
  });
});

describe('Milestone 10 Mobile — Background / foreground reconnect FSM', () => {
  it('stays connected when returning within grace with socket alive', () => {
    const fsm = new BackgroundReconnectStateMachine(30);
    const bg = fsm.onBackground(1000);
    assert.equal(bg.state, 'backgrounded');
    assert.equal(bg.pauseRender, true);
    assert.equal(bg.notifyBackground, true);

    const fg = fsm.onForeground(15000, true);
    assert.equal(fg.state, 'connected');
    assert.equal(fg.pauseRender, false);
    assert.equal(fg.notifyBackground, false);
    assert.equal(fg.shouldReconnect, false);
  });

  it('triggers reconnect when socket drops during background and foreground resumes in grace', () => {
    const fsm = new BackgroundReconnectStateMachine(30);
    fsm.onBackground(1000);
    const origDeadline = fsm.getDeadlineMs();

    const drop = fsm.onSocketDrop(12000, true);
    assert.equal(drop.state, 'backgrounded');
    assert.equal(drop.shouldReconnect, false);
    assert.equal(fsm.getDeadlineMs(), origDeadline);

    const fg = fsm.onForeground(20000, false);
    assert.equal(fg.state, 'reconnecting');
    assert.equal(fg.shouldReconnect, true);
    assert.ok(fg.remainingSec > 10 && fg.remainingSec <= 11);

    const ok = fsm.onReconnectSuccess();
    assert.equal(ok.state, 'connected');
    assert.equal(ok.pauseRender, false);
  });

  it('expires cleanly when returning after 30 s grace window', () => {
    const fsm = new BackgroundReconnectStateMachine(30);
    fsm.onBackground(1000);
    const fg = fsm.onForeground(32000, false);
    assert.equal(fg.state, 'expired');
    assert.equal(fg.shouldReconnect, false);
    assert.ok(fg.message && fg.message.length > 0);
  });

  it('handles offline/online network switch and non-recoverable drop', () => {
    const fsm = new BackgroundReconnectStateMachine(30);
    const off = fsm.onNetworkOffline(5000);
    assert.equal(off.state, 'reconnecting');

    const on = fsm.onNetworkOnline(10000, false);
    assert.equal(on.state, 'reconnecting');
    assert.equal(on.shouldReconnect, true);

    const expired = fsm.onNetworkOnline(40000, false);
    assert.equal(expired.state, 'expired');
    assert.ok(expired.message);

    const fsm2 = new BackgroundReconnectStateMachine(30);
    const fatal = fsm2.onSocketDrop(1000, false);
    assert.equal(fatal.state, 'fatal');
    assert.equal(fatal.shouldReconnect, false);
  });
});

describe('Milestone 10 Mobile — Solo practice rules & server guards', () => {
  it('allows starting a solo match with 1 player but requires MIN_PLAYERS otherwise', () => {
    assert.equal(canStartMatch(1, true), true);
    assert.equal(canStartMatch(0, true), false);
    assert.equal(canStartMatch(1, false), false);
    assert.equal(canStartMatch(2, false), true);
    assert.equal(evaluateSoloMatchOutcome('escaped', false), 'survivors');
    assert.equal(evaluateSoloMatchOutcome('eliminated', false), 'granny');
    assert.equal(evaluateSoloMatchOutcome('alive', true), 'granny');
    assert.equal(evaluateSoloMatchOutcome('alive', false), null);
    assert.equal(isSoloRoomExcludedFromStats(true), true);
    assert.equal(isSoloRoomExcludedFromStats(false), false);
  });

  it('forces solo room options to fixed map, ai granny, and maxPlayers = 1', () => {
    const opts = parseCreateRoomOptions({
      solo: true,
      mapId: 'house',
      mapSelectionMode: 'vote',
      grannyMode: 'player',
      maxPlayers: 6,
      playerName: 'SoloTester',
    });
    assert.equal(opts.solo, true);
    assert.equal(opts.mapId, 'house');
    assert.equal(opts.mapSelectionMode, 'fixed');
    assert.equal(opts.grannyMode, 'ai');
    assert.equal(opts.maxPlayers, 1);
  });

  it('validates background state messages strictly', () => {
    assert.deepEqual(parseBackgroundStateMessage({ backgrounded: true }), {
      backgrounded: true,
    });
    assert.deepEqual(parseBackgroundStateMessage({ backgrounded: false }), {
      backgrounded: false,
    });
    assert.equal(parseBackgroundStateMessage({ backgrounded: 'yes' }), null);
    assert.equal(parseBackgroundStateMessage(null), null);
  });

  it('excludes solo matches from aggregate match statistics and denominator', () => {
    const report = aggregateMatchSummaries([
      {
        roomCode: 'SOLO01',
        mapId: 'apartment',
        grannyMode: 'ai',
        playerCount: 1,
        preset: 'normal',
        durationSec: 45,
        winner: 'survivors',
        solo: true,
        matchNumber: 1,
        endedAt: '2026-12-21T00:00:00.000Z',
        counts: {
          catches: 0,
          escapes: 1,
          abilitiesUsed: 0,
          doorEvents: 2,
          trapEvents: 0,
          hideEnters: 0,
          hideReveals: 0,
          disconnects: 0,
        },
        players: [],
      },
      {
        roomCode: 'PUB001',
        mapId: 'house',
        grannyMode: 'ai',
        playerCount: 2,
        preset: 'normal',
        durationSec: 120,
        winner: 'granny',
        matchNumber: 1,
        endedAt: '2026-12-21T00:01:00.000Z',
        counts: {
          catches: 4,
          escapes: 0,
          abilitiesUsed: 3,
          doorEvents: 6,
          trapEvents: 2,
          hideEnters: 2,
          hideReveals: 1,
          disconnects: 0,
        },
        players: [],
      },
    ]);
    assert.equal(report.totalMatches, 1);
    assert.equal(report.overallSurvivorWinRate, 0);
    assert.equal(report.overallAvgDurationSec, 120);
    assert.equal(report.overallAvgCatches, 4);
    assert.equal(report.byMap.apartment, undefined);
    assert.equal(report.byMap.house?.matches, 1);
    assert.equal(report.overallHideSuccessRate, 0.5);
  });
});
