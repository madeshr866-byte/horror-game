import * as THREE from 'three';

export type CharacterClipName =
  | 'idle'
  | 'walk'
  | 'sprint'
  | 'crouch'
  | 'caught'
  | 'hide'
  | 'run'
  | 'attack'
  | 'stunned';

export interface RiggedCharacter {
  root: THREE.Group;
  skinnedMesh: THREE.SkinnedMesh;
  mixer: THREE.AnimationMixer;
  actions: Map<CharacterClipName, THREE.AnimationAction>;
  lanternMesh: THREE.Group | null;
  lanternLight: THREE.PointLight | null;
  dispose: () => void;
}

interface PartSpec {
  boneIndex: number;
  w: number;
  h: number;
  d: number;
  ox: number;
  oy: number;
  oz: number;
  color: number;
}

function buildSkinnedBody(
  parts: PartSpec[],
  bones: THREE.Bone[],
): { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial } {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];
  let vertexOffset = 0;

  const tmpColor = new THREE.Color();

  for (const p of parts) {
    const box = new THREE.BoxGeometry(p.w, p.h, p.d);
    // Compute world-space rest position relative to the assigned bone.
    const bone = bones[p.boneIndex]!;
    const boneRest = new THREE.Vector3();
    let cur: THREE.Object3D | null = bone;
    while (cur) {
      boneRest.add(cur.position);
      cur = cur.parent;
    }

    const posAttr = box.getAttribute('position') as THREE.BufferAttribute;
    const normAttr = box.getAttribute('normal') as THREE.BufferAttribute;
    const idxAttr = box.getIndex();
    tmpColor.setHex(p.color);

    for (let i = 0; i < posAttr.count; i += 1) {
      positions.push(
        posAttr.getX(i) + boneRest.x + p.ox,
        posAttr.getY(i) + boneRest.y + p.oy,
        posAttr.getZ(i) + boneRest.z + p.oz,
      );
      normals.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
      skinIndices.push(p.boneIndex, 0, 0, 0);
      skinWeights.push(1, 0, 0, 0);
    }

    if (idxAttr) {
      for (let i = 0; i < idxAttr.count; i += 1) {
        indices.push(idxAttr.getX(i) + vertexOffset);
      }
    }
    vertexOffset += posAttr.count;
    box.dispose();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.06,
  });

  return { geometry, material };
}

function makeEulerTrack(boneName: string, times: number[], xVals: number[], yVals?: number[], zVals?: number[]): THREE.QuaternionKeyframeTrack {
  const quats: number[] = [];
  const e = new THREE.Euler();
  const q = new THREE.Quaternion();
  for (let i = 0; i < times.length; i += 1) {
    e.set(xVals[i] ?? 0, yVals?.[i] ?? 0, zVals?.[i] ?? 0, 'XYZ');
    q.setFromEuler(e);
    quats.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, quats);
}

function makePosTrack(boneName: string, times: number[], xVals: number[], yVals: number[], zVals: number[]): THREE.VectorKeyframeTrack {
  const vals: number[] = [];
  for (let i = 0; i < times.length; i += 1) {
    vals.push(xVals[i]!, yVals[i]!, zVals[i]!);
  }
  return new THREE.VectorKeyframeTrack(`${boneName}.position`, times, vals);
}

const SURVIVOR_OUTFIT_PALETTES: ReadonlyArray<{
  jacket: number;
  pants: number;
  skin: number;
  hair: number;
  pack: number;
}> = [
  { jacket: 0x3b6e82, pants: 0x262c34, skin: 0xd9b092, hair: 0x2f2119, pack: 0x4f4334 },
  { jacket: 0x567a54, pants: 0x332d26, skin: 0xc29372, hair: 0x1e1916, pack: 0x3e4246 },
  { jacket: 0x9c6e3b, pants: 0x28323d, skin: 0xe3bfa1, hair: 0x5c3c24, pack: 0x353b31 },
  { jacket: 0x6b587a, pants: 0x24262b, skin: 0xa67456, hair: 0x1a1514, pack: 0x594a3c },
  { jacket: 0x4c5f7d, pants: 0x3b332c, skin: 0xdeb79a, hair: 0x6b5539, pack: 0x474a4d },
  { jacket: 0x7d5848, pants: 0x272a2e, skin: 0xb88668, hair: 0x291d16, pack: 0x3a4a3f },
];

