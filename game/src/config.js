// Emberfall — every tuning number and colour in one place. The playfield is a fixed
// 1280x720 logical clearing; the renderer scales it to the window, so no rule below
// depends on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** The sky band across the top (sun, moon, stars, treeline); the clearing plays below it. */
export const SKY_H = 150;

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display rate. */
export const STEP = 1 / 60;

/** Seconds in one full day: dawn 8, day 42, dusk 10, night 30. */
export const DAY_LENGTH = 90;
export const PHASES = [
  { name: 'dawn', start: 0, end: 8 },
  { name: 'day', start: 8, end: 50 },
  { name: 'dusk', start: 50, end: 60 },
  { name: 'night', start: 60, end: 90 },
];

/** Survive until the dawn of this day and the Long Night is beaten. */
export const WIN_DAY = 4;

export const PLAYER = {
  radius: 16,
  speed: 215,
  swingReach: 82,
  swingArc: 2.0,
  swingTime: 0.32,
  swingCooldown: 0.38,
  hurtTime: 0.7,
  baseLight: 55,
};

/** What each craft costs, and what each food restores. */
export const COSTS = {
  fire: { wood: 5, stone: 3 },
  shelter: { wood: 8 },
  torch: { wood: 2 },
  spear: { wood: 3, stone: 2 },
  roast: { berry: 3 },
};
export const FOOD = {
  berry: { hunger: 25, health: 0 },
  roast: { hunger: 45, health: 5 },
  herb: { hunger: 0, health: 20 },
};

export const WOLF = {
  radius: 15,
  speed: 122,
  speedPerDay: 9,
  bite: 8,
  biteCooldown: 1.4,
  hitsToKill: 2,
  spawnPerNight: 2,
};

export const FIRE = { lightRadius: 175, rainLightRadius: 125 };
export const TORCH = { lightRadius: 95, duration: 60 };

export const HUNGER_DRAIN = 0.55;
export const STARVE_DRAIN = 2;
export const REGEN_RATE = 0.6;
export const REGEN_HUNGER_ABOVE = 70;

export const NODE = {
  tree: { hits: 3, yield: { wood: 3 }, radius: 26 },
  rock: { hits: 2, yield: { stone: 2 }, radius: 22 },
  bush: { hits: 1, yield: { berry: 3 }, radius: 20, regrow: 60 },
  herb: { hits: 1, yield: { herb: 1 }, radius: 14, regrow: 90 },
};

/** Light level (0 = pitch dark, 1 = full day) at each point of the day. */
export function lightAt(dayTime) {
  if (dayTime < 8) return 0.45 + (dayTime / 8) * 0.55;
  if (dayTime < 50) return 1;
  if (dayTime < 60) return 1 - ((dayTime - 50) / 10) * 0.75;
  return 0.25;
}

export function phaseAt(dayTime) {
  for (const phase of PHASES) {
    if (dayTime >= phase.start && dayTime < phase.end) return phase.name;
  }
  return 'night';
}

export const PALETTE = {
  skyDayTop: '#6fb7e8',
  skyDayBottom: '#dff3d8',
  skyDuskTop: '#e8875a',
  skyDuskBottom: '#7a4a6e',
  skyNightTop: '#0a1024',
  skyNightBottom: '#1d2b4a',
  skyDawnTop: '#f2b879',
  skyDawnBottom: '#ffe9c4',
  grass: '#6faf4e',
  grassDark: '#5d9c42',
  grassDry: '#8aa854',
  dirt: '#8a6b48',
  dirtDark: '#6f543a',
  bark: '#6b4a2f',
  barkDark: '#4e3421',
  pine: '#2f6b34',
  pineDark: '#245628',
  pineLight: '#3f8550',
  rock: '#8d9299',
  rockDark: '#6e737a',
  berryRed: '#d43d4f',
  herbPurple: '#9b6dd6',
  fireOrange: '#ff9a3c',
  fireYellow: '#ffd23c',
  wolf: '#3a3f4a',
  wolfDark: '#2b2f38',
  wolfEye: '#ffd23c',
  playerCloak: '#c96f3b',
  playerHood: '#a8542a',
  playerSkin: '#f2c89b',
  panel: 'rgba(24, 28, 20, 0.78)',
  panelEdge: '#5a4632',
  parchment: '#f3e6c8',
  parchmentDark: '#d9c69a',
  text: '#f5efdd',
  textDark: '#3a2f22',
  muted: '#b9b09a',
  hp: '#e5534b',
  hunger: '#f2a93c',
  nightOverlay: 'rgba(8, 12, 32, 1)',
};

export const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

/** Where the best run is kept between visits (this browser only). */
export const BEST_KEY = 'emberfall.best-days';
