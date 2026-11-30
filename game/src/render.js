// Emberfall — the renderer: one canvas, one logical 1280x720 clearing, scaled to
// the window. It paints the sky band (sun, moon, stars, treeline), the clearing,
// every creature and camp, a night-darkness layer punched through by firelight,
// the HUD in the same storybook art as the world, and the title/pause/end screens.

import {
  FIELD, SKY_H, PALETTE, FONT, WIN_DAY, COSTS,
  lightAt, phaseAt,
} from './config.js';
import { fireRadius, lightLevel, phase } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';

const SLOT_SIZE = 52;
const SLOT_GAP = 8;
const SLOT_KINDS = ['wood', 'stone', 'berry', 'herb', 'roast', 'pelt'];
const SLOT_KEYS = { berry: 'Q', herb: 'H', roast: 'F' };
const CRAFT_ROWS = [
  { key: '1', kind: 'fire', name: 'Campfire', cost: COSTS.fire, note: 'light keeps wolves back' },
  { key: '2', kind: 'shelter', name: 'Shelter', cost: COSTS.shelter, note: 'sleep the night away (R)' },
  { key: '3', kind: 'torch', name: 'Torch', cost: COSTS.torch, note: 'your own circle of light' },
  { key: '4', kind: 'spear', name: 'Spear', cost: COSTS.spear, note: 'one hit fells a wolf' },
  { key: '5', kind: 'roast', name: 'Roast berries', cost: COSTS.roast, note: 'needs a campfire nearby' },
];

function slotRects() {
  const total = (SLOT_KINDS.length + 1) * SLOT_SIZE + SLOT_KINDS.length * SLOT_GAP;
  const x0 = (FIELD.width - total) / 2;
  const y = FIELD.height - 16 - SLOT_SIZE;
  return SLOT_KINDS.map((kind, i) => ({ kind, x: x0 + i * (SLOT_SIZE + SLOT_GAP), y, w: SLOT_SIZE, h: SLOT_SIZE }))
    .concat([{ kind: 'craft', x: x0 + SLOT_KINDS.length * (SLOT_SIZE + SLOT_GAP), y, w: SLOT_SIZE, h: SLOT_SIZE }]);
}

function craftPanelRect() {
  return { x: FIELD.width - 16 - 264, y: 122, w: 264, h: 246 };
}

/** Which UI control, if any, sits under logical point (lx, ly). */
export function hitTest(state, screen, lx, ly) {
  if (screen !== SCREEN_PLAY) return null;
  for (const slot of slotRects()) {
    if (lx >= slot.x && lx <= slot.x + slot.w && ly >= slot.y && ly <= slot.y + slot.h) {
      if (slot.kind === 'craft') return { type: 'toggleCraft' };
      if (SLOT_KEYS[slot.kind]) return { type: 'eat', kind: slot.kind };
      return { type: 'inspect', kind: slot.kind };
    }
  }
  if (state.craftOpen) {
    const panel = craftPanelRect();
    for (let i = 0; i < CRAFT_ROWS.length; i += 1) {
      const y = panel.y + 42 + i * 36;
      if (lx >= panel.x + 8 && lx <= panel.x + panel.w - 8 && ly >= y && ly <= y + 32) {
        return { type: 'craft', kind: CRAFT_ROWS[i].kind };
      }
    }
  }
  return null;
}

function hexRgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpColor(a, b, t) {
  const ca = hexRgb(a);
  const cb = hexRgb(b);
  const c = ca.map((v, i) => Math.round(v + (cb[i] - v) * t));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

const SKY_STOPS = [
  [0, PALETTE.skyDawnTop, PALETTE.skyDawnBottom],
  [6, PALETTE.skyDawnTop, PALETTE.skyDawnBottom],
  [12, PALETTE.skyDayTop, PALETTE.skyDayBottom],
  [50, PALETTE.skyDayTop, PALETTE.skyDayBottom],
  [60, PALETTE.skyDuskTop, PALETTE.skyDuskBottom],
  [68, PALETTE.skyNightTop, PALETTE.skyNightBottom],
  [90, PALETTE.skyNightTop, PALETTE.skyNightBottom],
];

function skyColors(dayTime) {
  for (let i = 0; i < SKY_STOPS.length - 1; i += 1) {
    const [t0, top0, bot0] = SKY_STOPS[i];
    const [t1, top1, bot1] = SKY_STOPS[i + 1];
    if (dayTime >= t0 && dayTime <= t1) {
      const t = (dayTime - t0) / Math.max(0.001, t1 - t0);
      return { top: lerpColor(top0, top1, t), bottom: lerpColor(bot0, bot1, t) };
    }
  }
  return { top: PALETTE.skyNightTop, bottom: PALETTE.skyNightBottom };
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, fill = PALETTE.panel, edge = PALETTE.panelEdge) {
  roundRectPath(ctx, x, y, w, h, 10);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = edge;
  ctx.stroke();
}

function drawHeart(ctx, x, y, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s, y, x - s * 0.55, y - s * 0.9, x, y - s * 0.25);
  ctx.bezierCurveTo(x + s * 0.55, y - s * 0.9, x + s, y, x, y + s * 0.9);
  ctx.fill();
}

