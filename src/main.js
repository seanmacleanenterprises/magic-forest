import {
  deleteSettlement,
  getStandaloneUrl,
  isEmbeddedPreview,
  saveSettlement,
  signInWithGoogle,
  signOutUser,
  subscribeAuthAndSettlements
} from './firebase.js';

// =========================================================================
// 1. CONFIG & DATA DEFINITIONS
// =========================================================================
const WORLD_W = 2000;
const WORLD_H = 1320;
const ELEV_SCALE = 26;
const FLOOD_LEVEL = 1.08;

const ARCHETYPES = {
  fairy: {
    id: 'fairy', name: 'Dewdrop Fairy', shortPerk: 'Glide • Night Aura',
    speed: 196, dashSpeed: 390, dashCost: 26, buildDiscount: 1.0,
    gadgetCdMult: 1.0, shotCd: 0.34, bonusDew: 2, bonusScrap: 0,
    cloakColor: '#57b7be', wingColor: 'rgba(182, 245, 250, 0.72)', auraRadius: 145
  },
  sprite: {
    id: 'sprite', name: 'Moss Sprite', shortPerk: 'Fast Sprint • -25% Mortar',
    speed: 222, dashSpeed: 410, dashCost: 18, buildDiscount: 0.75,
    gadgetCdMult: 1.0, shotCd: 0.32, bonusDew: 0, bonusScrap: 0,
    cloakColor: '#5e9e56', wingColor: null, auraRadius: 72
  },
  imp: {
    id: 'imp', name: 'Bramble Imp', shortPerk: 'Fast Sling • +1 Salvage',
    speed: 192, dashSpeed: 430, dashCost: 24, buildDiscount: 1.0,
    gadgetCdMult: 1.0, shotCd: 0.22, bonusDew: 0, bonusScrap: 1,
    cloakColor: '#b8793e', wingColor: null, auraRadius: 70
  },
  sporeling: {
    id: 'sporeling', name: 'Sporeling', shortPerk: 'Cap-Slide • Fast Gadgets',
    speed: 204, dashSpeed: 425, dashCost: 22, buildDiscount: 1.0,
    gadgetCdMult: 0.65, shotCd: 0.32, bonusDew: 1, bonusScrap: 0,
    cloakColor: '#c85b47', wingColor: null, auraRadius: 80
  }
};

const BLUEPRINTS = {
  red_cap: {
    id: 'red_cap', tab: 'dwellings', verb: 'stamp', name: 'Red Cap Cottage',
    verbLabel: 'Stamp & Rotate', radius: 34, beds: 2, maxTier: 2,
    cost: { mortar: 6, sap: 3 },
    upgradeCost: { mortar: 7, sap: 4, brass: 2 },
    desc: 'Dry refugee dwelling (+2 Beds). Must sit on solid ground above the Spring Flood Zone. Click once built to upgrade to a Two-Story Cap.'
  },
  inkcap: {
    id: 'inkcap', tab: 'dwellings', verb: 'stamp', name: 'Inkcap Workshop',
    verbLabel: 'Stamp & Rotate', radius: 32, beds: 0, maxTier: 1,
    cost: { mortar: 7, sap: 4, brass: 2 },
    desc: 'Alchemical tinker archive. Speeds gadget cooldowns by 20% and stores village blueprints.'
  },
  puffball: {
    id: 'puffball', tab: 'dwellings', verb: 'stamp', name: 'Puffball Silo',
    verbLabel: 'Stamp & Rotate', radius: 28, beds: 0, maxTier: 1,
    cost: { mortar: 5, sap: 3 },
    desc: "Flood-sealed dry storage. Boosts Pip's courier haul yield (+1 Mortar & Brass per trip)."
  },
  shelf_bridge: {
    id: 'shelf_bridge', tab: 'bridges', verb: 'span', name: 'Shelf-Bracket Bridge',
    verbLabel: 'Two-Point Span', maxSpan: 340, minSpan: 75,
    cost: { mortar: 4, sap: 4 },
    desc: 'Anchor → Pull → Release across cliffs or the ravine. Snaps magnetically to glowing amber anchor ledges so Pip can run supply lines.'
  },
  dew_aqueduct: {
    id: 'dew_aqueduct', tab: 'aqueducts', verb: 'spline', name: 'Dew Aqueduct',
    verbLabel: 'Gravity Spline', maxSeg: 145,
    cost: { mortar: 2, sap: 2 },
    desc: 'Click node-to-node downhill from the NW Sap Spring into your village. Uphill segments flash a dry-droplet icon unless boosted by a Wind Bark-Mill.'
  },
  bark_mill: {
    id: 'bark_mill', tab: 'aqueducts', verb: 'stamp', name: 'Wind Bark-Mill',
    verbLabel: 'Stamp & Rotate', radius: 28, beds: 0, maxTier: 1, pumpRadius: 230,
    cost: { mortar: 6, sap: 4, brass: 2 },
    desc: 'Wind-powered pump that allows Dew Aqueduct segments within its blue aura to flow uphill!'
  },
  resin_lamp: {
    id: 'resin_lamp', tab: 'wards', verb: 'stamp', name: 'Resin Lamp',
    verbLabel: 'Stamp & Rotate', radius: 17, beds: 0, maxTier: 1, lightRadius: 195,
    cost: { mortar: 3, sap: 3 },
    desc: 'Casts a warm amber glow at dusk & night, pushing back darkness and deterring nocturnal prowlers.'
  },
  snare_post: {
    id: 'snare_post', tab: 'wards', verb: 'stamp', name: 'Orb-Weaver Snare',
    verbLabel: 'Stamp & Rotate', radius: 20, beds: 0, maxTier: 1, range: 175,
    cost: { mortar: 4, sap: 2, brass: 2 },
    desc: 'Automated silk ward-turret that launches rooting webs at dusk wasps and shadow-mites approaching camp.'
  }
};

// =========================================================================
// 2. WORLD MAP & 2.5D HEIGHTFIELD
// =========================================================================
const WorldMap = (() => {
  const smoothstep = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  const gauss = (x, y, cx, cy, rx, ry) => {
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    return Math.exp(-(dx * dx + dy * dy));
  };

  function ravineCenterX(y) {
    return 1235 + Math.sin(y * 0.0052) * 72 + Math.cos(y * 0.0024) * 34;
  }

  function getElevation(x, y) {
    let e = 1.38 + Math.sin(x * 0.0042) * 0.04 + Math.cos(y * 0.0051) * 0.04;
    const plateau = gauss(x, y, 760, 620, 355, 290);
    e += smoothstep(0.18, 0.72, plateau) * 0.72;

    // Smooth dome centered on Sap Spring so aqueducts flow strictly downhill to Hearth
    e += gauss(x, y, 405, 305, 260, 220) * 1.65;

    const eastLedge = gauss(x, y, 1625, 600, 310, 320);
    e += smoothstep(0.16, 0.68, eastLedge) * 0.85;

    const southBasin = gauss(x, y, 680, 1080, 280, 160);
    e -= smoothstep(0.12, 0.75, southBasin) * 0.92;

    const rc = ravineCenterX(y);
    const distRavine = Math.abs(x - rc);
    const ravineMask = 1 - smoothstep(42, 128, distRavine);
    e = e * (1 - ravineMask * 0.84) + 0.16 * ravineMask;

    const edge = Math.min(Math.min(x, WORLD_W - x), Math.min(y, WORLD_H - y));
    if (edge < 80) e += (1 - edge / 80) * 0.35;

    return Math.max(0.05, Math.min(3.5, e));
  }

  function isWater(x, y) { return getElevation(x, y) < 0.56; }
  function isFloodZone(x, y) { return getElevation(x, y) < FLOOD_LEVEL; }

  // All 8 ravine anchors sit on verified solid dry banks (e >= 1.28) with ~244u span
  const anchorNodes = [
    { id: 'a_w1', x: 1179, y: 455, label: 'Moss Bank North' },
    { id: 'a_w2', x: 1126, y: 585, label: 'Ravine Lip West' },
    { id: 'a_w3', x: 1065, y: 725, label: 'Root Overhang West' },
    { id: 'a_w4', x: 1023, y: 895, label: 'Fallen Log Lip' },
    { id: 'a_e1', x: 1423, y: 455, label: 'Bottle-Cap Bank' },
    { id: 'a_e2', x: 1370, y: 585, label: 'Thermos Ledge' },
    { id: 'a_e3', x: 1309, y: 725, label: 'Glass Rim East' },
    { id: 'a_e4', x: 1267, y: 895, label: 'Scrap Terrace South' },
    { id: 'a_s1', x: 520, y: 390, label: 'Sap Terrace Lip' }
  ];

  const sapSpring = { x: 405, y: 305, radius: 44 };
  const hearthPos = { x: 760, y: 590 };
  const scrapCachePos = { x: 1605, y: 575 };

  const landmarks = [
    { type: 'thermos_dome', x: 1645, y: 520, r: 78 },
    { type: 'bottle_cap', x: 1455, y: 625, r: 22 },
    { type: 'bottle_cap', x: 1510, y: 650, r: 20 },
    { type: 'fallen_log', x: 895, y: 920, angle: -0.22, len: 150 },
    { type: 'brass_pin', x: 1560, y: 485, angle: 0.7 },
    { type: 'brass_pin', x: 1695, y: 660, angle: -0.45 }
  ];

  const flora = [];
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 210; i++) {
    const fx = 90 + rand() * (WORLD_W - 180);
    const fy = 90 + rand() * (WORLD_H - 180);
    const fe = getElevation(fx, fy);
    if (fe < 0.65) continue;
    if (Math.hypot(fx - hearthPos.x, fy - hearthPos.y) < 110) continue;
    if (Math.hypot(fx - sapSpring.x, fy - sapSpring.y) < 75) continue;
    flora.push({
      x: fx, y: fy, e: fe,
      kind: rand() < 0.45 ? 'fern' : rand() < 0.78 ? 'clover' : 'tiny_shroom',
      scale: 0.65 + rand() * 0.7,
      phase: rand() * Math.PI * 2,
      tint: rand()
    });
  }

  const TERRAIN_PAD_TOP = 96;
  let terrainCanvas = null;
  let floodOverlayCanvas = null;

  function bakeTerrain() {
    const scale = 0.5;
    const w = Math.floor(WORLD_W * scale);
    const h = Math.floor((WORLD_H + TERRAIN_PAD_TOP) * scale);
    terrainCanvas = document.createElement('canvas');
    terrainCanvas.width = w; terrainCanvas.height = h;
    const ctx = terrainCanvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const data = img.data;

    floodOverlayCanvas = document.createElement('canvas');
    floodOverlayCanvas.width = w; floodOverlayCanvas.height = h;
    const fctx = floodOverlayCanvas.getContext('2d');
    const fimg = fctx.createImageData(w, h);
    const fdata = fimg.data;

    const step = 1 / scale;
    for (let py = 0; py < h; py++) {
      const projY = py * step - TERRAIN_PAD_TOP;
      for (let px = 0; px < w; px++) {
        const wx = px * step;
        // Invert 2.5D vertical lift (projY = wy - e * ELEV_SCALE) so terrain aligns 1:1 with entities
        let wy = projY + 1.6 * ELEV_SCALE;
        wy = projY + getElevation(wx, Math.max(0, Math.min(WORLD_H, wy))) * ELEV_SCALE;
        wy = projY + getElevation(wx, Math.max(0, Math.min(WORLD_H, wy))) * ELEV_SCALE;
        const clampedY = Math.max(0, Math.min(WORLD_H, wy));

        const e = getElevation(wx, clampedY);
        const eN = getElevation(wx, Math.max(0, clampedY - 6));
        const eW = getElevation(Math.max(0, wx - 6), clampedY);
        const eS = getElevation(wx, Math.min(WORLD_H, clampedY + 8));
        const idx = (py * w + px) * 4;
        const grain = (Math.sin(wx * 0.09) * Math.cos(clampedY * 0.09) + Math.sin((wx + clampedY) * 0.045)) * 7;

        let r, g, b;
        if (e < 0.52) {
          const depth = e / 0.52;
          r = 34 + depth * 22; g = 88 + depth * 42; b = 98 + depth * 40;
        } else if (e < 0.85) {
          const t = (e - 0.52) / 0.33;
          r = 56 + t * 22 + grain * 0.6; g = 72 + t * 26 + grain * 0.6; b = 62 + t * 14 + grain * 0.4;
        } else if (e < 1.12) {
          r = 62 + grain; g = 94 + grain; b = 60 + grain * 0.5;
        } else if (e < 1.85) {
          const t = (e - 1.12) / 0.73;
          r = 60 + t * 18 + grain; g = 98 + t * 24 + grain; b = 56 + t * 10 + grain * 0.5;
        } else if (e < 2.55) {
          const eastTint = smoothstep(1300, 1520, wx);
          r = 82 + eastTint * 16 + grain; g = 124 - eastTint * 4 + grain; b = 66 + eastTint * 8 + grain * 0.5;
        } else {
          r = 96 + grain; g = 138 + grain; b = 76 + grain * 0.5;
        }

        const tier = Math.floor(e * 2.5);
        const tierS = Math.floor(eS * 2.5);
        const tierN = Math.floor(eN * 2.5);
        const shade = (e - eN) * 32 + (e - eW) * 26;
        r += shade; g += shade; b += shade * 0.7;

        if (tier > tierS && e >= 0.55) {
          r = r * 0.55 + 38; g = g * 0.52 + 28; b = b * 0.52 + 20;
        } else if (tier > tierN && e >= 0.65) {
          r += 22; g += 24; b += 14;
        }

        const frac = (e * 2.5) % 1;
        if (frac < 0.045 && e > 0.62) { r -= 14; g -= 14; b -= 10; }

        data[idx] = Math.max(0, Math.min(255, r));
        data[idx + 1] = Math.max(0, Math.min(255, g));
        data[idx + 2] = Math.max(0, Math.min(255, b));
        data[idx + 3] = 255;

        if (e < FLOOD_LEVEL && e >= 0.45) {
          const nearEdge = Math.abs(e - FLOOD_LEVEL) < 0.055;
          fdata[idx] = nearEdge ? 140 : 62;
          fdata[idx + 1] = nearEdge ? 236 : 196;
          fdata[idx + 2] = nearEdge ? 245 : 216;
          fdata[idx + 3] = nearEdge ? 190 : 64;
        } else {
          fdata[idx + 3] = 0;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    fctx.putImageData(fimg, 0, 0);
  }

  return {
    TERRAIN_PAD_TOP,
    getElevation, isWater, isFloodZone, ravineCenterX,
    anchorNodes, sapSpring, hearthPos, scrapCachePos, landmarks, flora,
    bakeTerrain,
    getTerrainCanvas: () => terrainCanvas,
    getFloodOverlayCanvas: () => floodOverlayCanvas
  };
})();

// =========================================================================
// 3. GAME STATE & INITIALIZATION
// =========================================================================
const state = {
  started: false,
  selectedArch: 'fairy',
  timeOfDay: 0.24,
  dayCount: 1,
  duskWaveSpawned: false,
  festivalUnlocked: false,

  cloudUser: null,
  cloudSaves: [],
  activeSaveSlotId: null,

  resources: { dew: 18, mortar: 16, sap: 12, brass: 4 },

  player: {
    x: 755, y: 678, vx: 0, vy: 0, facing: 0,
    hp: 100, maxHp: 100, stam: 100, maxStam: 100,
    dashTimer: 0, shotCd: 0, flashCd: 0, smokeCd: 0, snareCd: 0,
    harvestedCount: 0, prowlersRepelled: 0,
    bobPhase: 0
  },

  companion: { x: 718, y: 660, vx: 0, vy: 0, phase: 0 },

  courier: {
    name: 'Pip', x: 868, y: 616,
    mode: 'idle', carrying: false, tripsCompleted: 0, waitTimer: 0
  },

  elder: { x: 666, y: 632, name: 'Elder Moss-Cap' },
  camera: { x: 760, y: 620, zoom: 1.0, targetZoom: 1.0 },

  buildMode: false,
  buildTab: 'dwellings',
  selectedBlueprint: 'red_cap',
  snapGrid: true,
  roofPeek: false,
  showFloodOverlay: true,
  deconstructMode: false,
  rotationDeg: 0,
  uprootingId: null,
  inspectedBuildingId: null,
  spanStart: null,
  splineNodes: [],

  buildings: [],
  bridges: [],
  aqueducts: [],
  resourceNodes: [],
  projectiles: [],
  traps: [],
  smokeClouds: [],
  enemies: [],
  particles: [],
  floatingTexts: [],

  quest: {
    foraged: false,
    dryHouse: false,
    aqueductConnected: false,
    bridgeBuilt: false,
    courierDelivered: false,
    lampLit: false,
    duskSurvived: false
  },

  input: {
    keys: {},
    mouseScreenX: 0, mouseScreenY: 0,
    mouseWorldX: 760, mouseWorldY: 620
  }
};

let nextUid = 1;
const uid = (prefix) => `${prefix}_${nextUid++}`;

function initWorldEntities() {
  state.buildings = [
    {
      id: 'hearth_main', type: 'hearth', name: 'Lone Hearth-Cap',
      x: WorldMap.hearthPos.x, y: WorldMap.hearthPos.y,
      rot: 0, tier: 1, radius: 42, beds: 1, lightRadius: 210,
      e: WorldMap.getElevation(WorldMap.hearthPos.x, WorldMap.hearthPos.y),
      hasWater: false
    }
  ];
  state.bridges = [];
  state.aqueducts = [];
  state.traps = [];
  state.smokeClouds = [];
  state.enemies = [];
  state.projectiles = [];

  state.resourceNodes = [
    { id: uid('n'), kind: 'mortar', x: 605, y: 690, amount: 5, max: 5, regen: 0 },
    { id: uid('n'), kind: 'mortar', x: 890, y: 500, amount: 5, max: 5, regen: 0 },
    { id: uid('n'), kind: 'mortar', x: 960, y: 740, amount: 6, max: 6, regen: 0 },
    { id: uid('n'), kind: 'sap', x: 635, y: 515, amount: 4, max: 4, regen: 0 },
    { id: uid('n'), kind: 'sap', x: 850, y: 765, amount: 4, max: 4, regen: 0 },
    { id: uid('n'), kind: 'sap', x: 525, y: 420, amount: 5, max: 5, regen: 0 },
    { id: uid('n'), kind: 'dew', x: 465, y: 345, amount: 6, max: 6, regen: 0 },
    { id: uid('n'), kind: 'dew', x: 745, y: 845, amount: 5, max: 5, regen: 0 },
    { id: uid('n'), kind: 'brass', x: 915, y: 885, amount: 3, max: 3, regen: 0 },
    { id: uid('n'), kind: 'brass', x: 1525, y: 560, amount: 6, max: 6, regen: 0 },
    { id: uid('n'), kind: 'brass', x: 1655, y: 635, amount: 6, max: 6, regen: 0 },
    { id: uid('n'), kind: 'mortar', x: 1545, y: 710, amount: 6, max: 6, regen: 0 }
  ];
}

// =========================================================================
// 4. HELPERS & EFFECTS
// =========================================================================
function addFloatText(x, y, text, color = '#eef3e6') {
  state.floatingTexts.push({ x, y, text, color, life: 1.5, maxLife: 1.5 });
}

function spawnParticles(x, y, color, count = 8, speed = 65, size = 3.2) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = speed * (0.35 + Math.random() * 0.8);
    state.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 12,
      color, size: size * (0.7 + Math.random() * 0.6),
      life: 0.45 + Math.random() * 0.4, maxLife: 0.85
    });
  }
}

