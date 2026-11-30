// Emberfall — the world: one clearing, a day that turns, and everything in it.
// The simulation is pure data: createWorld builds it from a seeded random source,
// stepWorld advances it one fixed step from a command, and returns event flags
// the loop turns into sounds and announcements. Nothing here touches the DOM.

import {
  DAY_LENGTH, FIELD, FOOD, COSTS, FIRE, TORCH, WOLF, NODE, PLAYER,
  HUNGER_DRAIN, STARVE_DRAIN, REGEN_RATE, REGEN_HUNGER_ABOVE,
  WIN_DAY, lightAt, phaseAt,
} from './config.js';

export const EVENT_CHOP = 1;
export const EVENT_GATHER = 2;
export const EVENT_HURT = 4;
export const EVENT_WOLF_DOWN = 8;
export const EVENT_CRAFT = 16;
export const EVENT_EAT = 32;
export const EVENT_OVER = 64;
export const EVENT_WIN = 128;
export const EVENT_REST = 256;
export const EVENT_HOWL = 512;
export const EVENT_DENIED = 1024;

const CRAFT_NAMES = {
  fire: 'Campfire',
  shelter: 'Shelter',
  torch: 'Torch',
  spear: 'Spear',
  roast: 'Roast berries',
};

/** A fresh world from `rng`. The player wakes at dawn of day 1 in the clearing. */
export function createWorld(rng) {
  const state = {
    rng,
    day: 1,
    dayTime: 2,
    elapsed: 0,
    player: {
      x: FIELD.width / 2,
      y: FIELD.height / 2 + 60,
      face: -Math.PI / 2,
      hp: 100,
      hunger: 100,
      swingT: 0,
      swingCd: 0,
      hurtT: 0,
      torchT: 0,
      hasSpear: false,
      moving: false,
    },
    inv: { wood: 0, stone: 0, berry: 0, herb: 0, roast: 0, pelt: 0 },
    nodes: [],
    builds: [],
    wolves: [],
    particles: [],
    floats: [],
    decor: [],
    clouds: [],
    birds: [],
    fireflies: [],
    rain: { active: false, t: 0, next: 45 + rng.next() * 40 },
    wolfTimer: 4,
    stats: { gathered: 0, built: 0, kills: 0, eaten: 0 },
    over: false,
    win: false,
    overReason: '',
    lastHurt: '',
    message: 'Chop a pine, pick berries, and build a fire before dark.',
    messageT: 6,
    craftOpen: false,
  };
  scatterNodes(state);
  scatterDecor(state);
  for (let i = 0; i < 4; i += 1) {
    state.clouds.push({ x: rng.range(0, FIELD.width), y: rng.range(18, 110), speed: rng.range(4, 10), scale: rng.range(0.7, 1.4) });
  }
  for (let i = 0; i < 3; i += 1) {
    state.birds.push({ x: rng.range(0, FIELD.width), y: rng.range(30, 120), vx: rng.range(24, 40) * (rng.next() < 0.5 ? 1 : -1), flap: rng.range(0, 6) });
  }
  return state;
}

/** Put the world back to a fresh dawn of day 1 with a new seed. */
export function resetWorld(state, rng) {
  const fresh = createWorld(rng);
  for (const key of Object.keys(fresh)) state[key] = fresh[key];
}

function scatterNodes(state) {
  const { rng } = state;
  const spots = [];
  function spot(minDist) {
    for (let tries = 0; tries < 60; tries += 1) {
      const x = rng.range(70, FIELD.width - 70);
      const y = rng.range(190, FIELD.height - 50);
      const nearCentre = Math.hypot(x - FIELD.width / 2, y - (FIELD.height / 2 + 60)) < 110;
      if (nearCentre) continue;
      if (spots.every((s) => Math.hypot(s.x - x, s.y - y) > minDist)) {
        spots.push({ x, y });
        return { x, y };
      }
    }
    return { x: rng.range(90, FIELD.width - 90), y: rng.range(200, FIELD.height - 70) };
  }
  const kinds = [
    ...Array.from({ length: 14 }, () => 'tree'),
    ...Array.from({ length: 7 }, () => 'rock'),
    ...Array.from({ length: 7 }, () => 'bush'),
    ...Array.from({ length: 5 }, () => 'herb'),
  ];
  for (const kind of kinds) {
    const { x, y } = spot(kind === 'tree' ? 86 : 64);
    const def = NODE[kind];
    state.nodes.push({
      kind, x, y,
      hp: def.hits,
      maxHp: def.hits,
      radius: def.radius,
      empty: false,
      regrowT: 0,
      shake: 0,
      sway: rng.range(0, Math.PI * 2),
    });
  }
}

