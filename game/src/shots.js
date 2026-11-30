// Emberfall — the screenshot scenes behind ?shot=day|craft|night|dawn. Each one
// plays the real rules forward from a fresh world with a fixed seed, steered by
// a small scripted driver (walk to the nearest node of a kind, swing when close,
// craft when the pockets are full), so the frame is what a short real game
// looks like and the same seed always gives the same frame.

import { STEP } from './config.js';
import { createWorld, stepWorld, EVENT_OVER, EVENT_WIN } from './world.js';
import { SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';

/** Walk toward (tx, ty); swing when inside `reach`. Returns the step command. */
function driveTo(state, tx, ty, reach) {
  const p = state.player;
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d <= reach) return { mx: 0, my: 0, use: p.swingCd <= 0 };
  return { mx: dx / d, my: dy / d, use: false };
}

function nearestNode(state, kind) {
  const p = state.player;
  let best = null;
  let bestD = Infinity;
  for (const node of state.nodes) {
    if (node.kind !== kind || node.empty) continue;
    const d = Math.hypot(node.x - p.x, node.y - p.y);
    if (d < bestD) {
      bestD = d;
      best = node;
    }
  }
  return best;
}

/** Step the world until `done(state)` is true or `maxSeconds` pass. */
function playUntil(state, maxSeconds, drive, done) {
  const steps = Math.round(maxSeconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const events = stepWorld(state, STEP, drive(state, i));
    if (events & EVENT_OVER || events & EVENT_WIN) break;
    if (done && done(state)) break;
  }
}

/** Gather nodes of `kind` until `amount` of them have yielded, or time runs out. */
function gatherKind(state, kind, amount, maxSeconds = 60) {
  const start = state.stats.gathered;
  let target = null;
  playUntil(state, maxSeconds, (s) => {
    if (target === null || target.empty || !s.nodes.includes(target)) target = nearestNode(s, kind);
    if (target === null) return { mx: 0, my: 0 };
    return driveTo(s, target.x, target.y, 62);
  }, (s) => s.stats.gathered - start >= amount);
}

/** Craft `kind` once, as soon as the pockets hold its cost. */
function craftOnce(state, kind, costCheck, maxSeconds = 8) {
  playUntil(state, maxSeconds, () => ({
    mx: 0,
    my: 0,
    craft: costCheck(state) && !state.builds.some((b) => b.kind === kind) ? kind : undefined,
  }));
}

// A tiny seeded source for the shot worlds, so staging never touches Math.random.
function newSeededRandom(seed) {
  let s = seed >>> 0;
  return {
    next() {
      s |= 0;
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    range(min, max) {
      return min + this.next() * (max - min);
    },
    pick(items) {
      return items[Math.floor(this.next() * items.length)];
    },
  };
}

/**
 * Set `world` to the named scene and return the screen to draw over it.
 * Scenes: day (morning gathering), craft (dusk, fire + shelter built, menu open),
 * night (wolves circling the firelight), dawn (victory at the fourth dawn).
 */
export function stageShot(name, world) {
  const fresh = createWorld(newSeededRandom(20261201));
  for (const key of Object.keys(fresh)) world[key] = fresh[key];

  if (name === 'day') {
    gatherKind(world, 'tree', 1, 45);
    gatherKind(world, 'bush', 1, 30);
    gatherKind(world, 'rock', 1, 30);
    world.dayTime = 14;
    return { screen: SCREEN_PLAY };
  }

/** Walk to a point (used between staged builds so they do not stack). */
function walkTo(state, tx, ty, maxSeconds = 10) {
  playUntil(state, maxSeconds, (s) => driveTo(s, tx, ty, 26), (s) => Math.hypot(s.player.x - tx, s.player.y - ty) < 30);
}

  if (name === 'craft') {
    gatherKind(world, 'tree', 5, 70);
    gatherKind(world, 'rock', 2, 40);
    gatherKind(world, 'bush', 1, 25);
    craftOnce(world, 'fire', (s) => s.inv.wood >= 5 && s.inv.stone >= 3);
    const fire = world.builds.find((b) => b.kind === 'fire');
    if (fire) walkTo(world, fire.x + 150, fire.y + 40, 6);
    craftOnce(world, 'shelter', (s) => s.inv.wood >= 8);
    world.dayTime = 56;
    world.craftOpen = true;
    world.message = 'Dusk falls — the fire is lit and the shelter stands.';
    world.messageT = 8;
    return { screen: SCREEN_PLAY };
  }

  if (name === 'night') {
    gatherKind(world, 'tree', 3, 60);
    gatherKind(world, 'rock', 2, 40);
    craftOnce(world, 'fire', (s) => s.inv.wood >= 5 && s.inv.stone >= 3);
    playUntil(world, 6, () => ({
      mx: 0,
      my: 0,
      craft: world.inv.wood >= 2 && world.player.torchT <= 0 ? 'torch' : undefined,
    }));
    // Night falls: stand by the fire while the wolves close in.
    world.dayTime = 66;
    world.player.hp = 82;
    world.player.hunger = 58;
    const fire = world.builds.find((b) => b.kind === 'fire');
    if (fire) {
      world.player.x = fire.x + 40;
      world.player.y = fire.y + 46;
      world.player.face = -Math.PI / 2;
    }
    world.wolfTimer = 0;
    playUntil(world, 14, () => ({ mx: 0, my: 0 }));
    world.message = 'Night — wolves hunt. Stay in the light!';
    world.messageT = 8;
    return { screen: SCREEN_PLAY };
  }

  if (name === 'dawn') {
    gatherKind(world, 'tree', 3, 60);
    gatherKind(world, 'rock', 2, 40);
    craftOnce(world, 'fire', (s) => s.inv.wood >= 5 && s.inv.stone >= 3);
    world.day = 4;
    world.dayTime = 3;
    world.win = true;
    world.stats.gathered = 14;
    world.stats.built = 3;
    world.stats.kills = 2;
    world.inv.wood = 6;
    world.inv.stone = 4;
    world.inv.berry = 5;
    world.inv.pelt = 2;
    return { screen: SCREEN_WIN };
  }

  // Anything else stages the title scene.
  playUntil(world, 5, () => ({ mx: 0, my: 0 }));
  return { screen: SCREEN_TITLE };
}