function getDiscountedCost(baseCost) {
  const arch = ARCHETYPES[state.selectedArch];
  const out = {};
  for (const [k, v] of Object.entries(baseCost)) {
    out[k] = k === 'mortar' ? Math.max(1, Math.round(v * arch.buildDiscount)) : v;
  }
  return out;
}

function canAfford(cost) {
  return Object.entries(cost).every(([k, v]) => (state.resources[k] || 0) >= v);
}

function spendResources(cost) {
  for (const [k, v] of Object.entries(cost)) {
    state.resources[k] = Math.max(0, (state.resources[k] || 0) - v);
  }
}

function refundResources(cost) {
  for (const [k, v] of Object.entries(cost)) {
    state.resources[k] = (state.resources[k] || 0) + v;
  }
}

function showDialogue(speaker, text, avatar = '🍄') {
  const el = document.getElementById('dialogue-banner');
  document.getElementById('dlg-speaker').textContent = speaker;
  document.getElementById('dlg-text').textContent = text;
  document.getElementById('dlg-avatar').textContent = avatar;
  el.classList.add('visible');
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return { dist: Math.hypot(px - x1, py - y1), t: 0 };
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return { dist: Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)), t };
}

function isPointOnBridge(x, y) {
  for (const br of state.bridges) {
    if (distToSegment(x, y, br.x1, br.y1, br.x2, br.y2).dist < 26) return br;
  }
  return null;
}

function isNearBarkMill(x, y) {
  return state.buildings.some(
    (b) => b.type === 'bark_mill' && Math.hypot(b.x - x, b.y - y) <= BLUEPRINTS.bark_mill.pumpRadius
  );
}

function getCurrentTierLabel() {
  const totalBeds = state.buildings.reduce((s, b) => s + (b.beds || 0), 0);
  if (state.quest.duskSurvived && totalBeds >= 3) return 'Moss Hamlet';
  if (totalBeds >= 3) return 'Growing Camp';
  return 'Refugee Camp';
}

// =========================================================================
// 5. BUILD SYSTEM
// =========================================================================
const BuildSystem = (() => {
  function snapPos(x, y) {
    if (!state.snapGrid) return { x, y };
    const g = 28;
    return { x: Math.round(x / g) * g, y: Math.round(y / g) * g };
  }

  function snapBridgeAnchor(x, y) {
    let best = null, bestD = 54;
    for (const a of WorldMap.anchorNodes) {
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bestD) { bestD = d; best = { x: a.x, y: a.y, anchorId: a.id, label: a.label, snapped: true }; }
    }
    for (const b of state.buildings) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < b.radius + 26 && d < bestD) {
        bestD = d;
        best = { x: b.x, y: b.y, anchorId: b.id, label: b.name, snapped: true };
      }
    }
    return best || { x, y, anchorId: null, label: 'Free Anchor', snapped: false };
  }

  function evaluateStamp(bpId, rawX, rawY, rotDeg, ignoreId = null) {
    const bp = BLUEPRINTS[bpId];
    const pos = snapPos(rawX, rawY);
    const x = Math.max(80, Math.min(WORLD_W - 80, pos.x));
    const y = Math.max(80, Math.min(WORLD_H - 80, pos.y));
    const e = WorldMap.getElevation(x, y);
    const r = bp.radius;

    let flatSamples = 0;
    let waterHit = WorldMap.isWater(x, y);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const sx = x + Math.cos(a) * r * 0.85;
      const sy = y + Math.sin(a) * r * 0.85;
      const se = WorldMap.getElevation(sx, sy);
      if (se < 0.56) waterHit = true;
      if (Math.abs(se - e) < 0.24) flatSamples++;
    }
    const contactPct = Math.round((flatSamples / 8) * 100);

    const rad = (rotDeg * Math.PI) / 180;
    const doorX = x + Math.cos(rad + Math.PI * 0.5) * (r + 18);
    const doorY = y + Math.sin(rad + Math.PI * 0.5) * (r + 18);
    const doorElev = WorldMap.getElevation(doorX, doorY);
    const doorBlocked = Math.abs(doorElev - e) > 0.36 || WorldMap.isWater(doorX, doorY);

    let overlap = Math.hypot(x - WorldMap.sapSpring.x, y - WorldMap.sapSpring.y) < r + WorldMap.sapSpring.radius + 8;
    for (const b of state.buildings) {
      if (b.id === ignoreId) continue;
      if (Math.hypot(b.x - x, b.y - y) < b.radius + r + 10) overlap = true;
    }

    const inFlood = WorldMap.isFloodZone(x, y);
    const cost = ignoreId ? {} : getDiscountedCost(bp.cost);
    const affordable = ignoreId ? true : canAfford(cost);

    let valid = true, severity = 'ok', reason = `Valid dry ground • ${contactPct}% contact`;
    if (waterHit) { valid = false; severity = 'err'; reason = 'Blocked: Open ravine water'; }
    else if (overlap) { valid = false; severity = 'err'; reason = 'Blocked: Overlaps existing structure or spring'; }
    else if (inFlood && bpId !== 'puffball' && bpId !== 'resin_lamp') { valid = false; severity = 'err'; reason = 'Spring Flood Zone! Place on higher moss plateau'; }
    else if (contactPct < 75) { valid = false; severity = 'warn'; reason = `Slope too steep (${contactPct}% contact; need ≥75%)`; }
    else if (doorBlocked && bpId === 'red_cap') { severity = 'warn'; reason = 'Doorway faces steep drop — press Q/E to rotate'; }
    else if (!affordable) { valid = false; severity = 'err'; reason = 'Missing resources (still previewing layout)'; }

    return { x, y, e, r, doorX, doorY, doorBlocked, inFlood, contactPct, valid, severity, reason, cost, affordable };
  }

  function evaluateBridgeSpan(start, rawEndX, rawEndY) {
    const end = snapBridgeAnchor(rawEndX, rawEndY);
    const bp = BLUEPRINTS.shelf_bridge;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    const e1 = WorldMap.getElevation(start.x, start.y);
    const e2 = WorldMap.getElevation(end.x, end.y);
    const longSpan = len > 245;
    const cost = getDiscountedCost({
      mortar: bp.cost.mortar + (longSpan ? 2 : 0),
      sap: bp.cost.sap + (longSpan ? 2 : 0)
    });
    const affordable = canAfford(cost);

    let valid = true, tension = 'ok', reason = `Solid bracket span (${Math.round(len)}u)`;
    if (len < bp.minSpan) { valid = false; tension = 'err'; reason = 'Span too short — pull across the gap'; }
    else if (len > bp.maxSpan) { valid = false; tension = 'err'; reason = `Exceeds max bracket span (${Math.round(len)}/${bp.maxSpan}u)`; }
    else if (WorldMap.isWater(start.x, start.y) || WorldMap.isWater(end.x, end.y)) { valid = false; tension = 'err'; reason = 'Anchors must rest on solid bank ledges'; }
    else if (!affordable) { valid = false; tension = 'err'; reason = 'Not enough Mortar or Sap for this span'; }
    else if (longSpan) { tension = 'warn'; reason = `High-tension long span (${Math.round(len)}u) • +2 Mortar/Sap`; }
    else if (start.snapped && end.snapped) { reason = `Magnetic lock: ${start.label} ↔ ${end.label}`; }

    const spansRavine = (start.x < 1200 && end.x > 1310) || (end.x < 1200 && start.x > 1310);
    return { start, end, len, e1, e2, valid, tension, reason, cost, spansRavine };
  }

  function evaluateNextSplineNode(wx, wy) {
    const nodes = state.splineNodes;
    const e = WorldMap.getElevation(wx, wy);

    if (nodes.length === 0) {
      const dSpring = Math.hypot(wx - WorldMap.sapSpring.x, wy - WorldMap.sapSpring.y);
      if (dSpring < 95) {
        return {
          x: WorldMap.sapSpring.x + 28, y: WorldMap.sapSpring.y + 24,
          e: WorldMap.getElevation(WorldMap.sapSpring.x + 28, WorldMap.sapSpring.y + 24),
          fromSpring: true, valid: true, pumped: false,
          reason: 'Locked to Sap Spring source! Click downhill nodes toward camp.'
        };
      }
      for (const aq of state.aqueducts) {
        const last = aq.nodes[aq.nodes.length - 1];
        if (aq.hydrated && Math.hypot(wx - last.x, wy - last.y) < 55) {
          return { x: last.x, y: last.y, e: last.e, fromSpring: true, valid: true, pumped: false, reason: 'Branching from hydrated aqueduct! Route downhill.' };
        }
      }
      return { x: wx, y: wy, e, fromSpring: false, valid: true, pumped: false, reason: 'Tip: Start at the glowing NW Sap Spring for downhill water flow!' };
    }

    const prev = nodes[nodes.length - 1];
    const segLen = Math.hypot(wx - prev.x, wy - prev.y);
    const pumped = isNearBarkMill(wx, wy) || isNearBarkMill(prev.x, prev.y);
    const uphill = (e > prev.e + 0.14) && !pumped;
    const tooLong = segLen > BLUEPRINTS.dew_aqueduct.maxSeg;

    let valid = !uphill && !tooLong && segLen > 24;
    let reason = pumped ? 'Wind Bark-Mill Pump active — uphill flow boosted!' : 'Downhill gravity flow OK';
    if (uphill) reason = 'Dry Droplet! Routing uphill without a Wind Bark-Mill Pump';
    else if (tooLong) reason = 'Reed segment too long — place an intermediate node';
    else if (segLen <= 24) reason = 'Move cursor further to place next reed node';

    return { x: wx, y: wy, e, valid, uphill, pumped, tooLong, segLen, reason };
  }

  function refreshAqueductNetwork() {
    let campHydrated = false;
    for (const aq of state.aqueducts) {
      let flowing = aq.fromSpring;
      for (let i = 1; i < aq.nodes.length; i++) {
        const a = aq.nodes[i - 1], b = aq.nodes[i];
        const pumped = isNearBarkMill(a.x, a.y) || isNearBarkMill(b.x, b.y);
        const uphill = (b.e > a.e + 0.14) && !pumped;
        b.uphill = uphill;
        if (uphill) flowing = false;
        b.flowing = flowing;
      }
      aq.hydrated = flowing;
      if (flowing) {
        const end = aq.nodes[aq.nodes.length - 1];
        for (const b of state.buildings) {
          if (Math.hypot(end.x - b.x, end.y - b.y) < 155) {
            b.hasWater = true;
            campHydrated = true;
          }
        }
      }
    }
    if (campHydrated && !state.quest.aqueductConnected) {
      state.quest.aqueductConnected = true;
      addFloatText(WorldMap.hearthPos.x, WorldMap.hearthPos.y - 50, 'Fresh Dew Flowing! +Dew Income', '#7be9f0');
      showDialogue('Elder Moss-Cap', 'Hear that trickle? Cool spring dew right at our doorstep! Now span the eastern ravine with a Shelf-Bracket Bridge so Pip can haul brass salvage.', '💧');
      UI.updateQuestTracker();
    }
  }

  function commitSpline() {
    if (state.splineNodes.length < 2) {
      state.splineNodes = [];
      UI.updateSplineBar();
      return;
    }
    const cost = getDiscountedCost({
      mortar: Math.max(2, Math.ceil(state.splineNodes.length * 0.8)),
      sap: Math.max(2, Math.ceil(state.splineNodes.length * 0.8))
    });
    if (!canAfford(cost)) {
      addFloatText(state.player.x, state.player.y - 30, 'Need more Mortar/Sap!', '#e56a54');
      return;
    }
    spendResources(cost);
    const nodes = state.splineNodes.map((n, idx) => ({
      x: n.x, y: n.y, e: n.e, uphill: !!n.uphill, flowing: idx === 0 ? !!n.fromSpring : !n.uphill
    }));
    state.aqueducts.push({
      id: uid('aq'),
      fromSpring: !!state.splineNodes[0].fromSpring,
      nodes, cost, hydrated: false
    });
    state.splineNodes = [];
    refreshAqueductNetwork();
    UI.updateSplineBar();
    UI.updateResourceHUD();
    spawnParticles(nodes[nodes.length - 1].x, nodes[nodes.length - 1].y, '#6de0e8', 12, 70);
  }

  function handleWorldClick(wx, wy) {
    UI.closeBuildingMenu();

    if (state.deconstructMode) {
      for (let i = state.buildings.length - 1; i >= 0; i--) {
        const b = state.buildings[i];
        if (b.id === 'hearth_main') continue;
        if (Math.hypot(b.x - wx, b.y - wy) < b.radius + 10) {
          refundResources(b.cost || {});
          state.buildings.splice(i, 1);
          addFloatText(b.x, b.y - 25, '100% Refunded', '#a8e59b');
          spawnParticles(b.x, b.y, '#d79c6d', 10, 60);
          refreshAqueductNetwork();
          UI.updateResourceHUD();
          return;
        }
      }
      for (let i = state.bridges.length - 1; i >= 0; i--) {
        const br = state.bridges[i];
        if (distToSegment(wx, wy, br.x1, br.y1, br.x2, br.y2).dist < 22) {
          refundResources(br.cost || {});
          state.bridges.splice(i, 1);
          addFloatText(wx, wy - 20, 'Bridge Refunded', '#a8e59b');
          UI.updateResourceHUD();
          return;
        }
      }
      for (let i = state.aqueducts.length - 1; i >= 0; i--) {
        const aq = state.aqueducts[i];
        let hit = false;
        for (let j = 1; j < aq.nodes.length; j++) {
          if (distToSegment(wx, wy, aq.nodes[j - 1].x, aq.nodes[j - 1].y, aq.nodes[j].x, aq.nodes[j].y).dist < 18) hit = true;
        }
        if (hit) {
          refundResources(aq.cost || {});
          state.aqueducts.splice(i, 1);
          addFloatText(wx, wy - 20, 'Aqueduct Refunded', '#a8e59b');
          refreshAqueductNetwork();
          UI.updateResourceHUD();
          return;
        }
      }
      return;
    }

    if (state.uprootingId) {
      const b = state.buildings.find((item) => item.id === state.uprootingId);
      if (b) {
        const res = evaluateStamp(b.type, wx, wy, state.rotationDeg, b.id);
        if (res.valid) {
          b.x = res.x; b.y = res.y; b.e = res.e; b.rot = state.rotationDeg;
          state.uprootingId = null;
          addFloatText(b.x, b.y - 32, 'Relocated (Free!)', '#9ae88c');
          spawnParticles(b.x, b.y, '#9ae88c', 10, 55);
          refreshAqueductNetwork();
        } else {
          addFloatText(wx, wy - 24, res.reason, '#e56a54');
        }
      }
      return;
    }

    const bp = BLUEPRINTS[state.selectedBlueprint];

    if (bp.verb === 'stamp') {
      for (const b of state.buildings) {
        if (b.id === 'hearth_main') continue;
        if (Math.hypot(b.x - wx, b.y - wy) < b.radius * 0.92) {
          UI.openBuildingMenu(b);
          return;
        }
      }
      const res = evaluateStamp(bp.id, wx, wy, state.rotationDeg);
      if (!res.valid) {
        addFloatText(res.x, res.y - 26, res.reason, '#e56a54');
        return;
      }
      spendResources(res.cost);
      const built = {
        id: uid('bld'), type: bp.id, name: bp.name,
        x: res.x, y: res.y, e: res.e, rot: state.rotationDeg,
        tier: 1, radius: bp.radius, beds: bp.beds || 0,
        lightRadius: bp.lightRadius || 0, range: bp.range || 0,
        fireCd: 0, cost: res.cost, hasWater: false
      };
      state.buildings.push(built);
      spawnParticles(built.x, built.y, '#e8c87a', 14, 75);
      addFloatText(built.x, built.y - 34, `Built ${bp.name}!`, '#b7f2ab');

      if (bp.id === 'red_cap' && !state.quest.dryHouse) {
        state.quest.dryHouse = true;
        showDialogue('Elder Moss-Cap', 'A sturdy dry Red Cap above the tide line! Next, tap Aqueducts and route hollowed reeds downhill from the NW Sap Spring.', '🏡');
      }
      if ((bp.id === 'resin_lamp' || bp.id === 'snare_post') && !state.quest.lampLit) {
        state.quest.lampLit = true;
        showDialogue('Elder Moss-Cap', "That warm resin glow keeps the dusk crawlers cautious. When you're ready, hit 'Skip to Dusk' or wait for sunset to test our perimeter!", '🕯️');
      }
      refreshAqueductNetwork();
      UI.updateResourceHUD();
      UI.updateQuestTracker();
      return;
    }

    if (bp.verb === 'span') {
      if (!state.spanStart) {
        const anchor = snapBridgeAnchor(wx, wy);
        if (WorldMap.isWater(anchor.x, anchor.y)) {
          addFloatText(wx, wy - 20, 'Pick a solid bank ledge first!', '#e56a54');
          return;
        }
        state.spanStart = anchor;
        addFloatText(anchor.x, anchor.y - 24, 'Anchor Set — Pull to target bank', '#f0bc5e');
        UI.updateSplineBar();
      } else {
        const res = evaluateBridgeSpan(state.spanStart, wx, wy);
        if (!res.valid) {
          addFloatText(wx, wy - 24, res.reason, '#e56a54');
          return;
        }
        spendResources(res.cost);
        const br = {
          id: uid('br'),
          x1: res.start.x, y1: res.start.y, e1: res.e1,
          x2: res.end.x, y2: res.end.y, e2: res.e2,
          len: res.len, cost: res.cost, spansRavine: res.spansRavine
        };
        state.bridges.push(br);
        state.spanStart = null;
        spawnParticles((br.x1 + br.x2) / 2, (br.y1 + br.y2) / 2, '#e5be70', 16, 80);
        addFloatText((br.x1 + br.x2) / 2, (br.y1 + br.y2) / 2 - 26, 'Shelf-Bracket Bridge Built!', '#b7f2ab');

        if (br.spansRavine && !state.quest.bridgeBuilt) {
          state.quest.bridgeBuilt = true;
          showDialogue('Pip the Dormouse', "Squeak! A real bracket bridge across the creek! I'm strapping on my pack—heading to the Thermos Dome cache right now!", '🐭');
        }
        UI.updateSplineBar();
        UI.updateResourceHUD();
        UI.updateQuestTracker();
      }
      return;
    }

    if (bp.verb === 'spline') {
      const check = evaluateNextSplineNode(wx, wy);
      if (state.splineNodes.length > 0 && check.tooLong) {
        addFloatText(wx, wy - 24, check.reason, '#e56a54');
        return;
      }
      if (state.splineNodes.length > 0 && check.segLen <= 24) {
        commitSpline();
        return;
      }
      state.splineNodes.push(check);
      if (check.uphill) addFloatText(check.x, check.y - 26, 'Uphill — Dry Droplet!', '#e56a54');
      else spawnParticles(check.x, check.y, '#6de0e8', 6, 40, 2.5);
      UI.updateSplineBar();
    }
  }

  return {
    snapPos, snapBridgeAnchor, evaluateStamp, evaluateBridgeSpan,
    evaluateNextSplineNode, refreshAqueductNetwork, commitSpline, handleWorldClick
  };
})();