function scatterDecor(state) {
  const { rng } = state;
  for (let i = 0; i < 46; i += 1) {
    state.decor.push({ kind: 'tuft', x: rng.range(30, FIELD.width - 30), y: rng.range(175, FIELD.height - 20), s: rng.range(0.7, 1.3) });
  }
  for (let i = 0; i < 18; i += 1) {
    state.decor.push({ kind: 'flower', x: rng.range(30, FIELD.width - 30), y: rng.range(180, FIELD.height - 20), hue: rng.pick(['#e8e6f0', '#f2c94c', '#e87ea1']) });
  }
  for (let i = 0; i < 9; i += 1) {
    state.decor.push({ kind: 'dirt', x: rng.range(60, FIELD.width - 60), y: rng.range(190, FIELD.height - 40), r: rng.range(18, 42) });
  }
}

export function phase(state) {
  return phaseAt(state.dayTime);
}

export function lightLevel(state) {
  return lightAt(state.dayTime);
}

export function fireRadius(state) {
  return state.rain.active ? FIRE.rainLightRadius : FIRE.lightRadius;
}

export function nearestFire(state, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const build of state.builds) {
    if (build.kind !== 'fire') continue;
    const d = Math.hypot(build.x - x, build.y - y);
    if (d < bestD) {
      bestD = d;
      best = build;
    }
  }
  return best === null ? null : { build: best, dist: bestD };
}

export function playerNearFire(state) {
  const found = nearestFire(state, state.player.x, state.player.y);
  return found !== null && found.dist < fireRadius(state);
}

function say(state, text, seconds = 4) {
  state.message = text;
  state.messageT = seconds;
}

function addFloat(state, x, y, text, color = '#f5efdd') {
  state.floats.push({ x, y, text, life: 1.4, max: 1.4, color });
}

function burst(state, x, y, color, count, speed = 90) {
  for (let i = 0; i < count; i += 1) {
    const angle = state.rng.range(0, Math.PI * 2);
    const v = state.rng.range(speed * 0.3, speed);
    state.particles.push({
      x, y,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v - 40,
      life: state.rng.range(0.4, 0.9),
      max: 0.9,
      size: state.rng.range(2, 5),
      color,
      grav: 220,
    });
  }
}

function canAfford(state, cost) {
  return Object.entries(cost).every(([key, amount]) => state.inv[key] >= amount);
}

function costText(cost) {
  return Object.entries(cost)
    .map(([key, amount]) => `${amount} ${key}`)
    .join(' + ');
}

