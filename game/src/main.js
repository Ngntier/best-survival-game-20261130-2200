// Emberfall — boot and the one loop: input is read every frame, the world
// advances in fixed 1/60 s steps (several in a slow frame, none in a fast one),
// and the renderer paints what is there. The game moves between five screens:
// title, play, paused, game over and victory.
//
// ?seed=N fixes the world's random growth. ?shot=day|craft|night|dawn (with
// &seed=N) stages that scene instead of running the loop, paints it twice and
// sets window.__shotReady for a screenshot.

import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, resetWorld, stepWorld, EVENT_OVER, EVENT_WIN, EVENT_HURT, EVENT_GATHER, EVENT_CRAFT, EVENT_EAT, EVENT_WOLF_DOWN, EVENT_HOWL, EVENT_DENIED, EVENT_REST } from './world.js';
import { ACTION_USE, ACTION_PAUSE, ACTION_REST, ACTION_TOGGLE_CRAFT, createInput } from './input.js';
import { createRenderer, hitTest, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best run then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world, scene.screen, readBest());
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();

  // Screen readers (and anyone watching the page's text) hear the screen changes and each hit.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    resetWorld(world, createRandom(Math.floor(Math.random() * 4294967296)));
    accumulator = 0;
    screen = SCREEN_PLAY;
    audio.unlock();
    announce('Playing. Gather wood and stone, build a fire before dark, and survive to dawn of day 4.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    if (world.day > best) {
      best = world.day;
      saveBest(best);
    }
    announce(`Game over. ${world.overReason} You survived to day ${world.day}.`);
  }

  function winGame() {
    screen = SCREEN_WIN;
    if (world.day > best) {
      best = world.day;
      saveBest(best);
    }
    announce('You survived the Long Night. Dawn of day 4 breaks over the clearing.');
  }

  function playEvents(events) {
    if (events & EVENT_GATHER) audio.gather();
    else if (events & EVENT_CRAFT) audio.craft();
    else if (events & EVENT_EAT) audio.eat();
    else if (events & EVENT_WOLF_DOWN) audio.wolfDown();
    else if (events & EVENT_HOWL) audio.howl();
    else if (events & EVENT_REST) audio.rest();
    else if (events & EVENT_DENIED) audio.denied();
    if (events & EVENT_HURT) {
      audio.hurt();
      announce(world.player.hp <= 25 ? `Hurt. ${Math.ceil(world.player.hp)} health left — get to the fire!` : `Hurt. ${Math.ceil(world.player.hp)} health left.`);
    }
    if (events & EVENT_WIN) {
      audio.win();
      winGame();
    } else if (events & EVENT_OVER) {
      endGame();
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    const eat = input.takeEat();
    const craft = input.takeCraft();
    const click = input.takeClick();
    if (click !== null && screen === SCREEN_PLAY) {
      const logical = renderer.toLogical(click.x + canvas.getBoundingClientRect().left, click.y + canvas.getBoundingClientRect().top);
      const hit = hitTest(world, screen, logical.x, logical.y);
      if (hit !== null) {
        if (hit.type === 'toggleCraft') {
          world.craftOpen = !world.craftOpen;
          audio.click();
          return;
        }
        if (hit.type === 'eat') {
          playEvents(stepWorld(world, 0, { eat: hit.kind }));
          return;
        }
        if (hit.type === 'craft') {
          playEvents(stepWorld(world, 0, { craft: hit.kind }));
          return;
        }
      }
    }
    if (actions & ACTION_USE && (screen === SCREEN_TITLE || screen === SCREEN_OVER || screen === SCREEN_WIN)) {
      startGame();
      return;
    }
    if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_PLAY) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    }
    if (screen !== SCREEN_PLAY) return;
    const cmd = {};
    if (actions & ACTION_USE) cmd.use = true;
    if (actions & ACTION_REST) cmd.rest = true;
    if (actions & ACTION_TOGGLE_CRAFT) cmd.toggleCraft = true;
    if (eat !== null) cmd.eat = eat;
    if (craft !== null) cmd.craft = craft;
    const pointer = input.pointer();
    if (pointer.inside) {
      const logical = renderer.toLogical(pointer.x + canvas.getBoundingClientRect().left, pointer.y + canvas.getBoundingClientRect().top);
      cmd.aimX = logical.x;
      cmd.aimY = logical.y;
    }
    // One-shot actions apply at once (a zero-length step); movement rides the
    // regular fixed steps, so an action is never applied twice in one frame.
    if (cmd.use || cmd.rest || cmd.toggleCraft || cmd.eat || cmd.craft) {
      const events = stepWorld(world, 0, cmd);
      playEvents(events);
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      // Attract mode: the clearing lives behind the title. If the idle player
      // is taken by wolves, or the days run out, grow a fresh clearing.
      const events = stepWorld(world, STEP, {});
      if (events & (EVENT_OVER | EVENT_WIN)) resetWorld(world, createRandom(seed));
      return;
    }
    const dir = input.direction();
    const events = stepWorld(world, STEP, { mx: dir.x, my: dir.y });
    playEvents(events);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world, screen, best);
  }

  // Leaving the tab pauses a running game rather than letting wolves hunt unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Emberfall. Press Space or click to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