export function createRiggedSurvivor(variantSeed = 0): RiggedCharacter {
  const palette =
    SURVIVOR_OUTFIT_PALETTES[Math.abs(variantSeed) % SURVIVOR_OUTFIT_PALETTES.length]!;

  // Bone hierarchy (heights match ROLE_RULES.survivor: ~1.75 m tall)
  const hips = new THREE.Bone();
  hips.name = 'hips';
  hips.position.set(0, 0.92, 0);

  const spine = new THREE.Bone();
  spine.name = 'spine';
  spine.position.set(0, 0.24, 0);
  hips.add(spine);

  const head = new THREE.Bone();
  head.name = 'head';
  head.position.set(0, 0.44, 0);
  spine.add(head);

  const armL = new THREE.Bone();
  armL.name = 'armL';
  armL.position.set(-0.27, 0.25, 0);
  spine.add(armL);

  const armR = new THREE.Bone();
  armR.name = 'armR';
  armR.position.set(0.27, 0.25, 0);
  spine.add(armR);

  const legL = new THREE.Bone();
  legL.name = 'legL';
  legL.position.set(-0.11, -0.05, 0);
  hips.add(legL);

  const legR = new THREE.Bone();
  legR.name = 'legR';
  legR.position.set(0.11, -0.05, 0);
  hips.add(legR);

  const bones = [hips, spine, head, armL, armR, legL, legR];
  const parts: PartSpec[] = [
    // Pelvis
    { boneIndex: 0, w: 0.34, h: 0.16, d: 0.22, ox: 0, oy: 0, oz: 0, color: palette.pants },
    // Torso jacket + backpack
    { boneIndex: 1, w: 0.38, h: 0.48, d: 0.24, ox: 0, oy: 0.12, oz: 0, color: palette.jacket },
    { boneIndex: 1, w: 0.28, h: 0.36, d: 0.14, ox: 0, oy: 0.14, oz: 0.18, color: palette.pack },
    // Head + hair cap
    { boneIndex: 2, w: 0.24, h: 0.26, d: 0.24, ox: 0, oy: 0.04, oz: 0, color: palette.skin },
    { boneIndex: 2, w: 0.25, h: 0.1, d: 0.25, ox: 0, oy: 0.15, oz: 0.01, color: palette.hair },
    // Arms + hands
    { boneIndex: 3, w: 0.12, h: 0.56, d: 0.12, ox: 0, oy: -0.22, oz: 0, color: palette.jacket },
    { boneIndex: 3, w: 0.1, h: 0.12, d: 0.1, ox: 0, oy: -0.52, oz: 0, color: palette.skin },
    { boneIndex: 4, w: 0.12, h: 0.56, d: 0.12, ox: 0, oy: -0.22, oz: 0, color: palette.jacket },
    { boneIndex: 4, w: 0.1, h: 0.12, d: 0.1, ox: 0, oy: -0.52, oz: 0, color: palette.skin },
    // Legs + boots
    { boneIndex: 5, w: 0.14, h: 0.72, d: 0.15, ox: 0, oy: -0.36, oz: 0, color: palette.pants },
    { boneIndex: 5, w: 0.15, h: 0.14, d: 0.22, ox: 0, oy: -0.78, oz: -0.03, color: 0x1c1a18 },
    { boneIndex: 6, w: 0.14, h: 0.72, d: 0.15, ox: 0, oy: -0.36, oz: 0, color: palette.pants },
    { boneIndex: 6, w: 0.15, h: 0.14, d: 0.22, ox: 0, oy: -0.78, oz: -0.03, color: 0x1c1a18 },
  ];

  const { geometry, material } = buildSkinnedBody(parts, bones);
  const skinnedMesh = new THREE.SkinnedMesh(geometry, material);
  skinnedMesh.add(hips);
  const skeleton = new THREE.Skeleton(bones);
  skinnedMesh.bind(skeleton);
  skinnedMesh.frustumCulled = true;

  const root = new THREE.Group();
  root.add(skinnedMesh);

  const mixer = new THREE.AnimationMixer(skinnedMesh);
  const clips: Array<[CharacterClipName, THREE.AnimationClip]> = [
    [
      'idle',
      new THREE.AnimationClip('idle', 1.8, [
        makePosTrack('hips', [0, 0.9, 1.8], [0, 0, 0], [0.92, 0.945, 0.92], [0, 0, 0]),
        makeEulerTrack('armL', [0, 0.9, 1.8], [0.06, -0.04, 0.06]),
        makeEulerTrack('armR', [0, 0.9, 1.8], [-0.05, 0.04, -0.05]),
      ]),
    ],
    [
      'walk',
      new THREE.AnimationClip('walk', 0.8, [
        makePosTrack('hips', [0, 0.2, 0.4, 0.6, 0.8], [0, 0, 0, 0, 0], [0.92, 0.95, 0.92, 0.95, 0.92], [0, 0, 0, 0, 0]),
        makeEulerTrack('legL', [0, 0.2, 0.4, 0.6, 0.8], [0, 0.48, 0, -0.48, 0]),
        makeEulerTrack('legR', [0, 0.2, 0.4, 0.6, 0.8], [0, -0.48, 0, 0.48, 0]),
        makeEulerTrack('armL', [0, 0.2, 0.4, 0.6, 0.8], [0, -0.36, 0, 0.36, 0]),
        makeEulerTrack('armR', [0, 0.2, 0.4, 0.6, 0.8], [0, 0.36, 0, -0.36, 0]),
      ]),
    ],
    [
      'sprint',
      new THREE.AnimationClip('sprint', 0.48, [
        makePosTrack('hips', [0, 0.12, 0.24, 0.36, 0.48], [0, 0, 0, 0, 0], [0.89, 0.96, 0.89, 0.96, 0.89], [0, 0, 0, 0, 0]),
        makeEulerTrack('spine', [0, 0.48], [0.22, 0.22]),
        makeEulerTrack('legL', [0, 0.12, 0.24, 0.36, 0.48], [0, 0.82, 0, -0.82, 0]),
        makeEulerTrack('legR', [0, 0.12, 0.24, 0.36, 0.48], [0, -0.82, 0, 0.82, 0]),
        makeEulerTrack('armL', [0, 0.12, 0.24, 0.36, 0.48], [0, -0.78, 0, 0.78, 0]),
        makeEulerTrack('armR', [0, 0.12, 0.24, 0.36, 0.48], [0, 0.78, 0, -0.78, 0]),
      ]),
    ],
    [
      'crouch',
      new THREE.AnimationClip('crouch', 1.1, [
        makePosTrack('hips', [0, 0.55, 1.1], [0, 0, 0], [0.58, 0.61, 0.58], [0, 0, 0]),
        makeEulerTrack('spine', [0, 1.1], [0.32, 0.32]),
        makeEulerTrack('legL', [0, 0.55, 1.1], [0.45, 0.6, 0.45]),
        makeEulerTrack('legR', [0, 0.55, 1.1], [0.45, 0.32, 0.45]),
      ]),
    ],
    [
      'caught',
      new THREE.AnimationClip('caught', 0.6, [
        makeEulerTrack('spine', [0, 0.3, 0.6], [-0.25, -0.35, -0.25]),
        makeEulerTrack('armL', [0, 0.3, 0.6], [-1.8, -2.0, -1.8]),
        makeEulerTrack('armR', [0, 0.3, 0.6], [-1.8, -1.6, -1.8]),
      ]),
    ],
    [
      'hide',
      new THREE.AnimationClip('hide', 1.6, [
        makePosTrack('hips', [0, 1.6], [0, 0], [0.52, 0.52], [0, 0]),
        makeEulerTrack('spine', [0, 0.8, 1.6], [0.38, 0.42, 0.38]),
        makeEulerTrack('armL', [0, 1.6], [-0.6, -0.6], undefined, [0.3, 0.3]),
        makeEulerTrack('armR', [0, 1.6], [-0.6, -0.6], undefined, [-0.3, -0.3]),
      ]),
    ],
  ];

  const actions = new Map<CharacterClipName, THREE.AnimationAction>();
  for (const [name, clip] of clips) {
    actions.set(name, mixer.clipAction(clip));
  }
  actions.get('idle')?.play();

  return {
    root,
    skinnedMesh,
    mixer,
    actions,
    lanternMesh: null,
    lanternLight: null,
    dispose: () => {
      mixer.stopAllAction();
      geometry.dispose();
      material.dispose();
    },
  };
}