function tryCraft(state, kind) {
  const cost = COSTS[kind];
  if (!cost) return 0;
  if (kind === 'roast') {
    const fire = nearestFire(state, state.player.x, state.player.y);
    if (fire === null || fire.dist > 150) {
      say(state, 'Roast berries at a campfire — build one first (key 1).');
      return EVENT_DENIED;
    }
  }
  if (!canAfford(state, cost)) {
    say(state, `${CRAFT_NAMES[kind]} needs ${costText(cost)}.`);
    return EVENT_DENIED;
  }
  for (const [key, amount] of Object.entries(cost)) state.inv[key] -= amount;
  const p = state.player;
  if (kind === 'fire' || kind === 'shelter') {
    const bx = Math.max(50, Math.min(FIELD.width - 50, p.x + Math.cos(p.face) * 52));
    const by = Math.max(185, Math.min(FIELD.height - 40, p.y + Math.sin(p.face) * 52));
    state.builds.push({ kind, x: bx, y: by, flicker: state.rng.range(0, 6) });
    burst(state, bx, by, kind === 'fire' ? '#ff9a3c' : '#8a6b48', 14, 70);
    say(state, kind === 'fire' ? 'Campfire built — its light holds the wolves back.' : 'Shelter built — press R beside it at night to sleep till dawn.');
  } else if (kind === 'torch') {
    p.torchT = TORCH.duration;
    say(state, 'Torch lit — your own small circle of light.');
  } else if (kind === 'spear') {
    p.hasSpear = true;
    say(state, 'Spear crafted — one clean hit fells a wolf.');
  } else if (kind === 'roast') {
    state.inv.roast += 1;
    say(state, 'Roast berries ready — press F to eat (fills hunger, warms you).');
  }
  state.stats.built += 1;
  return EVENT_CRAFT;
}

function tryEat(state, kind) {
  if (state.inv[kind] <= 0) {
    say(state, `No ${kind === 'roast' ? 'roast berries' : kind === 'berry' ? 'berries' : 'herbs'} to eat — gather some first.`);
    return EVENT_DENIED;
  }
  const food = FOOD[kind];
  state.inv[kind] -= 1;
  const p = state.player;
  p.hunger = Math.min(100, p.hunger + food.hunger);
  p.hp = Math.min(100, p.hp + food.health);
  state.stats.eaten += 1;
  addFloat(state, p.x, p.y - 30, kind === 'herb' ? '+20 health' : `+${food.hunger} hunger`, '#9be07a');
  say(state, kind === 'herb' ? 'Bitter, but your wounds close a little.' : 'Eaten. The hollow feeling eases.');
  return EVENT_EAT;
}

function swing(state) {
  const p = state.player;
  p.swingT = PLAYER.swingTime;
  p.swingCd = PLAYER.swingCooldown;
  let events = EVENT_CHOP;
  let best = null;
  let bestD = Infinity;
  const reach = PLAYER.swingReach + (p.hasSpear ? 26 : 0);
  function consider(x, y, radius, target) {
    const dx = x - p.x;
    const dy = y - p.y;
    const d = Math.hypot(dx, dy);
    if (d > reach + radius) return;
    const angle = Math.atan2(dy, dx);
    let diff = Math.abs(angle - p.face);
    if (diff > Math.PI) diff = Math.PI * 2 - diff;
    if (diff > PLAYER.swingArc / 2 && d > PLAYER.radius + radius + 6) return;
    if (d < bestD) {
      bestD = d;
      best = target;
    }
  }
  for (const node of state.nodes) {
    if (node.empty) continue;
    consider(node.x, node.y, node.radius, { type: 'node', node });
  }
  for (const wolf of state.wolves) {
    consider(wolf.x, wolf.y, WOLF.radius, { type: 'wolf', wolf });
  }
  if (best === null) return events;
  if (best.type === 'node') {
    const node = best.node;
    node.hp -= 1;
    node.shake = 0.25;
    burst(state, node.x, node.y - 10, node.kind === 'tree' ? '#7fb069' : node.kind === 'rock' ? '#9aa0a8' : '#d43d4f', 6, 60);
    if (node.hp > 0) return events;
    const def = NODE[node.kind];
    for (const [key, amount] of Object.entries(def.yield)) {
      state.inv[key] += amount;
      addFloat(state, node.x, node.y - node.radius - 8, `+${amount} ${key}`, '#ffd23c');
    }
    state.stats.gathered += 1;
    burst(state, node.x, node.y, '#ffd23c', 10, 80);
    if (def.regrow) {
      node.empty = true;
      node.regrowT = def.regrow;
      node.hp = def.hits;
    } else {
      state.nodes.splice(state.nodes.indexOf(node), 1);
      state.decor.push({ kind: 'stump', x: node.x, y: node.y, r: 12 });
    }
    return events | EVENT_GATHER;
  }
  const wolf = best.wolf;
  wolf.hp -= p.hasSpear ? 2 : 1;
  wolf.hurtT = 0.3;
  burst(state, wolf.x, wolf.y, '#e5534b', 10, 110);
  if (wolf.hp > 0) return events;
  state.wolves.splice(state.wolves.indexOf(wolf), 1);
  state.inv.pelt += 1;
  state.stats.kills += 1;
  addFloat(state, wolf.x, wolf.y - 20, '+1 pelt', '#cfd6e4');
  burst(state, wolf.x, wolf.y, '#8d9299', 16, 130);
  return events | EVENT_WOLF_DOWN;
}

