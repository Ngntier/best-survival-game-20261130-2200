// Keyboard and pointer input. Held keys steer; one-shot presses (use, eat, craft,
// pause, rest) are queued as flags and taken once by the loop, so a press between
// two frames is never lost and never counted twice.

export const ACTION_USE = 1;
export const ACTION_PAUSE = 2;
export const ACTION_REST = 4;
export const ACTION_TOGGLE_CRAFT = 8;

const MOVE = {
  ArrowUp: [0, -1],
  KeyW: [0, -1],
  ArrowDown: [0, 1],
  KeyS: [0, 1],
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
};
const USE_KEYS = new Set(['Space', 'KeyE']);
const EAT_KEYS = { KeyQ: 'berry', KeyF: 'roast', KeyH: 'herb' };
const CRAFT_KEYS = { Digit1: 'fire', Digit2: 'shelter', Digit3: 'torch', Digit4: 'spear', Digit5: 'roast' };
const PAUSE_KEYS = new Set(['KeyP', 'Escape']);
const REST_KEYS = new Set(['KeyR']);
const CRAFT_MENU_KEYS = new Set(['KeyC', 'KeyB']);

export function createInput(target) {
  const held = new Set();
  let actions = 0;
  let eat = null;
  let craft = null;
  let mouse = { x: 0, y: 0, inside: false };
  let clicked = null;

  window.addEventListener('keydown', (event) => {
    if (MOVE[event.code]) {
      held.add(event.code);
      event.preventDefault();
    } else if (USE_KEYS.has(event.code)) {
      if (!event.repeat) actions |= ACTION_USE;
      event.preventDefault();
    } else if (EAT_KEYS[event.code]) {
      if (!event.repeat) eat = EAT_KEYS[event.code];
      event.preventDefault();
    } else if (CRAFT_KEYS[event.code]) {
      if (!event.repeat) craft = CRAFT_KEYS[event.code];
    } else if (PAUSE_KEYS.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (REST_KEYS.has(event.code)) {
      if (!event.repeat) actions |= ACTION_REST;
    } else if (CRAFT_MENU_KEYS.has(event.code)) {
      if (!event.repeat) actions |= ACTION_TOGGLE_CRAFT;
    } else {
      return;
    }
  });
  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => held.clear());
  target.addEventListener('pointermove', (event) => {
    const rect = target.getBoundingClientRect();
    mouse = { x: event.clientX - rect.left, y: event.clientY - rect.top, inside: true };
  });
  target.addEventListener('pointerdown', (event) => {
    const rect = target.getBoundingClientRect();
    mouse = { x: event.clientX - rect.left, y: event.clientY - rect.top, inside: true };
    clicked = { x: mouse.x, y: mouse.y };
    actions |= ACTION_USE;
  });
  target.addEventListener('pointerleave', () => {
    mouse.inside = false;
  });

  return {
    /** Steering direction from held keys, normalised. */
    direction() {
      let x = 0;
      let y = 0;
      for (const code of held) {
        const [dx, dy] = MOVE[code];
        x += dx;
        y += dy;
      }
      if (x === 0 && y === 0) return { x: 0, y: 0 };
      const len = Math.hypot(x, y);
      return { x: x / len, y: y / len };
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The food key pressed since the last call, or null. */
    takeEat() {
      const taken = eat;
      eat = null;
      return taken;
    },
    /** The craft key pressed since the last call, or null. */
    takeCraft() {
      const taken = craft;
      craft = null;
      return taken;
    },
    /** Pointer position in CSS pixels over the canvas. */
    pointer() {
      return mouse;
    },
    /** The last pointer-down position since the last call, or null. */
    takeClick() {
      const taken = clicked;
      clicked = null;
      return taken;
    },
  };
}