// =========================================================================
// 6. SIMULATION
// =========================================================================
const Simulation = (() => {
  let dewIncomeTimer = 0;

  function triggerDash() {
    const p = state.player;
    const arch = ARCHETYPES[state.selectedArch];
    if (p.dashTimer > 0 || p.stam < arch.dashCost) return;
    p.stam -= arch.dashCost;
    p.dashTimer = 0.24;

    let dx = (state.input.keys['KeyD'] || state.input.keys['ArrowRight'] ? 1 : 0)
           - (state.input.keys['KeyA'] || state.input.keys['ArrowLeft'] ? 1 : 0);
    let dy = (state.input.keys['KeyS'] || state.input.keys['ArrowDown'] ? 1 : 0)
           - (state.input.keys['KeyW'] || state.input.keys['ArrowUp'] ? 1 : 0);
    if (dx === 0 && dy === 0) { dx = Math.cos(p.facing); dy = Math.sin(p.facing); }
    else { const l = Math.hypot(dx, dy); dx /= l; dy /= l; }

    p.vx = dx * arch.dashSpeed;
    p.vy = dy * arch.dashSpeed;
    spawnParticles(p.x, p.y, arch.id === 'fairy' ? '#95eff5' : '#c7e8b2', 10, 75, 3);
    if (arch.id === 'sporeling') state.smokeClouds.push({ x: p.x, y: p.y, r: 62, life: 2.6, maxLife: 2.6 });
  }

  function shootSlingshot(tx, ty) {
    const p = state.player;
    const arch = ARCHETYPES[state.selectedArch];
    if (p.shotCd > 0) return;
    p.shotCd = arch.shotCd;
    const ang = Math.atan2(ty - p.y, tx - p.x);
    p.facing = ang;
    state.projectiles.push({
      x: p.x + Math.cos(ang) * 14, y: p.y + Math.sin(ang) * 14,
      vx: Math.cos(ang) * 470, vy: Math.sin(ang) * 470,
      life: 0.95, kind: 'acorn', dmg: 22
    });
    spawnParticles(p.x + Math.cos(ang) * 14, p.y + Math.sin(ang) * 14, '#f0c86d', 4, 45, 2.2);
  }

  function useGadget(slot) {
    const p = state.player;
    const arch = ARCHETYPES[state.selectedArch];
    const hasWorkshop = state.buildings.some((b) => b.type === 'inkcap');
    const cdMult = arch.gadgetCdMult * (hasWorkshop ? 0.8 : 1.0);

    if (slot === 1 && p.flashCd <= 0) {
      p.flashCd = 5.5 * cdMult;
      spawnParticles(p.x, p.y, '#ffe48a', 24, 150, 4);
      addFloatText(p.x, p.y - 34, '✦ Lantern-Flash!', '#ffe48a');
      for (const e of state.enemies) {
        if (Math.hypot(e.x - p.x, e.y - p.y) < 185) {
          e.stunTimer = 3.2; e.hp -= 12;
          spawnParticles(e.x, e.y, '#fff0a8', 8, 65, 3);
        }
      }
    } else if (slot === 2 && p.smokeCd <= 0) {
      p.smokeCd = 7.0 * cdMult;
      state.smokeClouds.push({ x: p.x, y: p.y, r: 105, life: 5.5, maxLife: 5.5 });
      addFloatText(p.x, p.y - 34, 'Smoke-Poultice!', '#b9e0b1');
    } else if (slot === 3 && p.snareCd <= 0) {
      p.snareCd = 6.0 * cdMult;
      state.traps.push({ x: p.x, y: p.y, r: 30, armed: true, life: 28 });
      addFloatText(p.x, p.y - 34, 'Woven Snare Set!', '#e8dec3');
    }
  }

  function tryForageOrInteract() {
    const p = state.player;
    const arch = ARCHETYPES[state.selectedArch];

    if (Math.hypot(p.x - state.elder.x, p.y - state.elder.y) < 76) {
      if (!state.quest.dryHouse) {
        showDialogue('Elder Moss-Cap', 'Press [B] for Build Mode and stamp a Red Cap Cottage on this high moss plateau—keep it out of the cyan Spring Flood Zone!', '🍄');
      } else if (!state.quest.aqueductConnected) {
        showDialogue('Elder Moss-Cap', 'Select Dew Aqueduct in Build Mode and click from the NW Sap Spring downhill toward our Hearth-Cap.', '💧');
      } else if (!state.quest.bridgeBuilt) {
        showDialogue('Elder Moss-Cap', 'Pip is itching to salvage the Thermos Dome across the ravine! Select Shelf-Bracket Bridge and span two glowing amber anchor ledges.', '🌉');
      } else if (!state.quest.duskSurvived) {
        showDialogue('Elder Moss-Cap', "Place a Resin Lamp or Orb-Weaver Snare and hold the ridge through first dusk! You can tap 'Skip to Dusk' anytime.", '🕯️');
      } else {
        showDialogue('Elder Moss-Cap', 'Look at our thriving Moss Hamlet! Save your settlement to Cloud Saves anytime, or upgrade your Red Caps to two-story homes!', '✨');
      }
      return;
    }

    let best = null, bestD = 76;
    for (const n of state.resourceNodes) {
      if (n.amount <= 0) continue;
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < bestD) { bestD = d; best = n; }
    }
    if (best) {
      const take = Math.min(best.amount, 2);
      best.amount -= take;
      if (best.amount <= 0) best.regen = 24;

      let bonus = 0;
      if (best.kind === 'dew') bonus = arch.bonusDew;
      if (best.kind === 'brass' || best.kind === 'mortar') bonus = arch.bonusScrap;
      const total = take + bonus;
      state.resources[best.kind] += total;
      p.harvestedCount++;

      const labels = { mortar: 'Mortar', sap: 'Sap', dew: 'Dew', brass: 'Brass' };
      const colors = { mortar: '#e2ae7e', sap: '#f4c455', dew: '#70e3eb', brass: '#f1d37b' };
      addFloatText(best.x, best.y - 24, `+${total} ${labels[best.kind]}`, colors[best.kind]);
      spawnParticles(best.x, best.y, colors[best.kind], 10, 65, 3);

      if (p.harvestedCount >= 3 && !state.quest.foraged) {
        state.quest.foraged = true;
        showDialogue('Elder Moss-Cap', 'Nicely gathered! Now press [B] to open Build Mode and place a dry Red Cap Cottage on the upper ridge.', '🍄');
      }
      UI.updateResourceHUD();
      UI.updateQuestTracker();
    }
  }

  function spawnDuskWave() {
    const spawns = [
      { x: 350, y: 820, kind: 'mite' },
      { x: 930, y: 240, kind: 'wasp' },
      { x: 640, y: 1020, kind: 'mite' },
      { x: 1040, y: 940, kind: 'wasp' }
    ];
    for (const s of spawns) {
      state.enemies.push({
        id: uid('en'), kind: s.kind, x: s.x, y: s.y,
        hp: s.kind === 'wasp' ? 42 : 52, maxHp: s.kind === 'wasp' ? 42 : 52,
        speed: s.kind === 'wasp' ? 105 : 86,
        stunTimer: 0, rootTimer: 0, slowTimer: 0, hitFlash: 0, phase: Math.random() * 6
      });
    }
    showDialogue('Glimmer pings!', 'Dusk Prowlers are emerging from the dark undergrowth! Use your Acorn Slingshot (LMB), Lantern-Flash [1], and Resin Lamps to hold the ridge!', '🦋');
  }

  function updateCourier(dt) {
    const c = state.courier;
    const ravineBridge = state.bridges.find((b) => b.spansRavine);
    const statusEl = document.getElementById('hud-courier-status');

    if (!ravineBridge) {
      c.mode = 'idle';
      if (WorldMap.isWater(c.x, c.y)) {
        c.x = 868; c.y = 616;
        addFloatText(c.x, c.y - 24, 'Pip hopped home!', '#f4e5c1');
      }
      statusEl.textContent = 'Waiting for ravine bridge';
      return;
    }

    const westEnd = ravineBridge.x1 < ravineBridge.x2
      ? { x: ravineBridge.x1, y: ravineBridge.y1 }
      : { x: ravineBridge.x2, y: ravineBridge.y2 };
    const eastEnd = ravineBridge.x1 < ravineBridge.x2
      ? { x: ravineBridge.x2, y: ravineBridge.y2 }
      : { x: ravineBridge.x1, y: ravineBridge.y1 };

    const moveToward = (tx, ty, spd) => {
      const dx = tx - c.x, dy = ty - c.y;
      const d = Math.hypot(dx, dy);
      if (d < 8) return true;
      c.x += (dx / d) * spd * dt;
      c.y += (dy / d) * spd * dt;
      return false;
    };

    const speed = 112;
    if (c.mode === 'idle') { c.mode = 'to_bridge'; c.carrying = false; }
    else if (c.mode === 'to_bridge') {
      statusEl.textContent = 'Heading to bridge';
      if (moveToward(westEnd.x, westEnd.y, speed)) c.mode = 'crossing_out';
    } else if (c.mode === 'crossing_out') {
      statusEl.textContent = 'Crossing your bridge →';
      if (moveToward(eastEnd.x, eastEnd.y, speed)) c.mode = 'gathering';
    } else if (c.mode === 'gathering') {
      statusEl.textContent = 'Salvaging Thermos Dome';
      if (moveToward(WorldMap.scrapCachePos.x, WorldMap.scrapCachePos.y, speed)) {
        c.waitTimer += dt;
        if (c.waitTimer > 1.4) {
          c.waitTimer = 0; c.carrying = true; c.mode = 'crossing_back';
          addFloatText(c.x, c.y - 24, 'Pack Full!', '#f0cc75');
        }
      }
    } else if (c.mode === 'crossing_back') {
      statusEl.textContent = '← Hauling Brass & Mortar';
      if (moveToward(eastEnd.x, eastEnd.y, speed)) c.mode = 'crossing_west';
    } else if (c.mode === 'crossing_west') {
      statusEl.textContent = '← Crossing bridge with haul';
      if (moveToward(westEnd.x, westEnd.y, speed)) c.mode = 'returning';
    } else if (c.mode === 'returning') {
      statusEl.textContent = 'Delivering to Hearth';
      if (moveToward(WorldMap.hearthPos.x + 48, WorldMap.hearthPos.y + 30, speed)) {
        const siloBonus = state.buildings.some((b) => b.type === 'puffball') ? 1 : 0;
        const brassGain = 2 + siloBonus;
        const mortarGain = 2 + siloBonus;
        state.resources.brass += brassGain;
        state.resources.mortar += mortarGain;
        c.carrying = false;
        c.tripsCompleted++;
        c.mode = 'to_bridge';
        addFloatText(c.x, c.y - 28, `Pip delivered +${brassGain} Brass, +${mortarGain} Mortar!`, '#f4d17a');
        spawnParticles(c.x, c.y, '#f4d17a', 10, 60);
        if (!state.quest.courierDelivered) {
          state.quest.courierDelivered = true;
          UI.updateQuestTracker();
        }
        UI.updateResourceHUD();
      }
    }
  }

  function update(dt) {
    if (!state.started) return;

    const timeRate = state.buildMode ? 0.0012 : 0.0052;
    state.timeOfDay += dt * timeRate;
    if (state.timeOfDay >= 1.0) {
      state.timeOfDay -= 1.0;
      state.dayCount++;
      state.duskWaveSpawned = false;
      if (!state.quest.duskSurvived && state.enemies.length === 0) {
        state.quest.duskSurvived = true;
        UI.updateQuestTracker();
      }
    }

    if (state.timeOfDay >= 0.71 && state.timeOfDay < 0.92 && !state.duskWaveSpawned) {
      state.duskWaveSpawned = true;
      spawnDuskWave();
    }

    if (state.aqueducts.some((a) => a.hydrated)) {
      dewIncomeTimer += dt;
      if (dewIncomeTimer >= 6.0) {
        dewIncomeTimer = 0;
        state.resources.dew += 2;
        addFloatText(WorldMap.hearthPos.x - 10, WorldMap.hearthPos.y - 36, '+2 Spring Dew', '#71e6ef');
        UI.updateResourceHUD();
      }
    }

    const p = state.player;
    const arch = ARCHETYPES[state.selectedArch];
    p.shotCd = Math.max(0, p.shotCd - dt);
    p.flashCd = Math.max(0, p.flashCd - dt);
    p.smokeCd = Math.max(0, p.smokeCd - dt);
    p.snareCd = Math.max(0, p.snareCd - dt);
    p.hp = Math.min(p.maxHp, p.hp + dt * 1.8);

    let mx = (state.input.keys['KeyD'] || state.input.keys['ArrowRight'] ? 1 : 0)
           - (state.input.keys['KeyA'] || state.input.keys['ArrowLeft'] ? 1 : 0);
    let my = (state.input.keys['KeyS'] || state.input.keys['ArrowDown'] ? 1 : 0)
           - (state.input.keys['KeyW'] || state.input.keys['ArrowUp'] ? 1 : 0);

    if (p.dashTimer > 0) {
      p.dashTimer -= dt;
    } else {
      p.stam = Math.min(p.maxStam, p.stam + dt * 24);
      if (mx !== 0 || my !== 0) {
        const len = Math.hypot(mx, my);
        mx /= len; my /= len;
        p.facing = Math.atan2(my, mx);
        p.vx = mx * arch.speed;
        p.vy = my * arch.speed;
        p.bobPhase += dt * 12;
      } else {
        p.vx *= 0.72; p.vy *= 0.72;
      }
    }

    const nx = Math.max(60, Math.min(WORLD_W - 60, p.x + p.vx * dt));
    const ny = Math.max(60, Math.min(WORLD_H - 60, p.y + p.vy * dt));
    const onBridge = isPointOnBridge(nx, ny);
    const canGlideOver = arch.id === 'fairy' && p.dashTimer > 0;
    const inDeepWater = WorldMap.isWater(nx, ny) && !onBridge && !canGlideOver;

    if (!inDeepWater) { p.x = nx; p.y = ny; }
    else {
      if (!WorldMap.isWater(nx, p.y)) p.x = nx;
      else if (!WorldMap.isWater(p.x, ny)) p.y = ny;
    }

    state.camera.targetZoom = state.buildMode ? 0.84 : 1.02;
    state.camera.zoom += (state.camera.targetZoom - state.camera.zoom) * Math.min(1, dt * 6);
    const camTargetX = state.buildMode ? p.x + (state.input.mouseWorldX - p.x) * 0.12 : p.x;
    const camTargetY = state.buildMode ? p.y + (state.input.mouseWorldY - p.y) * 0.12 : p.y;
    state.camera.x += (camTargetX - state.camera.x) * Math.min(1, dt * 7);
    state.camera.y += (camTargetY - state.camera.y) * Math.min(1, dt * 7);

    const comp = state.companion;
    comp.phase += dt * 4.2;
    comp.x += (p.x + Math.cos(comp.phase * 0.55) * 44 - comp.x) * Math.min(1, dt * 4.5);
    comp.y += (p.y + Math.sin(comp.phase * 0.75) * 34 - 16 - comp.y) * Math.min(1, dt * 4.5);

    updateCourier(dt);

    for (const n of state.resourceNodes) {
      if (n.amount <= 0 && n.regen > 0) {
        n.regen -= dt;
        if (n.regen <= 0) n.amount = n.max;
      }
    }

    for (const b of state.buildings) {
      if (b.type !== 'snare_post') continue;
      b.fireCd = Math.max(0, (b.fireCd || 0) - dt);
      if (b.fireCd <= 0 && state.enemies.length > 0) {
        const target = state.enemies.find((e) => Math.hypot(e.x - b.x, e.y - b.y) < b.range);
        if (target) {
          b.fireCd = 2.1;
          const ang = Math.atan2(target.y - b.y, target.x - b.x);
          state.projectiles.push({
            x: b.x, y: b.y, vx: Math.cos(ang) * 340, vy: Math.sin(ang) * 340,
            life: 0.7, kind: 'silk', dmg: 14
          });
        }
      }
    }

    for (let i = state.projectiles.length - 1; i >= 0; i--) {
      const pr = state.projectiles[i];
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.life -= dt;
      let hit = false;
      for (const e of state.enemies) {
        if (Math.hypot(e.x - pr.x, e.y - pr.y) < 22) {
          e.hp -= pr.dmg; e.hitFlash = 0.16;
          if (pr.kind === 'silk') e.rootTimer = Math.max(e.rootTimer, 2.2);
          spawnParticles(e.x, e.y, pr.kind === 'silk' ? '#e9f0e4' : '#f2be60', 7, 75, 2.8);
          hit = true;
          break;
        }
      }
      if (hit || pr.life <= 0) state.projectiles.splice(i, 1);
    }

    for (let i = state.smokeClouds.length - 1; i >= 0; i--) {
      const sm = state.smokeClouds[i];
      sm.life -= dt;
      for (const e of state.enemies) {
        if (Math.hypot(e.x - sm.x, e.y - sm.y) < sm.r) e.slowTimer = 0.8;
      }
      if (sm.life <= 0) state.smokeClouds.splice(i, 1);
    }

    for (let i = state.traps.length - 1; i >= 0; i--) {
      const tr = state.traps[i];
      tr.life -= dt;
      for (const e of state.enemies) {
        if (tr.armed && Math.hypot(e.x - tr.x, e.y - tr.y) < tr.r) {
          tr.armed = false; e.rootTimer = 3.5; e.hp -= 16;
          addFloatText(e.x, e.y - 24, 'Snared!', '#e6e0c5');
          spawnParticles(e.x, e.y, '#e6e0c5', 10, 65);
          tr.life = 0;
          break;
        }
      }
      if (tr.life <= 0) state.traps.splice(i, 1);
    }

    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      e.phase += dt * 7;
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.stunTimer = Math.max(0, e.stunTimer - dt);
      e.rootTimer = Math.max(0, e.rootTimer - dt);
      e.slowTimer = Math.max(0, e.slowTimer - dt);

      if (e.hp <= 0) {
        state.enemies.splice(i, 1);
        p.prowlersRepelled++;
        state.resources.sap += 2;
        addFloatText(e.x, e.y - 24, 'Repelled! +2 Sap', '#b6f0a5');
        spawnParticles(e.x, e.y, '#f0c86d', 14, 90, 3.5);
        UI.updateResourceHUD();
        if (state.enemies.length === 0 && state.duskWaveSpawned && !state.quest.duskSurvived) {
          state.quest.duskSurvived = true;
          showDialogue('Elder Moss-Cap', 'You held the ridge through first dusk! Our little refugee camp is now a true Moss Hamlet—open Cloud Saves to preserve your village!', '✨');
          UI.updateQuestTracker();
        }
        continue;
      }

      if (e.stunTimer > 0 || e.rootTimer > 0) continue;

      const dPlayer = Math.hypot(p.x - e.x, p.y - e.y);
      const tx = dPlayer < 260 ? p.x : WorldMap.hearthPos.x;
      const ty = dPlayer < 260 ? p.y : WorldMap.hearthPos.y;
      let dx = tx - e.x, dy = ty - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      dx /= dist; dy /= dist;

      for (const b of state.buildings) {
        if (b.type === 'resin_lamp') {
          const dl = Math.hypot(e.x - b.x, e.y - b.y);
          if (dl < b.lightRadius * 0.62 && dl > 1) {
            dx += ((e.x - b.x) / dl) * 1.45;
            dy += ((e.y - b.y) / dl) * 1.45;
          }
        }
      }
      const buildSlow = state.buildMode ? 0.15 : 1.0;
      const spd = e.speed * (e.slowTimer > 0 ? 0.35 : 1.0) * buildSlow;
      e.x += dx * spd * dt;
      e.y += dy * spd * dt;

      if (!state.buildMode && Math.hypot(p.x - e.x, p.y - e.y) < 22 && p.dashTimer <= 0) {
        p.hp = Math.max(15, p.hp - 18 * dt);
      }
    }

    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.life -= dt;
      if (pt.life <= 0) state.particles.splice(i, 1);
    }
    for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
      const ft = state.floatingTexts[i];
      ft.y -= 24 * dt; ft.life -= dt;
      if (ft.life <= 0) state.floatingTexts.splice(i, 1);
    }
  }

  return { triggerDash, shootSlingshot, useGadget, tryForageOrInteract, update };
})();