function spawnWolf(state) {
  const { rng } = state;
  const side = rng.int(0, 3);
  let x;
  let y;
  if (side === 0) { x = rng.range(40, FIELD.width - 40); y = 175; }
  else if (side === 1) { x = rng.range(40, FIELD.width - 40); y = FIELD.height - 30; }
  else if (side === 2) { x = 40; y = rng.range(185, FIELD.height - 40); }
  else { x = FIELD.width - 40; y = rng.range(185, FIELD.height - 40); }
  if (Math.hypot(x - state.player.x, y - state.player.y) < 300) return;
  state.wolves.push({
    x, y,
    hp: WOLF.hitsToKill,
    atkCd: 0,
    hurtT: 0,
    mode: 'charge',
    angle: rng.range(0, Math.PI * 2),
    orbit: rng.next() < 0.5 ? 1 : -1,
    howled: false,
  });
}

function stepWolves(state, dt) {
  const p = state.player;
  const speed = WOLF.speed + WOLF.speedPerDay * (state.day - 1);
  const nowPhase = phase(state);
  for (let i = state.wolves.length - 1; i >= 0; i -= 1) {
    const wolf = state.wolves[i];
    wolf.atkCd -= dt;
    wolf.hurtT -= dt;
    if (nowPhase !== 'night') {
      // Daylight sends them running for the treeline.
      const cx = FIELD.width / 2;
      const cy = FIELD.height / 2;
      const away = Math.atan2(wolf.y - cy, wolf.x - cx);
      wolf.x += Math.cos(away) * speed * 1.4 * dt;
      wolf.y += Math.sin(away) * speed * 1.4 * dt;
      if (wolf.x < 20 || wolf.x > FIELD.width - 20 || wolf.y < 160 || wolf.y > FIELD.height - 10) {
        state.wolves.splice(i, 1);
      }
      continue;
    }
    const fire = nearestFire(state, wolf.x, wolf.y);
    const inLight = fire !== null && fire.dist < fireRadius(state) + 10;
    const distPlayer = Math.hypot(p.x - wolf.x, p.y - wolf.y);
    const playerLit = playerNearFire(state);
    if (playerLit && inLight) {
      // The fire holds them: they orbit its edge, waiting for a mistake,
      // never cutting across the light toward the player.
      wolf.mode = 'stalk';
      const fx = fire.build.x;
      const fy = fire.build.y;
      const dx = wolf.x - fx;
      const dy = wolf.y - fy;
      const r = Math.hypot(dx, dy) || 1;
      const targetR = fireRadius(state) + 46;
      const ux = dx / r;
      const uy = dy / r;
      const radialSpeed = Math.max(-speed * 0.75, Math.min(speed * 0.75, (targetR - r) * 2));
      const tx = -uy * wolf.orbit;
      const ty = ux * wolf.orbit;
      wolf.x += (ux * radialSpeed + tx * speed * 0.55) * dt;
      wolf.y += (uy * radialSpeed + ty * speed * 0.55) * dt;
    } else {
      wolf.mode = 'charge';
      const d = Math.max(distPlayer, 0.001);
      wolf.x += ((p.x - wolf.x) / d) * speed * dt;
      wolf.y += ((p.y - wolf.y) / d) * speed * dt;
    }
    if (distPlayer < WOLF.radius + PLAYER.radius + 6 && wolf.atkCd <= 0 && p.hurtT <= 0) {
      wolf.atkCd = WOLF.biteCooldown;
      p.hp -= WOLF.bite;
      p.hurtT = PLAYER.hurtTime;
      state.lastHurt = 'wolf';
      const away = Math.atan2(p.y - wolf.y, p.x - wolf.x);
      p.x = Math.max(24, Math.min(FIELD.width - 24, p.x + Math.cos(away) * 26));
      p.y = Math.max(165, Math.min(FIELD.height - 24, p.y + Math.sin(away) * 26));
      burst(state, p.x, p.y, '#e5534b', 10, 120);
      say(state, 'A wolf bites you! Stay by the fire, or drive it off with your axe.');
      return EVENT_HURT;
    }
    if (!wolf.howled && distPlayer < 420) {
      wolf.howled = true;
      return EVENT_HOWL;
    }
  }
  return 0;
}