function drawIcon(ctx, kind, cx, cy, s) {
  ctx.save();
  ctx.translate(cx, cy);
  if (kind === 'wood') {
    ctx.fillStyle = PALETTE.bark;
    roundRectPath(ctx, -s * 0.5, -s * 0.22, s, s * 0.44, s * 0.2);
    ctx.fill();
    ctx.fillStyle = '#c9a06a';
    ctx.beginPath();
    ctx.arc(s * 0.5, 0, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8a6b48';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(s * 0.5, 0, s * 0.12, 0, Math.PI * 2);
    ctx.stroke();
  } else if (kind === 'stone') {
    ctx.fillStyle = PALETTE.rock;
    ctx.beginPath();
    ctx.moveTo(-s * 0.42, s * 0.3);
    ctx.lineTo(-s * 0.3, -s * 0.32);
    ctx.lineTo(s * 0.18, -s * 0.42);
    ctx.lineTo(s * 0.45, s * 0.05);
    ctx.lineTo(s * 0.28, s * 0.38);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.rockDark;
    ctx.beginPath();
    ctx.moveTo(-s * 0.1, -s * 0.2);
    ctx.lineTo(s * 0.18, -s * 0.42);
    ctx.lineTo(s * 0.45, s * 0.05);
    ctx.lineTo(s * 0.1, s * 0.12);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'berry') {
    ctx.fillStyle = '#4e7a3a';
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.34, s * 0.3, s * 0.14, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.berryRed;
    for (const [dx, dy, r] of [[-s * 0.2, s * 0.08, s * 0.22], [s * 0.18, s * 0.12, s * 0.2], [0, s * 0.3, s * 0.18]]) {
      ctx.beginPath();
      ctx.arc(dx, dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(-s * 0.26, s * 0.02, s * 0.06, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'herb') {
    ctx.strokeStyle = '#4e7a3a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.4);
    ctx.quadraticCurveTo(-s * 0.1, 0, 0, -s * 0.3);
    ctx.stroke();
    ctx.fillStyle = PALETTE.herbPurple;
    for (const [dx, dy] of [[0, -s * 0.38], [-s * 0.16, -s * 0.2], [s * 0.16, -s * 0.22]]) {
      ctx.beginPath();
      ctx.arc(dx, dy, s * 0.13, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'roast') {
    ctx.fillStyle = '#7a5230';
    ctx.beginPath();
    ctx.arc(0, s * 0.05, s * 0.42, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.berryRed;
    for (const [dx, dy] of [[-s * 0.18, -s * 0.12], [s * 0.14, -s * 0.16], [0, -s * 0.05]]) {
      ctx.beginPath();
      ctx.arc(dx, dy, s * 0.13, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(245,239,221,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-s * 0.15, -s * 0.3);
    ctx.quadraticCurveTo(-s * 0.05, -s * 0.5, -s * 0.15, -s * 0.62);
    ctx.stroke();
  } else if (kind === 'pelt') {
    ctx.fillStyle = '#9aa0a8';
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.42, s * 0.3, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6e737a';
    ctx.beginPath();
    ctx.ellipse(-s * 0.1, -s * 0.05, s * 0.2, s * 0.14, 0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'spear') {
    ctx.strokeStyle = PALETTE.bark;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-s * 0.4, s * 0.4);
    ctx.lineTo(s * 0.3, -s * 0.3);
    ctx.stroke();
    ctx.fillStyle = '#cfd6e4';
    ctx.beginPath();
    ctx.moveTo(s * 0.3, -s * 0.3);
    ctx.lineTo(s * 0.52, -s * 0.52);
    ctx.lineTo(s * 0.18, -s * 0.18);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'torch') {
    ctx.strokeStyle = PALETTE.bark;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.45);
    ctx.lineTo(0, -s * 0.05);
    ctx.stroke();
    ctx.fillStyle = PALETTE.fireOrange;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.5);
    ctx.quadraticCurveTo(s * 0.22, -s * 0.2, 0, -s * 0.02);
    ctx.quadraticCurveTo(-s * 0.22, -s * 0.2, 0, -s * 0.5);
    ctx.fill();
  }
  ctx.restore();
}

function costText(cost) {
  return Object.entries(cost).map(([k, v]) => `${v} ${k}`).join(' + ');
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const lightCanvas = document.createElement('canvas');
  lightCanvas.width = FIELD.width;
  lightCanvas.height = FIELD.height;
  const lightCtx = lightCanvas.getContext('2d');
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let dpr = 1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    scale = Math.min(w / FIELD.width, h / FIELD.height);
    offsetX = (w - FIELD.width * scale) / 2;
    offsetY = (h - FIELD.height * scale) / 2;
  }
  window.addEventListener('resize', resize);
  resize();

  function toLogical(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return { x: (clientX - rect.left - offsetX) / scale, y: (clientY - rect.top - offsetY) / scale };
  }

  function drawSky(state) {
    const { top, bottom } = skyColors(state.dayTime);
    const grad = ctx.createLinearGradient(0, 0, 0, SKY_H + 40);
    grad.addColorStop(0, top);
    grad.addColorStop(1, bottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, FIELD.width, SKY_H + 40);
    const light = lightLevel(state);
    const nightness = Math.max(0, Math.min(1, 1 - light * 1.6));
    // Stars.
    if (nightness > 0.05) {
      for (let i = 0; i < 90; i += 1) {
        const x = (i * 97.31) % FIELD.width;
        const y = (i * 57.73) % 120;
        const tw = 0.5 + 0.5 * Math.sin(state.elapsed * 2 + i * 1.7);
        ctx.fillStyle = `rgba(255, 250, 220, ${(0.35 + 0.55 * tw) * nightness})`;
        ctx.beginPath();
        ctx.arc(x, y, (i % 3) * 0.5 + 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Sun by day, moon by night, on their arcs across the sky band.
    if (state.dayTime < 60) {
      const p = state.dayTime / 60;
      const x = 90 + p * (FIELD.width - 180);
      const y = 128 - Math.sin(p * Math.PI) * 92;
      const glow = ctx.createRadialGradient(x, y, 4, x, y, 52);
      glow.addColorStop(0, 'rgba(255, 214, 92, 0.85)');
      glow.addColorStop(1, 'rgba(255, 214, 92, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 52, y - 52, 104, 104);
      ctx.fillStyle = '#ffd65c';
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, Math.PI * 2);
      ctx.fill();
    }
    if (state.dayTime >= 58) {
      const p = Math.min(1, (state.dayTime - 58) / 32);
      const x = 90 + p * (FIELD.width - 180);
      const y = 122 - Math.sin(p * Math.PI) * 84;
      ctx.fillStyle = 'rgba(232, 230, 240, 0.95)';
      ctx.beginPath();
      ctx.arc(x, y, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(180, 178, 200, 0.7)';
      for (const [dx, dy, r] of [[-6, -4, 4], [5, 3, 3], [-2, 7, 2.5]]) {
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Drifting clouds.
    for (const cloud of state.clouds) {
      ctx.fillStyle = `rgba(255, 255, 255, ${0.1 + 0.45 * light})`;
      ctx.beginPath();
      ctx.ellipse(cloud.x, cloud.y, 46 * cloud.scale, 13 * cloud.scale, 0, 0, Math.PI * 2);
      ctx.ellipse(cloud.x + 30 * cloud.scale, cloud.y + 5, 32 * cloud.scale, 10 * cloud.scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Birds cross the sky while it is light.
    if (light > 0.6) {
      ctx.strokeStyle = 'rgba(40, 44, 54, 0.8)';
      ctx.lineWidth = 2;
      for (const bird of state.birds) {
        const flap = Math.sin(bird.flap) * 4;
        ctx.beginPath();
        ctx.moveTo(bird.x - 9, bird.y + flap);
        ctx.quadraticCurveTo(bird.x, bird.y - 3, bird.x + 9, bird.y + flap);
        ctx.stroke();
      }
    }
    // Distant treeline along the horizon.
    ctx.fillStyle = lerpColor(PALETTE.pineDark, '#0e1a24', 1 - light);
    ctx.beginPath();
    ctx.moveTo(0, SKY_H);
    for (let x = 0; x <= FIELD.width; x += 42) {
      const h = 18 + ((x * 37) % 23);
      ctx.lineTo(x + 21, SKY_H - h);
      ctx.lineTo(x + 42, SKY_H);
    }
    ctx.lineTo(FIELD.width, SKY_H + 26);
    ctx.lineTo(0, SKY_H + 26);
    ctx.closePath();
    ctx.fill();
  }

  function drawGround(state) {
    ctx.fillStyle = PALETTE.grass;
    ctx.fillRect(0, SKY_H, FIELD.width, FIELD.height - SKY_H);
    // Soft patches so the grass is not one flat green.
    for (let i = 0; i < 7; i += 1) {
      const x = (i * 173.7) % FIELD.width;
      const y = SKY_H + 40 + ((i * 89.3) % (FIELD.height - SKY_H - 80));
      ctx.fillStyle = i % 2 === 0 ? 'rgba(93, 156, 66, 0.5)' : 'rgba(138, 168, 84, 0.45)';
      ctx.beginPath();
      ctx.ellipse(x, y, 130, 46, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const d of state.decor) {
      if (d.kind === 'dirt') {
        ctx.fillStyle = 'rgba(138, 107, 72, 0.55)';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.r, d.r * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'tuft') {
        ctx.strokeStyle = 'rgba(70, 120, 45, 0.8)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (const dx of [-4, 0, 4]) {
          ctx.moveTo(d.x + dx * d.s, d.y);
          ctx.lineTo(d.x + dx * d.s + dx * 0.4, d.y - 9 * d.s);
        }
        ctx.stroke();
      } else if (d.kind === 'flower') {
        ctx.fillStyle = d.hue;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f2c94c';
        ctx.beginPath();
        ctx.arc(d.x, d.y, 1.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'stump') {
        ctx.fillStyle = PALETTE.barkDark;
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.r, d.r * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c9a06a';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.r * 0.7, d.r * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function shadow(x, y, rx, ry = rx * 0.4) {
    ctx.fillStyle = 'rgba(20, 26, 18, 0.18)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawTree(node) {
    const sway = Math.sin(node.sway) * 0.03;
    shadow(node.x, node.y + 4, 24);
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.rotate(sway);
    ctx.fillStyle = PALETTE.bark;
    ctx.fillRect(-4, -6, 8, 14);
    ctx.fillStyle = PALETTE.pine;
    for (let i = 0; i < 3; i += 1) {
      const w = 46 - i * 11;
      const y = -8 - i * 18;
      ctx.beginPath();
      ctx.moveTo(-w / 2, y + 16);
      ctx.lineTo(0, y - 12);
      ctx.lineTo(w / 2, y + 16);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = PALETTE.pineLight;
    ctx.beginPath();
    ctx.moveTo(-14, -30);
    ctx.lineTo(0, -52);
    ctx.lineTo(14, -30);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (node.shake > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(node.x, node.y - 30, 34, -0.6, 0.6);
      ctx.stroke();
    }
  }

  function drawRock(node) {
    shadow(node.x, node.y + 2, 22);
    ctx.fillStyle = PALETTE.rock;
    ctx.beginPath();
    ctx.moveTo(node.x - 20, node.y + 6);
    ctx.lineTo(node.x - 14, node.y - 14);
    ctx.lineTo(node.x + 6, node.y - 18);
    ctx.lineTo(node.x + 20, node.y - 2);
    ctx.lineTo(node.x + 12, node.y + 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.rockDark;
    ctx.beginPath();
    ctx.moveTo(node.x + 2, node.y - 12);
    ctx.lineTo(node.x + 6, node.y - 18);
    ctx.lineTo(node.x + 20, node.y - 2);
    ctx.lineTo(node.x + 8, node.y - 2);
    ctx.closePath();
    ctx.fill();
  }

  function drawBush(node) {
    shadow(node.x, node.y + 2, 20);
    ctx.fillStyle = node.empty ? '#5d7a44' : '#3f7a34';
    for (const [dx, dy, r] of [[-12, 2, 12], [0, -6, 14], [12, 2, 12], [0, 6, 12]]) {
      ctx.beginPath();
      ctx.arc(node.x + dx, node.y + dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!node.empty) {
      ctx.fillStyle = PALETTE.berryRed;
      for (const [dx, dy] of [[-10, -4], [2, -10], [10, 0], [-2, 4], [12, -8]]) {
        ctx.beginPath();
        ctx.arc(node.x + dx, node.y + dy, 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawHerb(node) {
    shadow(node.x, node.y + 1, 12);
    if (node.empty) {
      ctx.strokeStyle = '#5d7a44';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(node.x, node.y + 4);
      ctx.lineTo(node.x, node.y - 8);
      ctx.stroke();
      return;
    }
    ctx.strokeStyle = '#4e7a3a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(node.x, node.y + 6);
    ctx.quadraticCurveTo(node.x - 3, node.y - 6, node.x, node.y - 16);
    ctx.stroke();
    ctx.fillStyle = PALETTE.herbPurple;
    for (const [dx, dy] of [[0, -18], [-5, -10], [5, -11]]) {
      ctx.beginPath();
      ctx.arc(node.x + dx, node.y + dy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFire(build, state) {
    shadow(build.x, build.y + 6, 34);
    ctx.fillStyle = PALETTE.rockDark;
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(build.x + Math.cos(a) * 24, build.y + Math.sin(a) * 9, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = PALETTE.barkDark;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(build.x - 14, build.y + 4);
    ctx.lineTo(build.x + 14, build.y - 2);
    ctx.moveTo(build.x - 14, build.y - 2);
    ctx.lineTo(build.x + 14, build.y + 4);
    ctx.stroke();
    const flick = Math.sin(build.flicker) * 0.15 + Math.sin(build.flicker * 2.7) * 0.08;
    const h = 26 * (1 + flick);
    ctx.fillStyle = PALETTE.fireOrange;
    ctx.beginPath();
    ctx.moveTo(build.x, build.y - h - 6);
    ctx.quadraticCurveTo(build.x + 13, build.y - h * 0.4, build.x + 7, build.y + 2);
    ctx.quadraticCurveTo(build.x, build.y + 6, build.x - 7, build.y + 2);
    ctx.quadraticCurveTo(build.x - 13, build.y - h * 0.4, build.x, build.y - h - 6);
    ctx.fill();
    ctx.fillStyle = PALETTE.fireYellow;
    ctx.beginPath();
    ctx.moveTo(build.x, build.y - h * 0.62);
    ctx.quadraticCurveTo(build.x + 7, build.y - h * 0.25, build.x + 4, build.y + 2);
    ctx.quadraticCurveTo(build.x, build.y + 4, build.x - 4, build.y + 2);
    ctx.quadraticCurveTo(build.x - 7, build.y - h * 0.25, build.x, build.y - h * 0.62);
    ctx.fill();
  }

  function drawShelter(build) {
    shadow(build.x, build.y + 8, 44);
    ctx.fillStyle = PALETTE.barkDark;
    ctx.fillRect(build.x - 34, build.y - 34, 5, 40);
    ctx.fillRect(build.x + 29, build.y - 34, 5, 40);
    ctx.fillStyle = '#c9a06a';
    ctx.beginPath();
    ctx.moveTo(build.x - 40, build.y + 6);
    ctx.lineTo(build.x, build.y - 44);
    ctx.lineTo(build.x + 40, build.y + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a87f4e';
    ctx.beginPath();
    ctx.moveTo(build.x - 40, build.y + 6);
    ctx.lineTo(build.x, build.y - 44);
    ctx.lineTo(build.x + 14, build.y + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#7a4a6e';
    roundRectPath(ctx, build.x - 20, build.y - 2, 40, 8, 4);
    ctx.fill();
  }

  function drawWolf(wolf, state) {
    const p = state.player;
    const facing = p.x >= wolf.x ? 1 : -1;
    shadow(wolf.x, wolf.y + 8, 18);
    ctx.save();
    ctx.translate(wolf.x, wolf.y);
    ctx.scale(facing, 1);
    if (wolf.hurtT > 0) ctx.globalAlpha = 0.55;
    ctx.fillStyle = PALETTE.wolf;
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(17, -6, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(12, -13);
    ctx.lineTo(15, -21);
    ctx.lineTo(19, -13);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(20, -13);
    ctx.lineTo(23, -21);
    ctx.lineTo(26, -13);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.wolfDark;
    ctx.beginPath();
    ctx.moveTo(24, -6);
    ctx.lineTo(32, -2);
    ctx.lineTo(24, 1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.wolfDark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-18, 2);
    ctx.quadraticCurveTo(-28, -2, -26, -10);
    ctx.stroke();
    ctx.fillStyle = PALETTE.wolfEye;
    ctx.beginPath();
    ctx.arc(19, -8, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (wolf.mode === 'stalk') {
      ctx.fillStyle = 'rgba(245, 239, 221, 0.75)';
      ctx.font = `italic 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('…waiting', wolf.x, wolf.y - 26);
    }
  }

  function drawPlayer(state) {
    const p = state.player;
    shadow(p.x, p.y + 12, 16);
    ctx.save();
    ctx.translate(p.x, p.y);
    if (p.hurtT > 0 && Math.floor(state.elapsed * 12) % 2 === 0) ctx.globalAlpha = 0.45;
    // Axe swing arc.
    if (p.swingT > 0) {
      const t = 1 - p.swingT / 0.32;
      const angle = p.face - 1.1 + t * 2.2;
      ctx.strokeStyle = 'rgba(245, 239, 221, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 34, angle - 0.4, angle + 0.4);
      ctx.stroke();
      const ax = Math.cos(angle) * 34;
      const ay = Math.sin(angle) * 34;
      ctx.strokeStyle = PALETTE.barkDark;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(p.face) * 8, Math.sin(p.face) * 8);
      ctx.lineTo(ax, ay);
      ctx.stroke();
      ctx.fillStyle = '#cfd6e4';
      ctx.beginPath();
      ctx.arc(ax, ay, 6, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.hasSpear) {
      ctx.strokeStyle = PALETTE.barkDark;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(p.face + 2.4) * 10, Math.sin(p.face + 2.4) * 10);
      ctx.lineTo(Math.cos(p.face + 2.4) * 26, Math.sin(p.face + 2.4) * 26);
      ctx.stroke();
    }
    // Cloak body, hood, face.
    ctx.fillStyle = PALETTE.playerCloak;
    ctx.beginPath();
    ctx.ellipse(0, 4, 15, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.playerHood;
    ctx.beginPath();
    ctx.arc(Math.cos(p.face) * 3, Math.sin(p.face) * 3 - 8, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.playerSkin;
    ctx.beginPath();
    ctx.arc(Math.cos(p.face) * 7, Math.sin(p.face) * 7 - 7, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2b2f38';
    ctx.beginPath();
    ctx.arc(Math.cos(p.face) * 9 + Math.cos(p.face + 1.2) * 2.5, Math.sin(p.face) * 9 + Math.sin(p.face + 1.2) * 2.5 - 7, 1.3, 0, Math.PI * 2);
    ctx.fill();
    // Torch flame in hand.
    if (p.torchT > 0) {
      const fx = Math.cos(p.face + 2.6) * 18;
      const fy = Math.sin(p.face + 2.6) * 18 - 4;
      ctx.fillStyle = PALETTE.fireOrange;
      ctx.beginPath();
      ctx.moveTo(fx, fy - 10 - Math.sin(state.elapsed * 9) * 2);
      ctx.quadraticCurveTo(fx + 6, fy - 2, fx, fy + 2);
      ctx.quadraticCurveTo(fx - 6, fy - 2, fx, fy - 10 - Math.sin(state.elapsed * 9) * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawLighting(state) {
    const light = lightLevel(state);
    const darkness = (1 - light) * 0.9;
    lightCtx.clearRect(0, 0, FIELD.width, FIELD.height);
    if (darkness <= 0.01) return;
    lightCtx.fillStyle = `rgba(8, 12, 32, ${darkness})`;
    lightCtx.fillRect(0, SKY_H, FIELD.width, FIELD.height - SKY_H);
    lightCtx.globalCompositeOperation = 'destination-out';
    // Holes are punched in proportion to the dark: a faint disc by day, a
    // true pool of light at night.
    lightCtx.globalAlpha = Math.max(0.25, Math.min(1, darkness * 1.4));
    function hole(x, y, r) {
      const g = lightCtx.createRadialGradient(x, y, r * 0.15, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.85)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lightCtx.fillStyle = g;
      lightCtx.beginPath();
      lightCtx.arc(x, y, r, 0, Math.PI * 2);
      lightCtx.fill();
    }
    for (const build of state.builds) {
      if (build.kind === 'fire') hole(build.x, build.y, fireRadius(state));
    }
    const p = state.player;
    hole(p.x, p.y, 55);
    if (p.torchT > 0) hole(p.x, p.y, 95);
    lightCtx.globalCompositeOperation = 'source-over';
    lightCtx.globalAlpha = 1;
    ctx.drawImage(lightCanvas, 0, 0);
    // Warm glow spilling from each fire, over the dark.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const build of state.builds) {
      if (build.kind !== 'fire') continue;
      const g = ctx.createRadialGradient(build.x, build.y, 6, build.x, build.y, fireRadius(state) * 1.15);
      g.addColorStop(0, 'rgba(255, 154, 60, 0.28)');
      g.addColorStop(1, 'rgba(255, 154, 60, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(build.x, build.y, fireRadius(state) * 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // Fireflies blink in the dark.
    for (const fly of state.fireflies) {
      const glow = 0.4 + 0.6 * Math.abs(Math.sin(fly.t * 2));
      ctx.fillStyle = `rgba(220, 255, 140, ${0.75 * glow})`;
      ctx.beginPath();
      ctx.arc(fly.x, fly.y, 2.2 * fly.s, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawRain(state) {
    if (!state.rain.active) return;
    ctx.strokeStyle = 'rgba(188, 214, 255, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 70; i += 1) {
      const x = (i * 173.31 + state.elapsed * 60) % (FIELD.width + 40) - 20;
      const y = (i * 97.13 + state.elapsed * 900) % (FIELD.height + 30) - 15;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 4, y + 16);
    }
    ctx.stroke();
  }

  function drawBar(x, y, w, h, frac, color) {
    roundRectPath(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = 'rgba(10, 12, 10, 0.65)';
    ctx.fill();
    if (frac > 0) {
      roundRectPath(ctx, x + 1.5, y + 1.5, Math.max(h - 3, (w - 3) * Math.min(1, frac)), h - 3, (h - 3) / 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(245, 239, 221, 0.5)';
    roundRectPath(ctx, x, y, w, h, h / 2);
    ctx.stroke();
  }

  function drawHUD(state, best) {
    const p = state.player;
    const nowPhase = phase(state);
    // --- top-left: day, clock, health, hunger ---
    panel(ctx, 16, 14, 316, 96);
    ctx.fillStyle = PALETTE.text;
    ctx.font = `bold 22px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`DAY ${state.day}`, 92, 40);
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    const phaseLabel = nowPhase === 'night' ? 'Night — wolves hunt' : nowPhase === 'dusk' ? 'Dusk — get to the fire' : nowPhase === 'dawn' ? 'Dawn — a new day' : 'Daylight — gather';
    ctx.fillText(phaseLabel, 92, 58);
    // Clock dial.
    ctx.fillStyle = PALETTE.parchment;
    ctx.beginPath();
    ctx.arc(54, 62, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 2;
    ctx.stroke();
    const dialAngle = (state.dayTime / 90) * Math.PI * 2 - Math.PI / 2;
    const dotX = 54 + Math.cos(dialAngle) * 17;
    const dotY = 62 + Math.sin(dialAngle) * 17;
    ctx.fillStyle = nowPhase === 'night' ? '#c9c7de' : '#f2a93c';
    ctx.beginPath();
    ctx.arc(dotX, dotY, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a2f22';
    ctx.font = `bold 9px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('☀', 54, 46);
    // Health + hunger bars.
    drawHeart(ctx, 100, 76, 7, PALETTE.hp);
    drawBar(112, 70, 196, 13, p.hp / 100, PALETTE.hp);
    ctx.fillStyle = PALETTE.text;
    ctx.font = `bold 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.ceil(p.hp)}`, 314, 81);
    drawIcon(ctx, 'berry', 100, 98, 16);
    drawBar(112, 92, 196, 13, p.hunger / 100, PALETTE.hunger);
    ctx.fillText(`${Math.ceil(p.hunger)}`, 314, 103);

    // --- top-right: objective, score, weather ---
    panel(ctx, FIELD.width - 316, 14, 300, 96);
    ctx.fillStyle = PALETTE.text;
    ctx.font = `bold 14px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`Survive until dawn of Day ${WIN_DAY}`, FIELD.width - 300, 36);
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(`Score ${Math.round(scoreOf(state))}   ·   Best Day ${best}`, FIELD.width - 300, 58);
    const weather = state.rain.active ? 'Rain — fire burns lower' : nowPhase === 'night' ? `Wolves out: ${state.wolves.length}` : 'Clear skies';
    ctx.fillText(weather, FIELD.width - 300, 80);
    if (p.hasSpear) {
      ctx.fillStyle = PALETTE.text;
      ctx.fillText('Spear ready', FIELD.width - 300, 100);
    }
    if (p.torchT > 0) {
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(`Torch ${Math.ceil(p.torchT)}s`, FIELD.width - 210, 100);
    }

    // --- message ticker ---
    if (state.messageT > 0 && state.message) {
      ctx.font = `15px ${FONT}`;
      const w = Math.min(720, ctx.measureText(state.message).width + 36);
      panel(ctx, (FIELD.width - w) / 2, 596, w, 32, 'rgba(243, 230, 200, 0.92)', PALETTE.panelEdge);
      ctx.fillStyle = PALETTE.textDark;
      ctx.textAlign = 'center';
      ctx.fillText(state.message, FIELD.width / 2, 617);
    }

    // --- inventory ---
    for (const slot of slotRects()) {
      const dim = slot.kind !== 'craft' && state.inv[slot.kind] === 0;
      ctx.globalAlpha = dim ? 0.45 : 1;
      panel(ctx, slot.x, slot.y, slot.w, slot.h, PALETTE.parchment, PALETTE.panelEdge);
      ctx.globalAlpha = 1;
      if (slot.kind === 'craft') {
        drawIcon(ctx, 'torch', slot.x + 26, slot.y + 22, 26);
        ctx.fillStyle = PALETTE.textDark;
        ctx.font = `bold 11px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('CRAFT', slot.x + 26, slot.y + 46);
      } else {
        drawIcon(ctx, slot.kind, slot.x + 26, slot.y + 24, 30);
        ctx.fillStyle = PALETTE.textDark;
        ctx.font = `bold 15px ${FONT}`;
        ctx.textAlign = 'right';
        ctx.fillText(String(state.inv[slot.kind]), slot.x + 48, slot.y + 48);
        if (SLOT_KEYS[slot.kind]) {
          ctx.font = `bold 11px ${FONT}`;
          ctx.textAlign = 'left';
          ctx.fillStyle = '#7a4a2a';
          ctx.fillText(SLOT_KEYS[slot.kind], slot.x + 5, slot.y + 13);
        }
      }
    }
    ctx.fillStyle = PALETTE.text;
    ctx.font = `12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('WASD / arrows move · Space or click swings the axe · E gathers · C crafts · R rests by a shelter', FIELD.width / 2, FIELD.height - 4);

    // --- craft menu ---
    if (state.craftOpen) {
      const panelRect = craftPanelRect();
      panel(ctx, panelRect.x, panelRect.y, panelRect.w, panelRect.h, 'rgba(243, 230, 200, 0.96)', PALETTE.panelEdge);
      ctx.fillStyle = PALETTE.textDark;
      ctx.font = `bold 16px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText('CRAFT  —  press 1–5 or click', panelRect.x + 12, panelRect.y + 24);
      for (let i = 0; i < CRAFT_ROWS.length; i += 1) {
        const row = CRAFT_ROWS[i];
        const y = panelRect.y + 42 + i * 36;
        const afford = Object.entries(row.cost).every(([k, v]) => state.inv[k] >= v);
        ctx.fillStyle = afford ? PALETTE.textDark : '#8a7a5e';
        ctx.font = `bold 14px ${FONT}`;
        ctx.fillText(`${row.key}. ${row.name}`, panelRect.x + 12, y + 12);
        ctx.font = `12px ${FONT}`;
        ctx.fillText(`${costText(row.cost)} — ${row.note}`, panelRect.x + 12, y + 28);
        drawIcon(ctx, row.kind === 'roast' ? 'roast' : row.kind, panelRect.x + panelRect.w - 22, y + 12, 22);
      }
    }
  }

  function scoreOf(state) {
    return (state.day - 1) * 100 + state.stats.gathered * 2 + state.stats.built * 20 + state.stats.kills * 15;
  }

  function centrePanel(title, lines, accent) {
    ctx.fillStyle = 'rgba(8, 12, 24, 0.55)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    const w = 660;
    const x = (FIELD.width - w) / 2;
    // Wrap each line to the panel width before measuring the panel height.
    ctx.font = `17px ${FONT}`;
    const wrapped = [];
    for (const line of lines) {
      const words = line.split(' ');
      let current = '';
      for (const word of words) {
        const next = current === '' ? word : `${current} ${word}`;
        if (ctx.measureText(next).width > w - 72 && current !== '') {
          wrapped.push(current);
          current = word;
        } else {
          current = next;
        }
      }
      if (current !== '') wrapped.push(current);
    }
    const h = 150 + wrapped.length * 30;
    const y = (FIELD.height - h) / 2;
    panel(ctx, x, y, w, h, 'rgba(243, 230, 200, 0.97)', PALETTE.panelEdge);
    ctx.fillStyle = accent;
    ctx.font = `bold 40px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(title, FIELD.width / 2, y + 62);
    ctx.fillStyle = PALETTE.textDark;
    ctx.font = `17px ${FONT}`;
    wrapped.forEach((line, i) => {
      ctx.fillText(line, FIELD.width / 2, y + 104 + i * 30);
    });
  }

  function drawScreen(state, screen, best) {
    if (screen === SCREEN_TITLE) {
      centrePanel('EMBERFALL', [
        'Survive the Long Night — gather by day, keep the fire lit, and live to dawn of Day 4.',
        'WASD / arrows to move · Space or click to swing the axe · E gathers · Q / F / H eat',
        '1–5 or C to craft: campfire, shelter, torch, spear, roast berries · R rests by a shelter at night',
        best > 0 ? `Best run: survived to Day ${best}.` : 'Your first night awaits.',
        'Press Space or click to begin',
      ], '#a8542a');
    } else if (screen === SCREEN_PAUSED) {
      centrePanel('PAUSED', ['The clearing waits for you.', 'Press P to keep playing.'], '#3a2f22');
    } else if (screen === SCREEN_OVER) {
      centrePanel('THE NIGHT TOOK YOU', [
        state.overReason,
        `You survived to Day ${state.day} · Score ${Math.round(scoreOf(state))}`,
        'Press Space to try again',
      ], '#8c2f2a');
    } else if (screen === SCREEN_WIN) {
      centrePanel('YOU SURVIVED!', [
        'Dawn of Day 4 breaks over the clearing. The Long Night is beaten.',
        `Score ${Math.round(scoreOf(state))} · ${state.stats.gathered} gathered · ${state.stats.built} built · ${state.stats.kills} wolves driven off`,
        'Press Space to play again',
      ], '#2f6b34');
    }
  }

  return {
    toLogical,
    hitTest,
    /** Paint the world and, over it, the HUD and the screen overlay. */
    draw(state, screen, best) {
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY);
      ctx.fillStyle = '#0a1024';
      ctx.fillRect(-offsetX / scale, -offsetY / scale, FIELD.width + (offsetX * 2) / scale, FIELD.height + (offsetY * 2) / scale);
      drawSky(state);
      drawGround(state);
      // Depth-sorted drawables: trees, rocks, bushes, herbs, builds, wolves, player.
      const drawables = [];
      for (const node of state.nodes) {
        const fn = node.kind === 'tree' ? drawTree : node.kind === 'rock' ? drawRock : node.kind === 'bush' ? drawBush : drawHerb;
        drawables.push({ y: node.y, fn: () => fn(node) });
      }
      for (const build of state.builds) {
        drawables.push({ y: build.y, fn: () => (build.kind === 'fire' ? drawFire(build, state) : drawShelter(build)) });
      }
      for (const wolf of state.wolves) {
        drawables.push({ y: wolf.y, fn: () => drawWolf(wolf, state) });
      }
      drawables.push({ y: state.player.y, fn: () => drawPlayer(state) });
      drawables.sort((a, b) => a.y - b.y);
      for (const d of drawables) d.fn();
      // Pickups and hit sparks.
      for (const pt of state.particles) {
        ctx.globalAlpha = Math.max(0, pt.life / pt.max);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      for (const fl of state.floats) {
        ctx.globalAlpha = Math.max(0, fl.life / fl.max);
        ctx.fillStyle = fl.color;
        ctx.font = `bold 15px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(fl.text, fl.x, fl.y);
      }
      ctx.globalAlpha = 1;
      drawRain(state);
      drawLighting(state);
      drawHUD(state, best);
      drawScreen(state, screen, best);
    },
  };
}