// =========================================================================
// 7. STYLIZED 2.5D DIORAMA RENDERER
// =========================================================================
const Renderer25D = (() => {
  const canvas = document.getElementById('world');
  const ctx = canvas.getContext('2d');
  const lightCanvas = document.createElement('canvas');
  const lctx = lightCanvas.getContext('2d');

  const spores = Array.from({ length: 55 }, () => ({
    x: Math.random() * WORLD_W, y: Math.random() * WORLD_H,
    r: 1.4 + Math.random() * 2.2, phase: Math.random() * Math.PI * 2, speed: 8 + Math.random() * 14
  }));

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lightCanvas.width = Math.max(1, Math.floor(window.innerWidth * 0.5));
    lightCanvas.height = Math.max(1, Math.floor(window.innerHeight * 0.5));
  }

  function worldToScreen(wx, wy, elev = null) {
    const e = elev === null ? WorldMap.getElevation(wx, wy) : elev;
    const w = window.innerWidth, h = window.innerHeight;
    return {
      x: (wx - state.camera.x) * state.camera.zoom + w * 0.5,
      y: (wy - state.camera.y - e * ELEV_SCALE) * state.camera.zoom + h * 0.5
    };
  }

  function screenToWorld(sx, sy) {
    const w = window.innerWidth, h = window.innerHeight;
    const wx = (sx - w * 0.5) / state.camera.zoom + state.camera.x;
    let wy = (sy - h * 0.5) / state.camera.zoom + state.camera.y + 1.8 * ELEV_SCALE;
    for (let i = 0; i < 3; i++) {
      const e = WorldMap.getElevation(wx, wy);
      wy = (sy - h * 0.5) / state.camera.zoom + state.camera.y + e * ELEV_SCALE;
    }
    return { x: wx, y: wy };
  }

  function getNightFactor() {
    const t = state.timeOfDay;
    if (t < 0.62) return 0;
    if (t < 0.78) return ((t - 0.62) / 0.16) * 0.72;
    if (t < 0.92) return 0.72;
    return ((1 - t) / 0.08) * 0.72;
  }

  function drawMushroomBuilding(b, now, alpha = 1, tint = null) {
    const lift = b.e * ELEV_SCALE;
    const bx = b.x, by = b.y - lift, r = b.radius;
    const peekAlpha = state.roofPeek ? 0.32 : 1.0;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(10, 18, 12, 0.38)';
    ctx.beginPath(); ctx.ellipse(bx + 5, by + 9, r * 1.05, r * 0.68, 0, 0, Math.PI * 2); ctx.fill();

    if (b.type === 'resin_lamp') {
      ctx.strokeStyle = '#5c412b'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(bx, by + 4); ctx.lineTo(bx, by - 26); ctx.stroke();
      const pulse = 0.88 + Math.sin(now * 5 + bx) * 0.12;
      const grad = ctx.createRadialGradient(bx, by - 28, 2, bx, by - 28, 28 * pulse);
      grad.addColorStop(0, '#fff5c8'); grad.addColorStop(0.45, '#f2b84b'); grad.addColorStop(1, 'rgba(242, 184, 75, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(bx, by - 28, 28 * pulse, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe99e';
      ctx.beginPath(); ctx.arc(bx, by - 28, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      return;
    }

    if (b.type === 'snare_post') {
      ctx.strokeStyle = '#6c523a'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(bx - 10, by + 4); ctx.lineTo(bx - 14, by - 22);
      ctx.moveTo(bx + 10, by + 4); ctx.lineTo(bx + 14, by - 22); ctx.stroke();
      ctx.strokeStyle = 'rgba(232, 240, 228, 0.72)'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(bx - 14, by - 20); ctx.lineTo(bx + 14, by - 20);
      ctx.moveTo(bx - 12, by - 12); ctx.lineTo(bx + 12, by - 12);
      ctx.moveTo(bx, by - 23); ctx.lineTo(bx, by - 6); ctx.stroke();
      ctx.restore();
      return;
    }

    if (b.type === 'bark_mill') {
      if (state.buildMode && state.buildTab === 'aqueducts') {
        ctx.strokeStyle = 'rgba(90, 208, 217, 0.35)'; ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
        ctx.beginPath(); ctx.arc(bx, by, BLUEPRINTS.bark_mill.pumpRadius, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = '#6f4f35';
      ctx.beginPath(); ctx.roundRect(bx - 14, by - 36, 28, 40, 8); ctx.fill();
      ctx.strokeStyle = '#3f2b1b'; ctx.lineWidth = 2; ctx.stroke();
      ctx.save(); ctx.translate(bx, by - 34); ctx.rotate(now * 2.1);
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI * 0.5);
        ctx.fillStyle = '#88b66c';
        ctx.beginPath(); ctx.ellipse(15, 0, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#486839'; ctx.lineWidth = 1.2; ctx.stroke();
      }
      ctx.fillStyle = '#d9b460'; ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.restore();
      return;
    }

    const stemW = r * 0.72;
    const stemH = b.tier === 2 ? 32 : 20;
    ctx.fillStyle = b.type === 'inkcap' ? '#c9cad4' : '#ebdfca';
    ctx.beginPath(); ctx.ellipse(bx, by + 2, stemW, stemW * 0.62, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(bx - stemW, by - stemH, stemW * 2, stemH + 2);

    if (state.roofPeek) {
      ctx.fillStyle = '#7a5337';
      ctx.beginPath(); ctx.ellipse(bx, by - 4, stemW * 0.82, stemW * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d6a45c';
      ctx.fillRect(bx - 10, by - 9, 8, 6);
      if (b.beds >= 2) ctx.fillRect(bx + 3, by - 9, 8, 6);
    }

    const rad = ((b.rot || 0) * Math.PI) / 180;
    const dx = Math.cos(rad + Math.PI * 0.5) * (stemW * 0.78);
    const dy = Math.sin(rad + Math.PI * 0.5) * (stemW * 0.48);
    ctx.fillStyle = '#f2b84b';
    ctx.beginPath();
    ctx.arc(bx + dx, by + dy - 4, 6.5, Math.PI, 0);
    ctx.lineTo(bx + dx + 6.5, by + dy + 4);
    ctx.lineTo(bx + dx - 6.5, by + dy + 4);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#5a3921'; ctx.lineWidth = 1.6; ctx.stroke();

    ctx.save();
    ctx.globalAlpha = alpha * peekAlpha;
    const capY = by - stemH - 6;
    const capColor = tint || (
      b.type === 'hearth' ? '#cc4d39' :
      b.type === 'red_cap' ? (b.tier === 2 ? '#b63c2b' : '#cf523e') :
      b.type === 'inkcap' ? '#454f68' : '#d4b47e'
    );
    const capShade = b.type === 'inkcap' ? '#2d3447' : b.type === 'puffball' ? '#a68553' : '#8c2b1e';

    ctx.fillStyle = '#d9cbb0';
    ctx.beginPath(); ctx.ellipse(bx, capY + 6, r * 1.06, r * 0.56, 0, 0, Math.PI * 2); ctx.fill();

    const capGrad = ctx.createRadialGradient(bx - r * 0.3, capY - r * 0.3, r * 0.12, bx, capY, r * 1.2);
    capGrad.addColorStop(0, capColor); capGrad.addColorStop(1, capShade);
    ctx.fillStyle = capGrad;
    ctx.beginPath(); ctx.ellipse(bx, capY, r * 1.12, r * 0.72, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(25, 16, 12, 0.45)'; ctx.lineWidth = 1.8; ctx.stroke();

    if (b.type === 'red_cap' || b.type === 'hearth') {
      ctx.fillStyle = '#f7eedb';
      const spots = [[-0.45, -0.18, 0.16], [0.1, -0.32, 0.18], [0.48, -0.05, 0.14], [-0.12, 0.14, 0.15], [0.25, 0.22, 0.12]];
      for (const [ox, oy, sr] of spots) {
        ctx.beginPath(); ctx.ellipse(bx + ox * r, capY + oy * r, r * sr, r * sr * 0.78, 0, 0, Math.PI * 2); ctx.fill();
      }
    }

    if (b.tier === 2) {
      ctx.fillStyle = '#ebdfca'; ctx.fillRect(bx - r * 0.36, capY - 22, r * 0.72, 16);
      ctx.fillStyle = '#cf523e'; ctx.beginPath(); ctx.ellipse(bx, capY - 22, r * 0.68, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe58c'; ctx.beginPath(); ctx.arc(bx, capY - 12, 4, 0, Math.PI * 2); ctx.fill();
    }

    if (b.hasWater) {
      ctx.fillStyle = '#6de6f0'; ctx.beginPath(); ctx.arc(bx + r * 0.75, capY - r * 0.35, 5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.restore();
  }

  function drawBridge(br, previewColor = null) {
    const x1 = br.x1, y1 = br.y1 - br.e1 * ELEV_SCALE;
    const x2 = br.x2, y2 = br.y2 - br.e2 * ELEV_SCALE;
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ang = Math.atan2(dy, dx);
    const slats = Math.max(5, Math.floor(len / 16));

    ctx.save();
    ctx.strokeStyle = 'rgba(10, 18, 12, 0.32)'; ctx.lineWidth = 22; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1 + 16); ctx.lineTo(x2, y2 + 16); ctx.stroke();

    const nx = -Math.sin(ang) * 11, ny = Math.cos(ang) * 11;
    ctx.strokeStyle = previewColor || '#6e4e31'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x1 + nx, y1 + ny); ctx.lineTo(x2 + nx, y2 + ny);
    ctx.moveTo(x1 - nx, y1 - ny); ctx.lineTo(x2 - nx, y2 - ny); ctx.stroke();

    for (let i = 0; i <= slats; i++) {
      const t = i / slats;
      const arch = Math.sin(t * Math.PI) * 9;
      ctx.save();
      ctx.translate(x1 + dx * t, y1 + dy * t - arch);
      ctx.rotate(ang);
      ctx.fillStyle = previewColor || (i % 2 === 0 ? '#a97748' : '#96673d');
      ctx.strokeStyle = '#4d321c'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.roundRect(-6, -12, 12, 24, 3); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawAqueduct(aq, now, isDraft = false) {
    const nodes = aq.nodes;
    if (nodes.length < 1) return;
    ctx.save();
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i];
      const ax = a.x, ay = a.y - a.e * ELEV_SCALE;
      const bx = b.x, by = b.y - b.e * ELEV_SCALE;

      ctx.strokeStyle = 'rgba(10, 18, 12, 0.35)'; ctx.lineWidth = 11; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ax, ay + 6); ctx.lineTo(bx, by + 6); ctx.stroke();

      ctx.strokeStyle = b.uphill ? '#c94c3c' : '#6f8c4f'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();

      ctx.strokeStyle = b.uphill ? '#ff8a78' : (b.flowing ? '#42b8c4' : '#4a5943'); ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();

      if (b.flowing && !b.uphill) {
        const segLen = Math.hypot(bx - ax, by - ay);
        const dots = Math.max(2, Math.floor(segLen / 34));
        for (let k = 0; k < dots; k++) {
          const t = (now * 0.9 + k / dots) % 1;
          ctx.fillStyle = '#baf8fc';
          ctx.beginPath(); ctx.arc(ax + (bx - ax) * t, ay + (by - ay) * t, 2.8, 0, Math.PI * 2); ctx.fill();
        }
      }

      if (b.uphill) {
        const pulse = 1 + Math.sin(now * 9) * 0.14;
        ctx.save(); ctx.translate(bx, by - 18); ctx.scale(pulse, pulse);
        ctx.fillStyle = '#e55644';
        ctx.beginPath(); ctx.moveTo(0, -10); ctx.quadraticCurveTo(8, 2, 0, 8); ctx.quadraticCurveTo(-8, 2, 0, -10); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(-6, -6); ctx.lineTo(6, 6); ctx.stroke();
        ctx.restore();
      }
    }
    for (const n of nodes) {
      ctx.fillStyle = n.uphill ? '#e55644' : (isDraft ? '#9ef0f5' : '#87623f');
      ctx.beginPath(); ctx.arc(n.x, n.y - n.e * ELEV_SCALE, 5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawCharacter(x, y, e, cloakColor, bob, wingColor = null, label = null) {
    const sx = x, sy = y - e * ELEV_SCALE;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 18, 12, 0.38)';
    ctx.beginPath(); ctx.ellipse(sx, sy + 7, 11, 6, 0, 0, Math.PI * 2); ctx.fill();

    const hop = Math.abs(Math.sin(bob)) * 4;
    if (wingColor) {
      const flap = Math.sin(performance.now() * 0.022) * 0.3;
      ctx.fillStyle = wingColor;
      ctx.save(); ctx.translate(sx, sy - 11 - hop);
      ctx.save(); ctx.rotate(-0.5 + flap); ctx.beginPath(); ctx.ellipse(-10, -2, 10, 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      ctx.save(); ctx.rotate(0.5 - flap); ctx.beginPath(); ctx.ellipse(10, -2, 10, 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      ctx.restore();
    }

    ctx.fillStyle = cloakColor;
    ctx.beginPath(); ctx.moveTo(sx - 9, sy + 4 - hop); ctx.quadraticCurveTo(sx, sy - 18 - hop, sx + 9, sy + 4 - hop); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#202b1e'; ctx.lineWidth = 1.5; ctx.stroke();

    ctx.fillStyle = '#f4dfc4'; ctx.beginPath(); ctx.arc(sx, sy - 12 - hop, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3f6e3c'; ctx.beginPath(); ctx.ellipse(sx, sy - 16 - hop, 8.5, 4, -0.1, 0, Math.PI * 2); ctx.fill();

    if (label) {
      ctx.font = '600 11px sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(18, 26, 20, 0.78)';
      const w = ctx.measureText(label).width + 10;
      ctx.beginPath(); ctx.roundRect(sx - w / 2, sy - 35 - hop, w, 16, 5); ctx.fill();
      ctx.fillStyle = '#eef4e4'; ctx.fillText(label, sx, sy - 23 - hop);
    }
    ctx.restore();
  }

  function drawBuildPreview(now) {
    if (!state.buildMode || state.deconstructMode) return;
    const wx = state.input.mouseWorldX, wy = state.input.mouseWorldY;
    const bpId = state.uprootingId
      ? (state.buildings.find((b) => b.id === state.uprootingId)?.type || state.selectedBlueprint)
      : state.selectedBlueprint;
    const bp = BLUEPRINTS[bpId];

    if (bp.verb === 'stamp') {
      const res = BuildSystem.evaluateStamp(bpId, wx, wy, state.rotationDeg, state.uprootingId);
      const lift = res.e * ELEV_SCALE;
      const ringColor = res.valid ? '#7ce878' : (res.severity === 'warn' ? '#f2b84b' : '#ef6452');

      ctx.save();
      ctx.strokeStyle = ringColor;
      ctx.fillStyle = res.valid ? 'rgba(124, 232, 120, 0.16)' : 'rgba(239, 100, 82, 0.18)';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(res.x, res.y - lift, res.r * 1.15, res.r * 0.76, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      if (bpId === 'red_cap' || bpId === 'inkcap') {
        const dx = res.doorX, dy = res.doorY - res.e * ELEV_SCALE;
        ctx.strokeStyle = res.doorBlocked ? '#a5b0a8' : '#ffe08c'; ctx.lineWidth = 2.5;
        if (res.doorBlocked) ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(res.x, res.y - lift); ctx.lineTo(dx, dy); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = res.doorBlocked ? '#a5b0a8' : '#ffe08c';
        ctx.beginPath(); ctx.arc(dx, dy, 4.5, 0, Math.PI * 2); ctx.fill();
      }

      const radPreview = bp.lightRadius || bp.range || bp.pumpRadius || 0;
      if (radPreview > 0) {
        ctx.strokeStyle = bp.pumpRadius ? 'rgba(90, 208, 217, 0.45)' : 'rgba(244, 185, 66, 0.45)';
        ctx.lineWidth = 1.8; ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.arc(res.x, res.y - lift, radPreview, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();

      drawMushroomBuilding({
        type: bpId, x: res.x, y: res.y, e: res.e, rot: state.rotationDeg,
        tier: 1, radius: bp.radius, beds: bp.beds || 0
      }, now, 0.65, res.valid ? null : '#d45a4a');
      UI.updateBlueprintStatus(res.reason, res.severity);
    } else if (bp.verb === 'span') {
      for (const a of WorldMap.anchorNodes) {
        const ae = WorldMap.getElevation(a.x, a.y);
        const pulse = 1 + Math.sin(now * 5 + a.x) * 0.16;
        ctx.fillStyle = 'rgba(242, 184, 75, 0.28)';
        ctx.beginPath(); ctx.arc(a.x, a.y - ae * ELEV_SCALE, 16 * pulse, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f7ca65';
        ctx.beginPath(); ctx.arc(a.x, a.y - ae * ELEV_SCALE, 6, 0, Math.PI * 2); ctx.fill();
      }
      if (!state.spanStart) {
        const snap = BuildSystem.snapBridgeAnchor(wx, wy);
        const se = WorldMap.getElevation(snap.x, snap.y);
        ctx.strokeStyle = '#f7ca65'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(snap.x, snap.y - se * ELEV_SCALE, 18, 0, Math.PI * 2); ctx.stroke();
        UI.updateBlueprintStatus(snap.snapped ? `Snapped: ${snap.label} — Click to anchor` : 'Click a glowing amber ledge to start bridge span', 'ok');
      } else {
        const res = BuildSystem.evaluateBridgeSpan(state.spanStart, wx, wy);
        const col = res.tension === 'ok' ? 'rgba(124, 224, 118, 0.82)'
                  : res.tension === 'warn' ? 'rgba(240, 182, 74, 0.85)'
                  : 'rgba(232, 95, 79, 0.82)';
        drawBridge({ x1: res.start.x, y1: res.start.y, e1: res.e1, x2: res.end.x, y2: res.end.y, e2: res.e2 }, col);
        UI.updateBlueprintStatus(res.reason, res.tension);
      }
    } else if (bp.verb === 'spline') {
      const sp = WorldMap.sapSpring;
      const spe = WorldMap.getElevation(sp.x, sp.y);
      ctx.save();
      ctx.strokeStyle = '#6de8f2'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.arc(sp.x, sp.y - spe * ELEV_SCALE, sp.radius + 14 + Math.sin(now * 4) * 3, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]); ctx.restore();

      const nextNode = BuildSystem.evaluateNextSplineNode(wx, wy);
      drawAqueduct({ nodes: [...state.splineNodes, nextNode] }, now, true);
      UI.updateBlueprintStatus(nextNode.reason, nextNode.uphill || nextNode.tooLong ? 'err' : 'ok');
    }
  }

  function render(nowMs) {
    const now = nowMs * 0.001;
    const w = window.innerWidth, h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(state.camera.zoom, state.camera.zoom);
    ctx.translate(-state.camera.x, -state.camera.y);

    const terrain = WorldMap.getTerrainCanvas();
    if (terrain) ctx.drawImage(terrain, 0, -WorldMap.TERRAIN_PAD_TOP, WORLD_W, WORLD_H + WorldMap.TERRAIN_PAD_TOP);

    ctx.save();
    ctx.strokeStyle = 'rgba(175, 238, 244, 0.28)'; ctx.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      const ry = ((i * 80 + now * 38) % (WORLD_H - 120)) + 60;
      const rx = WorldMap.ravineCenterX(ry) + Math.sin(i * 2.3) * 20;
      ctx.beginPath(); ctx.moveTo(rx - 6, ry - 8); ctx.quadraticCurveTo(rx + 4, ry, rx - 4, ry + 12); ctx.stroke();
    }
    ctx.restore();

    if (state.buildMode) {
      ctx.fillStyle = 'rgba(22, 32, 24, 0.22)'; ctx.fillRect(0, -WorldMap.TERRAIN_PAD_TOP, WORLD_W, WORLD_H + WorldMap.TERRAIN_PAD_TOP + 40);
      if (state.showFloodOverlay) {
        const fo = WorldMap.getFloodOverlayCanvas();
        if (fo) ctx.drawImage(fo, 0, -WorldMap.TERRAIN_PAD_TOP, WORLD_W, WORLD_H + WorldMap.TERRAIN_PAD_TOP);
      }
      const gx0 = Math.max(84, Math.floor((state.camera.x - 580) / 28) * 28);
      const gx1 = Math.min(WORLD_W - 84, state.camera.x + 580);
      const gy0 = Math.max(84, Math.floor((state.camera.y - 380) / 28) * 28);
      const gy1 = Math.min(WORLD_H - 84, state.camera.y + 380);
      ctx.fillStyle = 'rgba(196, 224, 174, 0.2)';
      for (let gy = gy0; gy <= gy1; gy += 56) {
        for (let gx = gx0; gx <= gx1; gx += 56) {
          const e = WorldMap.getElevation(gx, gy);
          if (e < 0.6) continue;
          ctx.fillRect(gx - 1, gy - e * ELEV_SCALE - 1, 2.5, 2.5);
        }
      }
    }

    const sp = WorldMap.sapSpring;
    const spe = WorldMap.getElevation(sp.x, sp.y);
    const spY = sp.y - spe * ELEV_SCALE;
    const springGrad = ctx.createRadialGradient(sp.x, spY, 6, sp.x, spY, sp.radius);
    springGrad.addColorStop(0, '#b8fbff'); springGrad.addColorStop(0.55, '#42b9c7'); springGrad.addColorStop(1, 'rgba(42, 128, 138, 0.2)');
    ctx.fillStyle = springGrad;
    ctx.beginPath(); ctx.ellipse(sp.x, spY, sp.radius, sp.radius * 0.72, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(215, 252, 255, 0.6)'; ctx.lineWidth = 2;
    const rip = (now * 16) % 28;
    ctx.beginPath(); ctx.ellipse(sp.x, spY, 10 + rip, (10 + rip) * 0.68, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.font = '600 11px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#c8fbff';
    ctx.fillText('Sap Spring (Source)', sp.x, spY - 34);

    for (const lm of WorldMap.landmarks) {
      const le = WorldMap.getElevation(lm.x, lm.y);
      const ly = lm.y - le * ELEV_SCALE;
      ctx.save();
      if (lm.type === 'thermos_dome') {
        ctx.fillStyle = 'rgba(10, 18, 12, 0.35)';
        ctx.beginPath(); ctx.ellipse(lm.x + 8, ly + 14, lm.r, lm.r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
        const g = ctx.createRadialGradient(lm.x - 24, ly - 24, 8, lm.x, ly, lm.r);
        g.addColorStop(0, 'rgba(224, 248, 250, 0.62)'); g.addColorStop(0.65, 'rgba(130, 186, 194, 0.36)'); g.addColorStop(1, 'rgba(62, 92, 98, 0.5)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(lm.x, ly - 10, lm.r * 0.96, lm.r * 0.66, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(220, 250, 255, 0.65)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.strokeStyle = '#b79964'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.ellipse(lm.x, ly + 4, lm.r * 0.95, lm.r * 0.42, 0, 0.15, Math.PI - 0.15); ctx.stroke();
        ctx.font = '600 11px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#e6f5f0';
        ctx.fillText('Cracked Thermos Cache', lm.x, ly - 64);
      } else if (lm.type === 'bottle_cap') {
        ctx.fillStyle = '#94523a'; ctx.strokeStyle = '#c98562'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(lm.x, ly, lm.r, lm.r * 0.68, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (lm.type === 'fallen_log') {
        ctx.translate(lm.x, ly); ctx.rotate(lm.angle);
        ctx.fillStyle = '#5c3f29'; ctx.strokeStyle = '#382416'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(-lm.len / 2, -14, lm.len, 28, 12); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#588749'; ctx.beginPath(); ctx.ellipse(-20, -10, 26, 8, 0, 0, Math.PI * 2); ctx.fill();
      } else if (lm.type === 'brass_pin') {
        ctx.translate(lm.x, ly); ctx.rotate(lm.angle);
        ctx.strokeStyle = '#d9b35b'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(18, 0); ctx.stroke();
        ctx.fillStyle = '#f2d685'; ctx.beginPath(); ctx.arc(-18, 0, 5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    for (const br of state.bridges) drawBridge(br);
    for (const aq of state.aqueducts) drawAqueduct(aq, now);

    for (const tr of state.traps) {
      const te = WorldMap.getElevation(tr.x, tr.y);
      ctx.strokeStyle = 'rgba(235, 232, 210, 0.78)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(tr.x, tr.y - te * ELEV_SCALE, tr.r * 0.85, tr.r * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
    }
    for (const sm of state.smokeClouds) {
      const se = WorldMap.getElevation(sm.x, sm.y);
      const a = Math.min(0.42, (sm.life / sm.maxLife) * 0.5);
      const g = ctx.createRadialGradient(sm.x, sm.y - se * ELEV_SCALE, 8, sm.x, sm.y - se * ELEV_SCALE, sm.r);
      g.addColorStop(0, `rgba(182, 216, 170, ${a})`); g.addColorStop(1, 'rgba(150, 184, 145, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sm.x, sm.y - se * ELEV_SCALE, sm.r, 0, Math.PI * 2); ctx.fill();
    }

    const drawList = [];
    for (const fl of WorldMap.flora) {
      drawList.push({ y: fl.y, fn: () => {
        const fy = fl.y - fl.e * ELEV_SCALE;
        const sway = Math.sin(now * 2.2 + fl.phase) * 2.5;
        if (fl.kind === 'fern') {
          ctx.strokeStyle = '#3f6e3a'; ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.moveTo(fl.x, fy); ctx.quadraticCurveTo(fl.x + sway - 8, fy - 12 * fl.scale, fl.x + sway - 14, fy - 8 * fl.scale);
          ctx.moveTo(fl.x, fy); ctx.quadraticCurveTo(fl.x + sway + 8, fy - 13 * fl.scale, fl.x + sway + 14, fy - 7 * fl.scale); ctx.stroke();
        } else if (fl.kind === 'clover') {
          ctx.fillStyle = '#5c8c4c';
          ctx.beginPath(); ctx.arc(fl.x - 3, fy, 3.2 * fl.scale, 0, Math.PI * 2); ctx.arc(fl.x + 3, fy, 3.2 * fl.scale, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = '#d9c89e'; ctx.fillRect(fl.x - 1.5, fy - 5, 3, 6);
          ctx.fillStyle = fl.tint > 0.5 ? '#c9624a' : '#d9a252';
          ctx.beginPath(); ctx.ellipse(fl.x, fy - 6, 5 * fl.scale, 3 * fl.scale, 0, 0, Math.PI * 2); ctx.fill();
        }
      }});
    }

    for (const n of state.resourceNodes) {
      if (n.amount <= 0) continue;
      const ne = WorldMap.getElevation(n.x, n.y);
      drawList.push({ y: n.y, fn: () => {
        const ny = n.y - ne * ELEV_SCALE;
        const near = Math.hypot(state.player.x - n.x, state.player.y - n.y) < 76;
        ctx.save();
        ctx.fillStyle = 'rgba(10, 18, 12, 0.34)';
        ctx.beginPath(); ctx.ellipse(n.x, ny + 6, 15, 8, 0, 0, Math.PI * 2); ctx.fill();
        if (n.kind === 'mortar') {
          ctx.fillStyle = '#b57e54'; ctx.beginPath(); ctx.ellipse(n.x, ny, 14, 9, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#d9a87e'; ctx.beginPath(); ctx.arc(n.x - 4, ny - 3, 5, 0, Math.PI * 2); ctx.arc(n.x + 5, ny - 2, 4, 0, Math.PI * 2); ctx.fill();
        } else if (n.kind === 'sap') {
          ctx.fillStyle = '#e8ad38';
          ctx.beginPath(); ctx.moveTo(n.x, ny - 13); ctx.quadraticCurveTo(n.x + 11, ny, n.x, ny + 7); ctx.quadraticCurveTo(n.x - 11, ny, n.x, ny - 13); ctx.fill();
          ctx.fillStyle = '#fff2bd'; ctx.beginPath(); ctx.arc(n.x - 2, ny - 4, 2.6, 0, Math.PI * 2); ctx.fill();
        } else if (n.kind === 'dew') {
          ctx.fillStyle = '#5ad4de'; ctx.beginPath(); ctx.arc(n.x, ny - 2, 9, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#d9fcff'; ctx.beginPath(); ctx.arc(n.x - 3, ny - 5, 3, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = '#d6b056'; ctx.strokeStyle = '#f7df99'; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(n.x, ny - 2, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        if (near && !state.buildMode) {
          ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fdf1c8';
          ctx.fillText(`[E] ${n.kind.toUpperCase()} (${n.amount})`, n.x, ny - 18);
        }
        ctx.restore();
      }});
    }

    for (const b of state.buildings) drawList.push({ y: b.y, fn: () => drawMushroomBuilding(b, now) });

    const elE = WorldMap.getElevation(state.elder.x, state.elder.y);
    drawList.push({ y: state.elder.y, fn: () => drawCharacter(state.elder.x, state.elder.y, elE, '#7a4e3b', now * 1.4, null, 'Elder Moss-Cap [E]') });

    const curE = WorldMap.getElevation(state.courier.x, state.courier.y);
    drawList.push({ y: state.courier.y, fn: () => {
      const cx = state.courier.x, cy = state.courier.y - curE * ELEV_SCALE;
      ctx.save();
      ctx.fillStyle = 'rgba(10, 18, 12, 0.35)'; ctx.beginPath(); ctx.ellipse(cx, cy + 5, 10, 5, 0, 0, Math.PI * 2); ctx.fill();
      const bounce = state.courier.mode !== 'idle' ? Math.abs(Math.sin(now * 11)) * 3 : 0;
      ctx.fillStyle = '#b88d63'; ctx.beginPath(); ctx.ellipse(cx, cy - 4 - bounce, 9.5, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d9b491'; ctx.beginPath(); ctx.arc(cx - 5, cy - 10 - bounce, 3.8, 0, Math.PI * 2); ctx.arc(cx + 5, cy - 10 - bounce, 3.8, 0, Math.PI * 2); ctx.fill();
      if (state.courier.carrying) { ctx.fillStyle = '#e6bc5a'; ctx.beginPath(); ctx.roundRect(cx - 6, cy - 16 - bounce, 12, 8, 3); ctx.fill(); }
      ctx.font = '600 10.5px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#f4e5c1'; ctx.fillText('Pip', cx, cy - 20 - bounce);
      ctx.restore();
    }});

    const p = state.player;
    const pOnBridge = isPointOnBridge(p.x, p.y);
    const pElev = pOnBridge ? Math.max(pOnBridge.e1, pOnBridge.e2) : WorldMap.getElevation(p.x, p.y);
    const arch = ARCHETYPES[state.selectedArch];
    drawList.push({ y: p.y, fn: () => drawCharacter(p.x, p.y, pElev, arch.cloakColor, p.bobPhase, arch.wingColor) });

    for (const e of state.enemies) {
      const ee = WorldMap.getElevation(e.x, e.y);
      drawList.push({ y: e.y, fn: () => {
        const ex = e.x, ey = e.y - ee * ELEV_SCALE;
        ctx.save();
        const hover = e.kind === 'wasp' ? 10 + Math.sin(e.phase) * 4 : 0;
        ctx.fillStyle = 'rgba(10, 14, 10, 0.4)'; ctx.beginPath(); ctx.ellipse(ex, ey + 6, 12, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : (e.kind === 'wasp' ? '#d4982a' : '#443d4d');
        ctx.beginPath(); ctx.ellipse(ex, ey - 6 - hover, 12, 8, 0, 0, Math.PI * 2); ctx.fill();
        if (e.kind === 'wasp') { ctx.fillStyle = '#261d12'; ctx.fillRect(ex - 4, ey - 13 - hover, 3, 14); ctx.fillRect(ex + 3, ey - 13 - hover, 3, 14); }
        ctx.fillStyle = e.stunTimer > 0 ? '#ffe780' : '#ff6b57';
        ctx.beginPath(); ctx.arc(ex - 3, ey - 7 - hover, 2, 0, Math.PI * 2); ctx.arc(ex + 3, ey - 7 - hover, 2, 0, Math.PI * 2); ctx.fill();
        if (e.rootTimer > 0) { ctx.strokeStyle = '#f0f2ea'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(ex, ey - 4, 14, 0, Math.PI * 2); ctx.stroke(); }
        ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(ex - 14, ey - 24 - hover, 28, 4);
        ctx.fillStyle = '#e8634f'; ctx.fillRect(ex - 14, ey - 24 - hover, 28 * Math.max(0, e.hp / e.maxHp), 4);
        ctx.restore();
      }});
    }

    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) item.fn();

    const comp = state.companion;
    const cElev = WorldMap.getElevation(comp.x, comp.y);
    const cgx = comp.x, cgy = comp.y - cElev * ELEV_SCALE - 18;
    const mothGrad = ctx.createRadialGradient(cgx, cgy, 2, cgx, cgy, 26);
    mothGrad.addColorStop(0, 'rgba(255, 240, 175, 0.85)'); mothGrad.addColorStop(1, 'rgba(244, 185, 66, 0)');
    ctx.fillStyle = mothGrad; ctx.beginPath(); ctx.arc(cgx, cgy, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff4c2';
    const wingW = 7 + Math.sin(now * 24) * 3;
    ctx.beginPath(); ctx.ellipse(cgx - 5, cgy, wingW, 4, -0.3, 0, Math.PI * 2); ctx.ellipse(cgx + 5, cgy, wingW, 4, 0.3, 0, Math.PI * 2); ctx.fill();

    for (const pr of state.projectiles) {
      const pe = WorldMap.getElevation(pr.x, pr.y);
      ctx.fillStyle = pr.kind === 'silk' ? '#f2f6ee' : '#d99d43';
      ctx.beginPath(); ctx.arc(pr.x, pr.y - pe * ELEV_SCALE - 10, pr.kind === 'silk' ? 5 : 4.2, 0, Math.PI * 2); ctx.fill();
    }
    for (const pt of state.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color; ctx.beginPath(); ctx.arc(pt.x, pt.y - 34, pt.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const spMote of spores) {
      spMote.x = (spMote.x + Math.cos(now * 0.4 + spMote.phase) * 0.35 + WORLD_W) % WORLD_W;
      spMote.y = (spMote.y - spMote.speed * 0.016 + WORLD_H) % WORLD_H;
      const glow = 0.25 + 0.35 * Math.sin(now * 2.5 + spMote.phase);
      ctx.fillStyle = state.festivalUnlocked ? `rgba(255, 224, 118, ${glow + 0.25})` : `rgba(232, 245, 198, ${glow})`;
      ctx.beginPath(); ctx.arc(spMote.x, spMote.y, spMote.r, 0, Math.PI * 2); ctx.fill();
    }

    drawBuildPreview(now);

    ctx.font = '700 12.5px sans-serif'; ctx.textAlign = 'center';
    for (const ft of state.floatingTexts) {
      const fe = WorldMap.getElevation(ft.x, ft.y);
      ctx.globalAlpha = Math.min(1, ft.life / 0.45);
      ctx.fillStyle = 'rgba(10, 16, 12, 0.72)'; ctx.fillText(ft.text, ft.x + 1, ft.y - fe * ELEV_SCALE + 1);
      ctx.fillStyle = ft.color; ctx.fillText(ft.text, ft.x, ft.y - fe * ELEV_SCALE);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    const nightAlpha = getNightFactor();
    if (nightAlpha > 0.02) {
      const lw = lightCanvas.width, lh = lightCanvas.height;
      lctx.globalCompositeOperation = 'source-over';
      lctx.clearRect(0, 0, lw, lh);
      lctx.fillStyle = `rgba(11, 20, 32, ${nightAlpha})`;
      lctx.fillRect(0, 0, lw, lh);
      lctx.globalCompositeOperation = 'destination-out';

      const punchLight = (wx, wy, rad) => {
        const sc = worldToScreen(wx, wy);
        const lx = sc.x * 0.5, ly = sc.y * 0.5;
        const lr = rad * state.camera.zoom * 0.5;
        const g = lctx.createRadialGradient(lx, ly, lr * 0.1, lx, ly, lr);
        g.addColorStop(0, 'rgba(0,0,0,0.98)'); g.addColorStop(0.65, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        lctx.fillStyle = g;
        lctx.beginPath(); lctx.arc(lx, ly, lr, 0, Math.PI * 2); lctx.fill();
      };

      punchLight(p.x, p.y, arch.auraRadius + 40);
      punchLight(comp.x, comp.y, 115);
      for (const b of state.buildings) {
        if (b.lightRadius > 0) punchLight(b.x, b.y, b.lightRadius);
      }
      ctx.drawImage(lightCanvas, 0, 0, w, h);
    }

    // Subtle off-screen landmark compass hints (kept cleanly inside HUD margins)
    if (state.started) {
      const cues = [];
      if (state.buildMode && state.buildTab === 'aqueducts') {
        cues.push({ x: WorldMap.sapSpring.x, y: WorldMap.sapSpring.y, label: 'Sap Spring', color: '#6de8f2' });
      }
      if (state.buildMode && state.buildTab === 'bridges') {
        cues.push({ x: 1248, y: 585, label: 'Ravine Anchors', color: '#f7ca65' });
      }
      if (Math.hypot(p.x - WorldMap.hearthPos.x, p.y - WorldMap.hearthPos.y) > 460) {
        cues.push({ x: WorldMap.hearthPos.x, y: WorldMap.hearthPos.y, label: 'Hearth', color: '#f0bc5e' });
      }
      for (const cue of cues) {
        const sc = worldToScreen(cue.x, cue.y);
        if (sc.x >= 40 && sc.x <= w - 40 && sc.y >= 80 && sc.y <= h - 120) continue;
        const cx = w * 0.5, cy = h * 0.5;
        const ang = Math.atan2(sc.y - cy, sc.x - cx);
        const padX = Math.max(90, w * 0.5 - 120);
        const padY = Math.max(90, h * 0.5 - 130);
        const tx = cx + Math.cos(ang) * Math.min(padX, padY / Math.max(0.25, Math.abs(Math.sin(ang))));
        const ty = cy + Math.sin(ang) * Math.min(padY, padX / Math.max(0.25, Math.abs(Math.cos(ang))));
        const px = Math.max(84, Math.min(w - 84, tx));
        const py = Math.max(92, Math.min(h - 135, ty));
        ctx.save();
        ctx.font = '700 11px sans-serif';
        const txt = `➜ ${cue.label}`;
        const bw = ctx.measureText(txt).width + 16;
        ctx.fillStyle = 'rgba(20, 29, 22, 0.88)';
        ctx.strokeStyle = cue.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.roundRect(px - bw / 2, py - 12, bw, 24, 8); ctx.fill(); ctx.stroke();
        ctx.fillStyle = cue.color; ctx.textAlign = 'center';
        ctx.fillText(txt, px, py + 4);
        ctx.restore();
      }
    }
  }

  return { resize, worldToScreen, screenToWorld, render };
})();

// =========================================================================
// 8. UI CONTROLLER & CLOUD SAVES
// =========================================================================
const UI = (() => {
  function showCloudAlert(msg, isError = false, fallbackUrl = null) {
    const box = document.getElementById('cloud-alert');
    box.className = `alert-box visible ${isError ? 'err' : ''}`;
    box.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = msg;
    box.appendChild(span);
    if (fallbackUrl) {
      const link = document.createElement('a');
      link.href = fallbackUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'hud-btn gold-btn';
      link.style.marginLeft = '8px';
      link.textContent = 'Open in Browser to Sign In';
      box.appendChild(link);
    }
  }

  function clearCloudAlert() {
    document.getElementById('cloud-alert').className = 'alert-box';
  }

  function renderCloudSavesList() {
    const list = document.getElementById('cloud-saves-list');
    list.innerHTML = '';

    if (!state.cloudUser) {
      const empty = document.createElement('div');
      empty.style.cssText = 'font-size:12px; color:var(--text-muted); padding:10px 2px;';
      empty.textContent = 'No signed-in saves shown yet. Click "Save New Slot" or "Sign in with Google" to sync your settlements.';
      list.appendChild(empty);
      return;
    }

    if (state.cloudSaves.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'font-size:12px; color:var(--text-muted); padding:10px 2px;';
      empty.textContent = 'No saved settlements yet — give your ridge a name above and click Save New Slot!';
      list.appendChild(empty);
      return;
    }

    for (const slot of state.cloudSaves) {
      const row = document.createElement('div');
      row.className = 'save-row';

      const info = document.createElement('div');
      const title = document.createElement('div');
      title.style.cssText = 'font-weight:700; font-size:13px;';
      title.textContent = slot.name || 'Unnamed Ridge';

      const meta = document.createElement('div');
      meta.style.cssText = 'font-size:11px; color:var(--text-muted); margin-top:2px;';
      const archName = ARCHETYPES[slot.archetype]?.name || slot.archetype;
      meta.textContent = `${slot.tier || 'Refugee Camp'} • Day ${slot.dayCount || 1} • ${archName} • ${slot.buildingCount || 1} structures`;
      info.appendChild(title);
      info.appendChild(meta);

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex; gap:6px; flex-wrap:wrap;';

      const loadBtn = document.createElement('button');
      loadBtn.className = 'hud-btn active';
      loadBtn.textContent = 'Load';
      loadBtn.addEventListener('click', () => {
        try {
          importStateJSON(slot.stateJson);
          state.activeSaveSlotId = slot.id;
          state.started = true;
          document.getElementById('start-modal').classList.add('hidden');
          document.getElementById('save-name-input').value = slot.name || 'New Hearth Ridge';
          document.getElementById('cloud-modal').classList.add('hidden');
          addFloatText(state.player.x, state.player.y - 34, `Loaded "${slot.name}"!`, '#9ef0a2');
        } catch (err) {
          showCloudAlert(`Could not load save slot: ${err.message}`, true);
        }
      });

      const overwriteBtn = document.createElement('button');
      overwriteBtn.className = 'hud-btn gold-btn';
      overwriteBtn.textContent = 'Overwrite';
      overwriteBtn.addEventListener('click', () => handleSaveToCloud(slot.id, slot.name));

      const delBtn = document.createElement('button');
      delBtn.className = 'hud-btn warn-active';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        try {
          await deleteSettlement(slot.id);
          if (state.activeSaveSlotId === slot.id) state.activeSaveSlotId = null;
          showCloudAlert(`Deleted save "${slot.name}".`);
        } catch (err) {
          showCloudAlert(`Failed to delete save: ${err.message}`, true);
        }
      });

      actions.appendChild(loadBtn);
      actions.appendChild(overwriteBtn);
      actions.appendChild(delBtn);

      row.appendChild(info);
      row.appendChild(actions);
      list.appendChild(row);
    }
  }

  async function handleSaveToCloud(slotId = null, overrideName = null) {
    clearCloudAlert();
    const inputName = overrideName || document.getElementById('save-name-input').value.trim() || 'New Hearth Ridge';
    try {
      const res = await saveSettlement({
        slotId,
        name: inputName,
        archetype: state.selectedArch,
        tier: getCurrentTierLabel(),
        dayCount: state.dayCount,
        buildingCount: state.buildings.length,
        stateJson: exportStateJSON()
      });
      if (res.redirected) return;
      if (!res.saved) {
        showCloudAlert(res.message || 'Sign in with Google in a full browser tab to save.', false, res.fallbackUrl);
        return;
      }
      state.activeSaveSlotId = res.id;
      showCloudAlert(`Saved "${inputName}" to your Cloud Saves!`);
      addFloatText(state.player.x, state.player.y - 34, 'Settlement Saved!', '#9ef0a2');
    } catch (err) {
      showCloudAlert(`Save failed: ${err.message}`, true);
    }
  }

  function updateResourceHUD() {
    document.getElementById('res-dew').textContent = state.resources.dew;
    document.getElementById('res-mortar').textContent = state.resources.mortar;
    document.getElementById('res-sap').textContent = state.resources.sap;
    document.getElementById('res-brass').textContent = state.resources.brass;

    const totalBeds = state.buildings.reduce((s, b) => s + (b.beds || 0), 0);
    document.getElementById('res-beds').textContent = `${totalBeds}/5`;
    document.getElementById('tier-label').textContent = getCurrentTierLabel();
    if (state.quest.duskSurvived && !state.festivalUnlocked) state.festivalUnlocked = true;

    renderTrayItems();
  }

  function updateVitalsAndClock() {
    const p = state.player;
    document.getElementById('bar-hp').style.width = `${(p.hp / p.maxHp) * 100}%`;
    document.getElementById('bar-stam').style.width = `${(p.stam / p.maxStam) * 100}%`;

    document.getElementById('cd-g1').textContent = p.flashCd > 0 ? `${p.flashCd.toFixed(1)}s` : 'Ready';
    document.getElementById('cd-g2').textContent = p.smokeCd > 0 ? `${p.smokeCd.toFixed(1)}s` : 'Ready';
    document.getElementById('cd-g3').textContent = p.snareCd > 0 ? `${p.snareCd.toFixed(1)}s` : 'Ready';
    document.getElementById('btn-g1').classList.toggle('cooldown', p.flashCd > 0);
    document.getElementById('btn-g2').classList.toggle('cooldown', p.smokeCd > 0);
    document.getElementById('btn-g3').classList.toggle('cooldown', p.snareCd > 0);

    const t = state.timeOfDay;
    const phase = t < 0.35 ? '☀ Morning' : t < 0.65 ? '🌤 Afternoon' : t < 0.8 ? '🌅 Dusk' : '🌙 Night';
    document.getElementById('phase-label').textContent = `${phase} • Day ${state.dayCount}`;
  }

  let userToggledQuest = false;

  function setQuestCollapsed(collapsed, manual = false) {
    if (manual) userToggledQuest = true;
    const panel = document.getElementById('quest-panel');
    const btn = document.getElementById('btn-quest-toggle');
    panel.classList.toggle('collapsed', collapsed);
    if (btn) {
      btn.textContent = collapsed ? '+' : '−';
      btn.setAttribute('aria-expanded', String(!collapsed));
    }
  }

  function updateQuestTracker() {
    const steps = [
      { done: state.quest.foraged, text: `Forage Mortar & Sap in the clearing (${Math.min(3, state.player.harvestedCount)}/3)` },
      { done: state.quest.dryHouse, text: 'Build a dry Red Cap Cottage above the Flood Zone [B]' },
      { done: state.quest.aqueductConnected, text: 'Route a Dew Aqueduct downhill from the NW Sap Spring' },
      { done: state.quest.bridgeBuilt && state.quest.courierDelivered, text: state.quest.bridgeBuilt ? 'Watch Pip haul salvage across your bridge' : 'Span the eastern ravine with a Shelf-Bracket Bridge' },
      { done: state.quest.lampLit && state.quest.duskSurvived, text: 'Place a Resin Lamp & survive First Dusk' }
    ];
    const doneCount = steps.filter((s) => s.done).length;
    const pill = document.getElementById('quest-progress-pill');
    if (pill) pill.textContent = `${doneCount}/${steps.length}`;

    let foundCurrent = false;
    const ul = document.getElementById('quest-list');
    ul.innerHTML = '';
    for (const s of steps) {
      const li = document.createElement('li');
      const isCurrent = !s.done && !foundCurrent;
      if (isCurrent) foundCurrent = true;
      li.className = `quest-item ${s.done ? 'done' : isCurrent ? 'current' : ''}`;
      li.innerHTML = `<span class="q-box">${s.done ? '✓' : ''}</span><span>${s.text}</span>`;
      ul.appendChild(li);
    }
  }

  function renderTrayItems() {
    const container = document.getElementById('tray-items');
    container.innerHTML = '';
    for (const bp of Object.values(BLUEPRINTS)) {
      if (bp.tab !== state.buildTab) continue;
      const cost = getDiscountedCost(bp.cost);
      const btn = document.createElement('button');
      btn.className = `bp-btn ${state.selectedBlueprint === bp.id && !state.deconstructMode ? 'selected' : ''}`;
      const costHtml = Object.entries(cost).map(([k, v]) => {
        const miss = (state.resources[k] || 0) < v;
        return `<span class="${miss ? 'cost-miss' : ''}">${v} ${k}</span>`;
      }).join(' · ');
      btn.innerHTML = `
        <div class="bp-title">${bp.name}</div>
        <div class="bp-verb">${bp.verbLabel}</div>
        <div class="bp-cost">${costHtml}</div>
      `;
      btn.addEventListener('click', () => {
        state.selectedBlueprint = bp.id;
        state.deconstructMode = false;
        state.uprootingId = null;
        state.spanStart = null;
        state.splineNodes = [];
        document.getElementById('btn-deconstruct').classList.remove('warn-active');
        updateBlueprintCard();
        updateSplineBar();
        renderTrayItems();
      });
      container.appendChild(btn);
    }
  }

  function updateBlueprintCard() {
    const card = document.getElementById('bp-card');
    if (!state.buildMode || state.deconstructMode) {
      card.classList.remove('visible');
      return;
    }
    const bp = BLUEPRINTS[state.selectedBlueprint];
    card.classList.add('visible');
    document.getElementById('bpc-name').textContent = state.uprootingId ? `Moving: ${bp.name}` : bp.name;
    document.getElementById('bpc-tag').textContent = bp.verbLabel;
    document.getElementById('bpc-desc').textContent = bp.desc;
  }

  function updateBlueprintStatus(msg, severity = 'ok') {
    const el = document.getElementById('bpc-status');
    el.textContent = msg;
    el.className = `bp-card-status ${severity === 'warn' ? 'warn' : severity === 'err' ? 'err' : ''}`;
  }

  function updateSplineBar() {
    const bar = document.getElementById('spline-bar');
    const bp = BLUEPRINTS[state.selectedBlueprint];
    const showSpline = state.buildMode && bp.verb === 'spline' && state.splineNodes.length > 0;
    const showSpan = state.buildMode && bp.verb === 'span' && !!state.spanStart;
    bar.classList.toggle('visible', showSpline || showSpan);
    document.getElementById('btn-spline-commit').style.display = showSpline ? 'inline-flex' : 'none';
    document.getElementById('btn-spline-undo').style.display = showSpline ? 'inline-flex' : 'none';
    document.getElementById('spline-hint').textContent = showSpline
      ? `Aqueduct: ${state.splineNodes.length} node(s) — Click downhill or Finish`
      : 'Bridge anchor locked — Click target ledge (or Cancel)';
  }

  function setBuildMode(on) {
    state.buildMode = on;
    state.spanStart = null;
    state.splineNodes = [];
    state.uprootingId = null;
    state.deconstructMode = false;
    closeBuildingMenu();
    document.getElementById('btn-deconstruct').classList.remove('warn-active');
    document.getElementById('explore-bar').style.display = on ? 'none' : 'flex';
    document.getElementById('build-tray').classList.toggle('visible', on);
    document.getElementById('build-tools-rail').classList.toggle('visible', on);
    // Auto-compact quest checklist on short screens while Build Mode Blueprint Card is shown
    if (!userToggledQuest && window.innerHeight < 680) {
      setQuestCollapsed(on, false);
    }
    updateBlueprintCard();
    updateSplineBar();
    renderTrayItems();
  }

  function openBuildingMenu(b) {
    state.inspectedBuildingId = b.id;
    const bp = BLUEPRINTS[b.type];
    const menu = document.getElementById('building-menu');
    const sc = Renderer25D.worldToScreen(b.x, b.y, b.e);
    menu.style.left = `${Math.max(14, Math.min(window.innerWidth - 230, sc.x - 100))}px`;
    menu.style.top = `${Math.max(76, Math.min(window.innerHeight - 190, sc.y - 110))}px`;
    document.getElementById('bm-title').textContent = `${b.name} ${b.tier === 2 ? '(Tier 2)' : ''}`;
    document.getElementById('bm-sub').textContent = b.beds > 0
      ? `Dry Shelter • +${b.beds} Beds ${b.hasWater ? '• Hydrated 💧' : ''}`
      : 'Village Utility Structure';

    const upgBtn = document.getElementById('bm-upgrade');
    if (bp && bp.maxTier === 2 && b.tier < 2) {
      const uc = getDiscountedCost(bp.upgradeCost);
      upgBtn.style.display = 'inline-flex';
      upgBtn.textContent = `Upgrade (+2 Beds: ${uc.mortar}M ${uc.sap}S ${uc.brass}B)`;
    } else {
      upgBtn.style.display = 'none';
    }
    menu.classList.add('visible');
  }

  function closeBuildingMenu() {
    state.inspectedBuildingId = null;
    document.getElementById('building-menu').classList.remove('visible');
  }

  function exportStateJSON() {
    return JSON.stringify({
      version: 1,
      archetype: state.selectedArch,
      dayCount: state.dayCount,
      harvestedCount: state.player.harvestedCount,
      tripsCompleted: state.courier.tripsCompleted,
      resources: state.resources,
      buildings: state.buildings,
      bridges: state.bridges,
      aqueducts: state.aqueducts,
      quest: state.quest
    }, null, 2);
  }

  function importStateJSON(str) {
    const parsed = JSON.parse(str);
    if (!Array.isArray(parsed.buildings)) throw new Error('Invalid blueprint JSON');
    if (parsed.archetype && ARCHETYPES[parsed.archetype]) {
      state.selectedArch = parsed.archetype;
      const arch = ARCHETYPES[state.selectedArch];
      document.getElementById('hud-hero-name').textContent = arch.name;
      document.getElementById('hud-hero-perk').textContent = arch.shortPerk;
    }
    if (typeof parsed.dayCount === 'number') state.dayCount = Math.max(1, Math.floor(parsed.dayCount));
    if (typeof parsed.harvestedCount === 'number') state.player.harvestedCount = Math.max(0, Math.floor(parsed.harvestedCount));
    if (typeof parsed.tripsCompleted === 'number') state.courier.tripsCompleted = Math.max(0, Math.floor(parsed.tripsCompleted));
    state.resources = { ...state.resources, ...(parsed.resources || {}) };
    state.buildings = parsed.buildings;
    state.bridges = parsed.bridges || [];
    state.aqueducts = parsed.aqueducts || [];
    if (parsed.quest) state.quest = { ...state.quest, ...parsed.quest };
    BuildSystem.refreshAqueductNetwork();
    updateResourceHUD();
    updateQuestTracker();
  }

  return {
    showCloudAlert, clearCloudAlert, renderCloudSavesList, handleSaveToCloud,
    setQuestCollapsed, updateResourceHUD, updateVitalsAndClock, updateQuestTracker, renderTrayItems,
    updateBlueprintCard, updateBlueprintStatus, updateSplineBar, setBuildMode,
    openBuildingMenu, closeBuildingMenu, exportStateJSON, importStateJSON
  };
})();

// =========================================================================
// 9. INPUT & EVENT WIRING
// =========================================================================
function bindEvents() {
  const canvas = document.getElementById('world');
  window.addEventListener('resize', Renderer25D.resize);

  // Archetype selection cards
  document.querySelectorAll('.arch-card').forEach((card) => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.arch-card').forEach((c) => c.classList.remove('selected'));
      card.classList.add('selected');
      state.selectedArch = card.dataset.arch;
    });
  });

  document.getElementById('btn-begin').addEventListener('click', () => {
    state.started = true;
    document.getElementById('start-modal').classList.add('hidden');
    const arch = ARCHETYPES[state.selectedArch];
    document.getElementById('hud-hero-name').textContent = arch.name;
    document.getElementById('hud-hero-perk').textContent = arch.shortPerk;
    UI.updateResourceHUD();
    UI.updateQuestTracker();
    showDialogue('Elder Moss-Cap', 'Welcome to New Hearth Ridge! Walk around with WASD and press [E] to gather Mortar & Sap, then open Build Mode [B] to raise our first dry Red Cap Cottage.', '🍄');
  });

  // Touch D-Pad
  document.querySelectorAll('#touch-pad [data-key]').forEach((btn) => {
    const code = btn.dataset.key;
    btn.addEventListener('pointerdown', (e) => { e.preventDefault(); state.input.keys[code] = true; });
    const stop = () => { state.input.keys[code] = false; };
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('pointerleave', stop);
  });
  document.getElementById('tpad-dash').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (state.started && !state.buildMode) Simulation.triggerDash();
  });

  // Keyboard
  window.addEventListener('keydown', (e) => {
    const modalOpen = !document.getElementById('json-modal').classList.contains('hidden')
                   || !document.getElementById('cloud-modal').classList.contains('hidden');
    if (modalOpen) return;

    state.input.keys[e.code] = true;
    if (!state.started) return;

    if (e.code === 'KeyB') {
      UI.setBuildMode(!state.buildMode);
    } else if (e.code === 'Escape') {
      if (state.splineNodes.length > 0) { state.splineNodes.pop(); UI.updateSplineBar(); }
      else if (state.spanStart) { state.spanStart = null; UI.updateSplineBar(); }
      else if (state.uprootingId) { state.uprootingId = null; UI.updateBlueprintCard(); }
      else if (state.buildMode) UI.setBuildMode(false);
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (!state.buildMode) Simulation.triggerDash();
    } else if (e.code === 'KeyE') {
      if (state.buildMode) state.rotationDeg = (state.rotationDeg + (state.snapGrid ? 45 : 15)) % 360;
      else Simulation.tryForageOrInteract();
    } else if (e.code === 'KeyQ' && state.buildMode) {
      state.rotationDeg = (state.rotationDeg - (state.snapGrid ? 45 : 15) + 360) % 360;
    } else if (e.code === 'KeyG' && state.buildMode) {
      state.snapGrid = !state.snapGrid;
      const b = document.getElementById('btn-snap');
      b.textContent = `Snap: ${state.snapGrid ? 'ON' : 'OFF'} (G)`;
      b.classList.toggle('active', state.snapGrid);
    } else if (e.code === 'KeyR' && state.buildMode) {
      state.roofPeek = !state.roofPeek;
      document.getElementById('btn-roof-peek').classList.toggle('active', state.roofPeek);
    } else if (e.code === 'KeyX' && state.buildMode) {
      state.deconstructMode = !state.deconstructMode;
      document.getElementById('btn-deconstruct').classList.toggle('warn-active', state.deconstructMode);
      UI.updateBlueprintCard();
      UI.renderTrayItems();
    } else if (e.code === 'Digit1' && !state.buildMode) Simulation.useGadget(1);
    else if (e.code === 'Digit2' && !state.buildMode) Simulation.useGadget(2);
    else if (e.code === 'Digit3' && !state.buildMode) Simulation.useGadget(3);
  });

  window.addEventListener('keyup', (e) => { state.input.keys[e.code] = false; });

  // Pointer Events on Canvas
  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    state.input.mouseScreenX = e.clientX - rect.left;
    state.input.mouseScreenY = e.clientY - rect.top;
    const w = Renderer25D.screenToWorld(state.input.mouseScreenX, state.input.mouseScreenY);
    state.input.mouseWorldX = w.x; state.input.mouseWorldY = w.y;
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (!state.started) return;
    const rect = canvas.getBoundingClientRect();
    const w = Renderer25D.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    state.input.mouseWorldX = w.x; state.input.mouseWorldY = w.y;

    if (e.button === 2) {
      if (state.splineNodes.length > 0) { state.splineNodes.pop(); UI.updateSplineBar(); }
      else if (state.spanStart) { state.spanStart = null; UI.updateSplineBar(); }
      else if (state.uprootingId) { state.uprootingId = null; UI.updateBlueprintCard(); }
      else UI.closeBuildingMenu();
      return;
    }

    if (state.buildMode) {
      BuildSystem.handleWorldClick(w.x, w.y);
    } else {
      // Clicking directly on Elder Moss-Cap or a nearby resource node interacts/forages intuitively
      const clickedElder = Math.hypot(w.x - state.elder.x, w.y - state.elder.y) < 34
        && Math.hypot(state.player.x - state.elder.x, state.player.y - state.elder.y) < 95;
      const clickedNode = state.resourceNodes.find(
        (n) => n.amount > 0
          && Math.hypot(w.x - n.x, w.y - n.y) < 32
          && Math.hypot(state.player.x - n.x, state.player.y - n.y) < 92
      );
      if (clickedElder || clickedNode) {
        Simulation.tryForageOrInteract();
      } else {
        Simulation.shootSlingshot(w.x, w.y);
      }
    }
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    if (state.buildMode) {
      e.preventDefault();
      const step = state.snapGrid ? 45 : 15;
      state.rotationDeg = (state.rotationDeg + (e.deltaY > 0 ? step : -step) + 360) % 360;
    }
  }, { passive: false });

  // HUD Controls
  document.getElementById('btn-quest-toggle').addEventListener('click', () => {
    const collapsed = document.getElementById('quest-panel').classList.contains('collapsed');
    UI.setQuestCollapsed(!collapsed, true);
  });
  document.getElementById('btn-slingshot').addEventListener('click', () => {
    if (!state.started || state.buildMode) return;
    const p = state.player;
    let nearest = null, bestD = 420;
    for (const en of state.enemies) {
      const d = Math.hypot(en.x - p.x, en.y - p.y);
      if (d < bestD) { bestD = d; nearest = en; }
    }
    if (nearest) {
      Simulation.shootSlingshot(nearest.x, nearest.y);
    } else {
      Simulation.shootSlingshot(p.x + Math.cos(p.facing) * 140, p.y + Math.sin(p.facing) * 140);
    }
  });
  document.getElementById('btn-toggle-build').addEventListener('click', () => UI.setBuildMode(true));
  document.getElementById('btn-exit-build').addEventListener('click', () => UI.setBuildMode(false));
  document.getElementById('btn-g1').addEventListener('click', () => Simulation.useGadget(1));
  document.getElementById('btn-g2').addEventListener('click', () => Simulation.useGadget(2));
  document.getElementById('btn-g3').addEventListener('click', () => Simulation.useGadget(3));
  document.getElementById('btn-interact').addEventListener('click', () => Simulation.tryForageOrInteract());
  document.getElementById('dlg-close').addEventListener('click', () => {
    document.getElementById('dialogue-banner').classList.remove('visible');
  });

  document.getElementById('btn-skip-dusk').addEventListener('click', () => {
    state.timeOfDay = 0.705;
    state.duskWaveSpawned = false;
    addFloatText(state.player.x, state.player.y - 36, 'Sun dipping into Dusk...', '#f0bc5e');
  });

  document.getElementById('btn-snap').addEventListener('click', () => {
    state.snapGrid = !state.snapGrid;
    const b = document.getElementById('btn-snap');
    b.textContent = `Snap: ${state.snapGrid ? 'ON' : 'OFF'} (G)`;
    b.classList.toggle('active', state.snapGrid);
  });
  document.getElementById('btn-roof-peek').addEventListener('click', () => {
    state.roofPeek = !state.roofPeek;
    document.getElementById('btn-roof-peek').classList.toggle('active', state.roofPeek);
  });
  document.getElementById('btn-flood-overlay').addEventListener('click', () => {
    state.showFloodOverlay = !state.showFloodOverlay;
    const b = document.getElementById('btn-flood-overlay');
    b.textContent = `Flood Zone: ${state.showFloodOverlay ? 'ON' : 'OFF'}`;
    b.classList.toggle('active', state.showFloodOverlay);
  });
  document.getElementById('btn-rotate').addEventListener('click', () => {
    state.rotationDeg = (state.rotationDeg + 45) % 360;
  });
  document.getElementById('btn-deconstruct').addEventListener('click', () => {
    state.deconstructMode = !state.deconstructMode;
    document.getElementById('btn-deconstruct').classList.toggle('warn-active', state.deconstructMode);
    UI.updateBlueprintCard();
    UI.renderTrayItems();
  });

  document.querySelectorAll('.tray-tabs [data-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      document.querySelectorAll('.tray-tabs [data-tab]').forEach((b) => b.classList.remove('active'));
      tabBtn.classList.add('active');
      state.buildTab = tabBtn.dataset.tab;
      const firstBp = Object.values(BLUEPRINTS).find((bp) => bp.tab === state.buildTab);
      if (firstBp) state.selectedBlueprint = firstBp.id;
      state.deconstructMode = false;
      state.spanStart = null;
      state.splineNodes = [];
      document.getElementById('btn-deconstruct').classList.remove('warn-active');
      UI.renderTrayItems();
      UI.updateBlueprintCard();
      UI.updateSplineBar();
    });
  });

  document.getElementById('btn-spline-undo').addEventListener('click', () => { state.splineNodes.pop(); UI.updateSplineBar(); });
  document.getElementById('btn-spline-commit').addEventListener('click', () => BuildSystem.commitSpline());
  document.getElementById('btn-spline-cancel').addEventListener('click', () => { state.splineNodes = []; state.spanStart = null; UI.updateSplineBar(); });

  document.getElementById('bm-upgrade').addEventListener('click', () => {
    const b = state.buildings.find((item) => item.id === state.inspectedBuildingId);
    if (!b) return;
    const bp = BLUEPRINTS[b.type];
    const uc = getDiscountedCost(bp.upgradeCost);
    if (!canAfford(uc)) { addFloatText(b.x, b.y - 30, 'Need Mortar, Sap & Brass!', '#e56a54'); return; }
    spendResources(uc);
    b.tier = 2; b.beds += 2;
    addFloatText(b.x, b.y - 42, 'Upgraded to Two-Story Cap! +2 Beds', '#ffe48c');
    spawnParticles(b.x, b.y - 20, '#ffe48c', 18, 85, 3.5);
    UI.closeBuildingMenu();
    UI.updateResourceHUD();
  });
  document.getElementById('bm-move').addEventListener('click', () => {
    state.uprootingId = state.inspectedBuildingId;
    UI.closeBuildingMenu();
    UI.updateBlueprintCard();
  });
  document.getElementById('bm-refund').addEventListener('click', () => {
    const idx = state.buildings.findIndex((item) => item.id === state.inspectedBuildingId);
    if (idx >= 0) {
      const b = state.buildings[idx];
      refundResources(b.cost || {});
      state.buildings.splice(idx, 1);
      addFloatText(b.x, b.y - 30, '100% Refunded', '#a8e59b');
      BuildSystem.refreshAqueductNetwork();
      UI.updateResourceHUD();
    }
    UI.closeBuildingMenu();
  });
  document.getElementById('bm-close').addEventListener('click', () => UI.closeBuildingMenu());

  // Cloud Saves / Load Modal
  const openCloudModal = () => {
    UI.clearCloudAlert();
    if (isEmbeddedPreview() && !state.cloudUser) {
      UI.showCloudAlert('Sign-in popups work best in a standalone browser tab.', false, getStandaloneUrl());
    }
    UI.renderCloudSavesList();
    document.getElementById('cloud-modal').classList.remove('hidden');
  };
  document.getElementById('btn-cloud-saves').addEventListener('click', openCloudModal);
  document.getElementById('btn-start-load').addEventListener('click', openCloudModal);
  document.getElementById('btn-cloud-to-json').addEventListener('click', () => {
    document.getElementById('cloud-modal').classList.add('hidden');
    document.getElementById('json-text').value = UI.exportStateJSON();
    document.getElementById('json-modal').classList.remove('hidden');
  });
  document.getElementById('btn-cloud-close').addEventListener('click', () => {
    document.getElementById('cloud-modal').classList.add('hidden');
  });
  document.getElementById('btn-google-signin').addEventListener('click', async () => {
    UI.clearCloudAlert();
    try {
      const res = await signInWithGoogle();
      if (res.redirected) return;
      if (!res.user && res.fallbackUrl) {
        UI.showCloudAlert(res.message || 'Please open in a browser tab to sign in with Google.', false, res.fallbackUrl);
      }
    } catch (err) {
      UI.showCloudAlert(`Sign-in failed: ${err.message}`, true);
    }
  });
  document.getElementById('btn-google-signout').addEventListener('click', async () => {
    await signOutUser();
    state.activeSaveSlotId = null;
    UI.showCloudAlert('Signed out. You can continue playing locally or sign back in anytime.');
  });
  document.getElementById('btn-save-new').addEventListener('click', () => UI.handleSaveToCloud(null));

  // JSON Modal
  document.getElementById('btn-save-json').addEventListener('click', () => {
    document.getElementById('json-text').value = UI.exportStateJSON();
    document.getElementById('json-modal').classList.remove('hidden');
  });
  document.getElementById('btn-json-close').addEventListener('click', () => {
    document.getElementById('json-modal').classList.add('hidden');
  });
  document.getElementById('btn-json-copy').addEventListener('click', () => {
    const ta = document.getElementById('json-text');
    ta.select();
    navigator.clipboard?.writeText(ta.value).catch(() => {});
    addFloatText(state.player.x, state.player.y - 32, 'JSON Copied!', '#a8e59b');
  });
  document.getElementById('btn-json-load').addEventListener('click', () => {
    try {
      UI.importStateJSON(document.getElementById('json-text').value);
      state.started = true;
      document.getElementById('start-modal').classList.add('hidden');
      document.getElementById('json-modal').classList.add('hidden');
      addFloatText(state.player.x, state.player.y - 34, 'Blueprint Loaded!', '#7ce878');
    } catch (err) {
      alert('Could not parse blueprint JSON: ' + err.message);
    }
  });
}

// =========================================================================
// 10. BOOT, AUTH SUBSCRIPTION & MAIN LOOP
// =========================================================================
WorldMap.bakeTerrain();
initWorldEntities();
Renderer25D.resize();
bindEvents();
UI.updateResourceHUD();
UI.updateQuestTracker();
if (window.innerWidth < 520) UI.setQuestCollapsed(true, false);

subscribeAuthAndSettlements(
  (user) => {
    state.cloudUser = user;
    const label = document.getElementById('cloud-account-label');
    const inBtn = document.getElementById('btn-google-signin');
    const outBtn = document.getElementById('btn-google-signout');
    const topBtn = document.getElementById('btn-cloud-saves');
    if (user) {
      label.textContent = `Signed in as ${user.displayName || user.email || 'Woodland Keeper'}`;
      inBtn.style.display = 'none';
      outBtn.style.display = 'inline-flex';
      topBtn.textContent = 'Save / Load ✓';
    } else {
      label.textContent = 'Playing as guest — sign in to save or load';
      inBtn.style.display = 'inline-flex';
      outBtn.style.display = 'none';
      topBtn.textContent = 'Save / Load';
    }
    UI.renderCloudSavesList();
  },
  (saves) => {
    state.cloudSaves = saves;
    UI.renderCloudSavesList();
  },
  (err) => {
    UI.showCloudAlert(`Could not load Cloud Saves: ${err.message}`, true);
  }
);

let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) * 0.001);
  lastTime = now;
  Simulation.update(dt);
  Renderer25D.render(now);
  if (state.started) UI.updateVitalsAndClock();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