/**
 * Advance the world one fixed step. `cmd` carries the player's intent this step:
 * { mx, my, use, craft, eat, rest, toggleCraft, aimX, aimY } — all optional.
 * Returns event flags for sounds and announcements.
 */
export function stepWorld(state, dt, cmd = {}) {
  if (state.over || state.win) {
    updateAmbient(state, dt);
    return 0;
  }
  let events = 0;
  const p = state.player;

  // --- the day turns ---
  state.dayTime += dt;
  state.elapsed += dt;
  if (state.dayTime >= DAY_LENGTH) {
    state.dayTime -= DAY_LENGTH;
    state.day += 1;
    state.wolfTimer = 2;
    if (state.day >= WIN_DAY) {
      state.win = true;
      say(state, 'Dawn of the fourth day — you survived the Long Night!');
      return EVENT_WIN;
    }
    say(state, `Day ${state.day} dawns. The wolves are gone — for now.`);
  }
  const nowPhase = phase(state);

  // --- weather ---
  if (state.rain.active) {
    state.rain.t -= dt;
    if (state.rain.t <= 0) {
      state.rain.active = false;
      state.rain.next = state.elapsed + 45 + state.rng.next() * 60;
      say(state, 'The rain passes. The fire burns bright again.');
    }
  } else if (state.elapsed > state.rain.next && nowPhase !== 'night') {
    state.rain.active = true;
    state.rain.t = 20 + state.rng.next() * 20;
    say(state, 'Rain rolls in — the fire burns lower, and the dark feels closer.');
  }

  // --- the player moves ---
  const mx = cmd.mx ?? 0;
  const my = cmd.my ?? 0;
  p.moving = mx !== 0 || my !== 0;
  if (p.moving) {
    p.x = Math.max(24, Math.min(FIELD.width - 24, p.x + mx * PLAYER.speed * dt));
    p.y = Math.max(165, Math.min(FIELD.height - 24, p.y + my * PLAYER.speed * dt));
    p.face = Math.atan2(my, mx);
  }
  if (cmd.aimX !== undefined && cmd.aimY !== undefined) {
    const dx = cmd.aimX - p.x;
    const dy = cmd.aimY - p.y;
    if (Math.hypot(dx, dy) > 30) p.face = Math.atan2(dy, dx);
  }
  p.swingCd -= dt;
  p.swingT -= dt;
  p.hurtT -= dt;
  p.torchT -= dt;

  if (cmd.toggleCraft) state.craftOpen = !state.craftOpen;
  if (cmd.use && p.swingCd <= 0) events |= swing(state);
  if (cmd.craft) events |= tryCraft(state, cmd.craft);
  if (cmd.eat) events |= tryEat(state, cmd.eat);

  // --- rest: sleep the night away beside a shelter ---
  if (cmd.rest && nowPhase === 'night') {
    const shelter = state.builds.find((b) => b.kind === 'shelter' && Math.hypot(b.x - p.x, b.y - p.y) < 90);
    if (shelter) {
      state.wolves.length = 0;
      state.dayTime = 0;
      state.day += 1;
      state.wolfTimer = 2;
      p.hp = Math.min(100, p.hp + 15);
      p.hunger = Math.max(0, p.hunger - 25);
      p.torchT = 0;
      if (state.day >= WIN_DAY) {
        state.win = true;
        return EVENT_WIN;
      }
      say(state, `You sleep under the shelter and wake to day ${state.day}.`);
      return EVENT_REST;
    }
    say(state, 'No shelter close by — build one (key 2) to sleep the night away.');
    events |= EVENT_DENIED;
  }

  // --- gathering nodes regrow ---
  for (const node of state.nodes) {
    node.shake = Math.max(0, node.shake - dt);
    node.sway += dt;
    if (node.empty) {
      node.regrowT -= dt;
      if (node.regrowT <= 0) {
        node.empty = false;
        node.hp = node.maxHp;
      }
    }
  }

  // --- wolves come with the night ---
  if (nowPhase === 'night') {
    state.wolfTimer -= dt;
    const cap = Math.min(1 + state.day, 4);
    if (state.wolfTimer <= 0 && state.wolves.length < cap) {
      spawnWolf(state);
      state.wolfTimer = 11 + state.rng.next() * 5;
    }
  }
  events |= stepWolves(state, dt);

  // --- hunger and health ---
  p.hunger -= HUNGER_DRAIN * dt;
  if (p.hunger <= 0) {
    p.hunger = 0;
    p.hp -= STARVE_DRAIN * dt;
    state.lastHurt = 'starve';
    if (p.hurtT <= -2) say(state, 'You are starving — eat something, quickly!');
  } else if (p.hunger > REGEN_HUNGER_ABOVE && p.hp < 100 && p.hurtT <= 0) {
    p.hp = Math.min(100, p.hp + REGEN_RATE * dt);
  }
  if (p.hp <= 0) {
    p.hp = 0;
    state.over = true;
    state.overReason = state.lastHurt === 'wolf' ? 'The wolves of the Long Night took you.' : 'Hunger took you in the dark.';
    return events | EVENT_OVER;
  }

  if (state.messageT > 0) state.messageT -= dt;
  updateAmbient(state, dt);
  return events;
}