export function createRiggedGranny(): RiggedCharacter {
  // Taller hunched creepy silhouette (~1.92 m tall) holding a glowing cage lantern
  const hips = new THREE.Bone();
  hips.name = 'hips';
  hips.position.set(0, 0.96, 0);

  const spine = new THREE.Bone();
  spine.name = 'spine';
  spine.position.set(0, 0.3, 0.04);
  hips.add(spine);

  const head = new THREE.Bone();
  head.name = 'head';
  head.position.set(0, 0.48, -0.1);
  spine.add(head);

  const armL = new THREE.Bone();
  armL.name = 'armL';
  armL.position.set(-0.3, 0.28, -0.02);
  spine.add(armL);

  const armR = new THREE.Bone();
  armR.name = 'armR';
  armR.position.set(0.3, 0.28, -0.04);
  spine.add(armR);

  const legL = new THREE.Bone();
  legL.name = 'legL';
  legL.position.set(-0.12, -0.04, 0);
  hips.add(legL);

  const legR = new THREE.Bone();
  legR.name = 'legR';
  legR.position.set(0.12, -0.04, 0);
  hips.add(legR);

  const bones = [hips, spine, head, armL, armR, legL, legR];
  const parts: PartSpec[] = [
    // Tattered long dress skirt
    { boneIndex: 0, w: 0.5, h: 0.88, d: 0.42, ox: 0, oy: -0.4, oz: 0.02, color: 0x3b2c2a },
    // Hunched shawl / upper torso
    { boneIndex: 1, w: 0.48, h: 0.54, d: 0.32, ox: 0, oy: 0.14, oz: 0, color: 0x522a2a },
    // Pale face, grey hair bun, hollow eyes
    { boneIndex: 2, w: 0.26, h: 0.29, d: 0.27, ox: 0, oy: 0.04, oz: 0, color: 0xc2b29f },
    { boneIndex: 2, w: 0.28, h: 0.16, d: 0.3, ox: 0, oy: 0.12, oz: 0.06, color: 0x6f6c68 },
    { boneIndex: 2, w: 0.06, h: 0.05, d: 0.04, ox: -0.06, oy: 0.06, oz: -0.13, color: 0x1a0d0d },
    { boneIndex: 2, w: 0.06, h: 0.05, d: 0.04, ox: 0.06, oy: 0.06, oz: -0.13, color: 0x1a0d0d },
    // Long gaunt arms
    { boneIndex: 3, w: 0.11, h: 0.64, d: 0.11, ox: 0, oy: -0.26, oz: 0, color: 0x452826 },
    { boneIndex: 3, w: 0.09, h: 0.14, d: 0.09, ox: 0, oy: -0.6, oz: 0, color: 0xbda994 },
    { boneIndex: 4, w: 0.11, h: 0.64, d: 0.11, ox: 0, oy: -0.26, oz: 0, color: 0x452826 },
    { boneIndex: 4, w: 0.09, h: 0.14, d: 0.09, ox: 0, oy: -0.6, oz: 0, color: 0xbda994 },
    // Feet poking out beneath skirt
    { boneIndex: 5, w: 0.12, h: 0.14, d: 0.22, ox: 0, oy: -0.84, oz: -0.03, color: 0x241d1a },
    { boneIndex: 6, w: 0.12, h: 0.14, d: 0.22, ox: 0, oy: -0.84, oz: -0.03, color: 0x241d1a },
  ];

  const { geometry, material } = buildSkinnedBody(parts, bones);
  const skinnedMesh = new THREE.SkinnedMesh(geometry, material);
  skinnedMesh.add(hips);
  const skeleton = new THREE.Skeleton(bones);
  skinnedMesh.bind(skeleton);
  skinnedMesh.frustumCulled = true;

  // Visible brass cage lantern attached to right hand bone (`armR`).
  const lanternGroup = new THREE.Group();
  lanternGroup.position.set(0, -0.66, -0.08);
  const capGeo = new THREE.CylinderGeometry(0.08, 0.11, 0.06, 8);
  const cageMat = new THREE.MeshStandardMaterial({ color: 0x42382b, roughness: 0.4, metalness: 0.8 });
  const glassGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.18, 8);
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xffc978,
    emissive: 0xe68438,
    emissiveIntensity: 1.65,
    roughness: 0.2,
  });
  const topCap = new THREE.Mesh(capGeo, cageMat);
  topCap.position.y = 0.1;
  const botCap = new THREE.Mesh(capGeo, cageMat);
  botCap.position.y = -0.1;
  const glass = new THREE.Mesh(glassGeo, glassMat);
  const lanternLight = new THREE.PointLight(0xe6874a, 4.2, 8.5);
  lanternLight.position.set(0, 0, -0.1);
  lanternGroup.add(topCap, botCap, glass, lanternLight);
  armR.add(lanternGroup);

  const root = new THREE.Group();
  root.add(skinnedMesh);

  const mixer = new THREE.AnimationMixer(skinnedMesh);
  const clips: Array<[CharacterClipName, THREE.AnimationClip]> = [
    [
      'idle',
      new THREE.AnimationClip('idle', 2.2, [
        makeEulerTrack('spine', [0, 1.1, 2.2], [0.18, 0.24, 0.18]),
        makeEulerTrack('head', [0, 1.1, 2.2], [-0.08, -0.16, -0.08], [0, 0.18, 0]),
        makeEulerTrack('armR', [0, 1.1, 2.2], [-0.45, -0.35, -0.45]),
      ]),
    ],
    [
      'walk',
      new THREE.AnimationClip('walk', 0.9, [
        makeEulerTrack('spine', [0, 0.45, 0.9], [0.22, 0.26, 0.22]),
        makeEulerTrack('legL', [0, 0.22, 0.45, 0.68, 0.9], [0, 0.35, 0, -0.35, 0]),
        makeEulerTrack('legR', [0, 0.22, 0.45, 0.68, 0.9], [0, -0.35, 0, 0.35, 0]),
        makeEulerTrack('armL', [0, 0.45, 0.9], [0.18, -0.22, 0.18]),
        makeEulerTrack('armR', [0, 0.45, 0.9], [-0.52, -0.38, -0.52]),
      ]),
    ],
    [
      'run',
      new THREE.AnimationClip('run', 0.46, [
        makeEulerTrack('spine', [0, 0.23, 0.46], [0.38, 0.42, 0.38]),
        makeEulerTrack('legL', [0, 0.12, 0.23, 0.35, 0.46], [0, 0.65, 0, -0.65, 0]),
        makeEulerTrack('legR', [0, 0.12, 0.23, 0.35, 0.46], [0, -0.65, 0, 0.65, 0]),
        makeEulerTrack('armL', [0, 0.12, 0.23, 0.35, 0.46], [-0.5, -0.9, -0.5, -0.2, -0.5]),
        makeEulerTrack('armR', [0, 0.23, 0.46], [-0.72, -0.52, -0.72]),
      ]),
    ],
    [
      'attack',
      new THREE.AnimationClip('attack', 0.55, [
        makeEulerTrack('spine', [0, 0.18, 0.36, 0.55], [0.15, -0.15, 0.5, 0.2]),
        makeEulerTrack('armL', [0, 0.18, 0.36, 0.55], [-0.4, -2.0, -0.2, -0.4]),
        makeEulerTrack('armR', [0, 0.18, 0.36, 0.55], [-0.5, -1.6, -0.1, -0.5]),
      ]),
    ],
    [
      'stunned',
      new THREE.AnimationClip('stunned', 0.5, [
        makeEulerTrack('spine', [0, 0.12, 0.25, 0.38, 0.5], [0.45, 0.5, 0.45, 0.5, 0.45], undefined, [-0.14, 0.14, -0.14, 0.14, -0.14]),
        makeEulerTrack('head', [0, 0.25, 0.5], [0.25, 0.15, 0.25], [-0.28, 0.28, -0.28]),
        makeEulerTrack('armL', [0, 0.5], [-0.85, -0.85]),
        makeEulerTrack('armR', [0, 0.5], [-0.25, -0.25]),
      ]),
    ],
  ];

  const actions = new Map<CharacterClipName, THREE.AnimationAction>();
  for (const [name, clip] of clips) {
    actions.set(name, mixer.clipAction(clip));
  }
  actions.get('idle')?.play();

  return {
    root,
    skinnedMesh,
    mixer,
    actions,
    lanternMesh: lanternGroup,
    lanternLight,
    dispose: () => {
      mixer.stopAllAction();
      geometry.dispose();
      material.dispose();
      capGeo.dispose();
      glassGeo.dispose();
      cageMat.dispose();
      glassMat.dispose();
    },
  };
}