function updateAmbient(state, dt) {
  const nowPhase = phase(state);
  for (const cloud of state.clouds) {
    cloud.x += cloud.speed * dt;
    if (cloud.x > FIELD.width + 120) cloud.x = -120;
  }
  for (const bird of state.birds) {
    bird.x += bird.vx * dt;
    bird.flap += dt * 6;
    if (bird.x > FIELD.width + 40) bird.x = -40;
    if (bird.x < -40) bird.x = FIELD.width + 40;
  }
  // Fireflies gather around the player once it is dark.
  if (nowPhase === 'night' || nowPhase === 'dusk') {
    while (state.fireflies.length < 14) {
      const a = state.rng.range(0, Math.PI * 2);
      const r = state.rng.range(60, 300);
      state.fireflies.push({
        x: state.player.x + Math.cos(a) * r,
        y: state.player.y + Math.sin(a) * r,
        t: state.rng.range(0, 6),
        s: state.rng.range(0.5, 1.4),
      });
    }
  } else {
    state.fireflies.length = 0;
  }
  for (const fly of state.fireflies) {
    fly.t += dt;
    fly.x += Math.sin(fly.t * 1.7) * 12 * dt;
    fly.y += Math.cos(fly.t * 1.3) * 10 * dt;
  }
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const pt = state.particles[i];
    pt.life -= dt;
    if (pt.life <= 0) {
      state.particles.splice(i, 1);
      continue;
    }
    pt.vy += pt.grav * dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
  }
  for (let i = state.floats.length - 1; i >= 0; i -= 1) {
    const fl = state.floats[i];
    fl.life -= dt;
    fl.y -= 26 * dt;
    if (fl.life <= 0) state.floats.splice(i, 1);
  }
  for (const build of state.builds) {
    if (build.kind === 'fire') build.flicker += dt * 7;
  }
}

/** Days survived, for the score line and the best-days record. */
export function score(state) {
  return (state.day - 1) * 100 + state.stats.gathered * 2 + state.stats.built * 20 + state.stats.kills * 15;
}
