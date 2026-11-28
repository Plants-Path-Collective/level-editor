const M = 12; // floor tiles per module side (even: doors are 2 tiles wide)
const P = M + 1; // module pitch: 12 floor tiles + 1 wall tile, walls are shared between neighbours
const lat = v => Math.floor(v / M) * P + 1 + (v % M); // data tile index -> position in the wall lattice
const OBJECTS = new Set(['c', 's', 'e', 'B', 'x']);
const TOOLS = [
  // id, label, color, object/tile code, shortcut key
  ['floor', 'Floor (erase)', '#f1eee7', '', '1'],
  ['void', 'Void', '#8bb8ea', 'v', '2'],
  ['bridge', 'Bridge', '#f2c26b', 'b', '3'],
  ['wall', 'Obstacle', '#8a8a80', 'o', '4'],
  ['chest', 'Chest', '#b8700f', 'c', '5'],
  ['vendor', 'Vendor', '#1a9a78', 's', '6'],
  ['stairs', 'Stairs', '#a9a3ea', 't', '7'],
  ['exit', 'Emergency exit', '#2f9e5b', 'x', 'x'],
  ['enemy', 'Enemy', '#dc4444', 'e', '8'],
  ['boss', 'Boss', '#a63737', 'B', '9'],
  ['door', 'Door', '#d95f35', '', '0'],
  ['lock', 'Locked door', '#378add', '', 'l'],
  ['crack', 'Destructible wall', '#e24b4a', '', 'd']
];
const ENEMY_SKULL =
  'M12 2.8a7.2 7.2 0 0 0-7.2 7.2c0 2.5 1.1 4.1 3 5.4v4.1c0 .7.5 1.2 1.2 1.2h6c.7 0 1.2-.5 1.2-1.2v-4.1c1.9-1.3 3-2.9 3-5.4A7.2 7.2 0 0 0 12 2.8z';
const BOSS_SKULL =
  'M12 7.4a6.6 6.6 0 0 0-6.6 6.6c0 2.2 1 3.6 2.7 4.7v2.1c0 .6.4 1 1 1h5.8c.6 0 1-.4 1-1v-2.1c1.7-1.1 2.7-2.5 2.7-4.7A6.6 6.6 0 0 0 12 7.4z';
const BOSS_CROWN = 'M3 9l2.2-5 4 3.2L12 2l2.8 5.2 4-3.2L21 9z';
const VENDOR_BAG =
  'M8.2 8.5c1.1.8 2.3 1.2 3.8 1.2s2.7-.4 3.8-1.2l2.1 2c1.4 1.3 2.1 3.5 2.1 6.1 0 3.2-1.7 4.6-8 4.6s-8-1.4-8-4.6c0-2.6.7-4.8 2.1-6.1z';
const COIN_MARK = 'M12 11v6m2-4.5c0-.8-.8-1.3-2-1.3s-2 .5-2 1.3.8 1.2 2 1.2 2 .5 2 1.3-.8 1.3-2 1.3-2-.5-2-1.3';

const EXIT_DOOR =
  'M7 3h10a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 17 21H7a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 7 3z';
const EXIT_ARROW = 'M8.5 12h7m-3-3 3 3-3 3';

let levels = [];
let cur = 0;
let tool = 'wall';
let undo = [];
let redo = [];
let hover = null;
let painting = false;
let mode = 'rooms';

const $ = id => document.getElementById(id);
const cv = $('cv');
const ctx = cv.getContext('2d');

const uid = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const newLevel = n => ({
  id: uid(),
  ts: M,
  name: n || '',
  note: '',
  mw: 1,
  mh: 1,
  mods: [true],
  cells: {},
  objects: {},
  doors: [],
  doorTypes: {}
});

const L = () => levels[cur];
// A, B, ... Z, AA, AB, ...
const letter = i =>
  (i >= 26 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const act = (l, mx, my) =>
  mx >= 0 &&
  my >= 0 &&
  mx < l.mw &&
  my < l.mh &&
  l.mods[my * l.mw + mx];
const DIRS = {
  n: [0, -1],
  s: [0, 1],
  w: [-1, 0],
  e: [1, 0]
};

// Door variants. '' = normal, 'l' = locked, 'd' = destructible wall.
// Normal doors only live in level.doors; variants are also stored in level.doorTypes.
const DOOR_TOOLS = { door: '', lock: 'l', crack: 'd' };
const isDoorTool = t => t in DOOR_TOOLS;
const DOOR_STYLE = {
  '': { fill: '#d95f35', stroke: '#8f3a1c' },
  l: { fill: '#378add', stroke: '#1d4f8c' },
  d: { fill: '#f6e1dc', stroke: '#c0392b' }
};

// Persistence and history
function save() {
  try {
    localStorage.setItem('lvl-editor', JSON.stringify({ levels, cur, floors, curFloor, mode }));
  } catch (e) {}
}

function load() {
  try {
    const d = JSON.parse(localStorage.getItem('lvl-editor'));
    if (d && d.levels.length) {
      levels = d.levels;
      levels.forEach(normalizeLevel);
      ensureIds();
      cur = Math.min(d.cur, levels.length - 1);
      floors = (d.floors || []).map(normalizeFloor);
      if (!floors.length) floors = [newFloor('Floor 1')];
      curFloor = Math.min(d.curFloor || 0, floors.length - 1);
      mode = d.mode === 'floors' ? 'floors' : 'rooms';
      return;
    }
  } catch (e) {}

  levels = [newLevel('Combat')];
  floors = [newFloor('Floor 1')];
}

// Makes sure every room has a unique stable id (floors reference rooms by id).
function ensureIds() {
  const seen = new Set();
  levels.forEach(l => {
    if (!l.id || seen.has(l.id)) l.id = uid();
    seen.add(l.id);
  });
}

function normalizeLevel(l) {
  l.id ||= uid();

  // Legacy rooms used 13x13 tiles per module: drop the last row/column of each module.
  if (!l.ts) {
    const OLD = 13;
    const conv = o => {
      const r = {};
      for (const k in o || {}) {
        const [x, y] = k.split(',').map(Number);
        if (x % OLD >= M || y % OLD >= M) continue;
        r[Math.floor(x / OLD) * M + (x % OLD) + ',' + (Math.floor(y / OLD) * M + (y % OLD))] = o[k];
      }
      return r;
    };
    l.cells = conv(l.cells);
    l.objects = conv(l.objects);
    l.ts = M;
  }
  l.cells ||= {};
  l.objects ||= {};
  l.doors ||= [];
  l.doorTypes ||= {};

  for (const k in l.cells) {
    if (!OBJECTS.has(l.cells[k])) continue;
    l.objects[k] = l.cells[k];
    delete l.cells[k];
  }
}

function snap() {
  undo.push(JSON.stringify(L()));
  if (undo.length > 100) undo.shift();
  redo = [];
}

function restore(s) {
  levels[cur] = JSON.parse(s);
  refresh();
}

// Level summary
function stats(l) {
  const mods = [];
  l.mods.forEach((a, i) => a && mods.push([i % l.mw, Math.floor(i / l.mw)]));

  const n = mods.length;
  if (!n) return 'no modules';

  const xs = mods.map(m => m[0]);
  const ys = mods.map(m => m[1]);
  const w = Math.max(...xs) - Math.min(...xs) + 1;
  const h = Math.max(...ys) - Math.min(...ys) + 1;
  const size = w * h === n ? `${w}×${h}` : `${n} modules`;

  let en = 0;
  let boss = 0;
  let exit = 0;

  for (const k in l.objects) {
    const [x, y] = k.split(',').map(Number);
    if (!act(l, Math.floor(x / M), Math.floor(y / M))) continue;
    if (l.objects[k] === 'e') en++;
    if (l.objects[k] === 'B') boss++;
    if (l.objects[k] === 'x') exit++;
  }

  const live = l.doors.filter(d => {
    const [mx, my, s] = d.split(',');
    return (
      act(l, +mx, +my) &&
      !act(l, +mx + DIRS[s][0], +my + DIRS[s][1])
    );
  });
  const doors = live.length;
  const locked = live.filter(d => l.doorTypes[d] === 'l').length;
  const cracked = live.filter(d => l.doorTypes[d] === 'd').length;
  const extra = [
    locked && `${locked} locked`,
    cracked && `${cracked} breakable`
  ]
    .filter(Boolean)
    .join(', ');

  return `${size} · ${doors} ${doors === 1 ? 'door' : 'doors'}${
    extra ? ` (${extra})` : ''
  } · ${en ? en + (en === 1 ? ' enemy' : ' enemies') : 'no enemies'}${
    boss ? ' · boss' : ''
  }${exit ? ' · emergency exit' : ''}`;
}

// Drawing
// Draws one tile with the same look as the toolbar icons (24-unit icon space for objects)
function tile(g, t, x, y, cs, overlay = false) {
  const px = lat(x) * cs;
  const py = lat(y) * cs;
  const u = cs / 24;
  const h = (x * 37 + y * 11) % 17;

  if (!overlay) {
    g.lineWidth = 1;
    g.strokeStyle = '#d6d2c8';
    g.strokeRect(px + 0.5, py + 0.5, cs, cs);
  }

  const obj =
    t === 'c' || t === 'e' || t === 's' || t === 'B' || t === 'x';
  if ((!t || obj) && (x * 7 + y * 13) % 3 === 0) {
    // Subtle floor speckle
    g.fillStyle = 'rgba(120,110,90,.14)';
    g.fillRect(
      px + ((h + 3) / 24) * cs,
      py + (((x * 19 + y * 5) % 15 + 4) / 24) * cs,
      cs * 0.08,
      cs * 0.08
    );
  }

  if (t === 'v') {
    g.fillStyle = '#8bb8ea';
    g.fillRect(px, py, cs, cs);
    g.strokeStyle = '#5f9be0';
    g.lineWidth = Math.max(1, cs * 0.07);
    g.lineCap = 'round';

    for (const r of [0.32, 0.7]) {
      g.beginPath();
      for (let k = 0; k <= cs; k += 2) {
        const yy = py + cs * r + Math.sin(((px + k) / cs) * Math.PI * 2) * cs * 0.06;
        k ? g.lineTo(px + k, yy) : g.moveTo(px + k, yy);
      }
      g.stroke();
    }

    g.lineCap = 'butt';
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(30,70,130,.2)';
    g.strokeRect(px + 0.5, py + 0.5, cs, cs);
  } else if (t === 'b') {
    g.fillStyle = '#f2c26b';
    g.fillRect(px, py, cs, cs);
    g.strokeStyle = '#c9923f';
    g.lineWidth = Math.max(1, cs * 0.05);

    for (const r of [0.33, 0.66]) {
      g.beginPath();
      g.moveTo(px, py + cs * r);
      g.lineTo(px + cs, py + cs * r);
      g.stroke();
    }

    g.fillStyle = '#8a5f1c';
    for (const [a, b] of [
      [0.14, 0.16],
      [0.86, 0.16],
      [0.14, 0.5],
      [0.86, 0.5],
      [0.14, 0.83],
      [0.86, 0.83]
    ]) {
      g.beginPath();
      g.arc(px + cs * a, py + cs * b, cs * 0.035, 0, 7);
      g.fill();
    }

    g.lineWidth = 1;
    g.strokeStyle = '#b8883a';
    g.strokeRect(px + 0.5, py + 0.5, cs - 1, cs - 1);
  } else if (t === 'o') {
    g.fillStyle = '#8a8a80';
    g.fillRect(px, py, cs, cs);
    g.strokeStyle = '#6c6c63';
    g.lineWidth = Math.max(1, cs * 0.05);
    g.beginPath();
    g.moveTo(px, py + cs / 2);
    g.lineTo(px + cs, py + cs / 2);
    g.moveTo(px + cs * 0.5, py);
    g.lineTo(px + cs * 0.5, py + cs / 2);
    g.moveTo(px + cs * 0.25, py + cs / 2);
    g.lineTo(px + cs * 0.25, py + cs);
    g.moveTo(px + cs * 0.75, py + cs / 2);
    g.lineTo(px + cs * 0.75, py + cs);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,.22)';
    g.fillRect(px, py, cs, cs * 0.07);
    g.fillRect(px, py, cs * 0.07, cs);
    g.fillStyle = 'rgba(0,0,0,.25)';
    g.fillRect(px, py + cs * 0.93, cs, cs * 0.07);
    g.fillRect(px + cs * 0.93, py, cs * 0.07, cs);
  } else if (t === 't') {
    for (let k = 0; k < 4; k++) {
      g.fillStyle = k % 2 ? '#a9a3ea' : '#bdb8f2';
      g.fillRect(px, py + (k * cs) / 4, cs, cs / 4 + 0.5);
    }

    g.strokeStyle = '#7f78d0';
    g.lineWidth = Math.max(1, cs * 0.05);
    for (let k = 1; k < 4; k++) {
      g.beginPath();
      g.moveTo(px, py + (k * cs) / 4);
      g.lineTo(px + cs, py + (k * cs) / 4);
      g.stroke();
    }

    g.lineWidth = 1;
    g.strokeRect(px + 0.5, py + 0.5, cs - 1, cs - 1);
  } else if (obj && t !== 'B') {
    g.save();
    g.translate(px, py);
    g.scale(u, u);
    g.lineJoin = 'round';

    if (t === 'c') {
      g.fillStyle = 'rgba(0,0,0,.12)';
      g.beginPath();
      g.ellipse(12, 20, 9, 1.6, 0, 0, 7);
      g.fill();
      g.lineWidth = 1.3;
      g.strokeStyle = '#6b3f05';
      g.fillStyle = '#b8700f';
      g.fillRect(4, 9, 16, 10);
      g.strokeRect(4, 9, 16, 10);
      const lid = new Path2D('M4 9q0-4 8-4t8 4z');
      g.fillStyle = '#cf8820';
      g.fill(lid);
      g.stroke(lid);
      g.lineWidth = 0.9;
      g.fillStyle = '#f2c26b';
      g.fillRect(10.5, 10.5, 3, 4);
      g.strokeRect(10.5, 10.5, 3, 4);
    } else if (t === 'e') {
      drawSkull(g, ENEMY_SKULL, 2.8, 2.8, 18.4, '#dc4444', '#8f2222');
    } else if (t === 'x') {
      drawExit(g, 0, 0, 24);
    } else {
      drawVendorBag(g, 0, 0, 24);
    }

    g.restore();
  }
}

function drawSkull(g, path, x, y, size, fill, stroke) {
  g.save();
  g.translate(x, y);
  g.scale(size / 24, size / 24);
  g.lineJoin = 'round';
  g.fillStyle = fill;
  g.strokeStyle = stroke;
  g.lineWidth = 1.2;
  g.fill(new Path2D(path));
  g.stroke(new Path2D(path));

  g.fillStyle = stroke;
  g.beginPath();
  g.ellipse(9.2, 11.1, 1.8, 2.2, 0, 0, Math.PI * 2);
  g.ellipse(14.8, 11.1, 1.8, 2.2, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(12, 13.1);
  g.lineTo(10.9, 15);
  g.lineTo(13.1, 15);
  g.closePath();
  g.fill();

  g.strokeStyle = stroke;
  g.lineWidth = 0.8;
  g.beginPath();
  g.moveTo(9, 17.3);
  g.lineTo(15, 17.3);
  g.moveTo(10.5, 16.8);
  g.lineTo(10.5, 18.8);
  g.moveTo(12, 16.8);
  g.lineTo(12, 19);
  g.moveTo(13.5, 16.8);
  g.lineTo(13.5, 18.8);
  g.stroke();
  g.restore();
}

function drawExit(g, x, y, size) {
  g.save();
  g.translate(x, y);
  g.scale(size / 24, size / 24);
  g.lineJoin = 'round';
  g.fillStyle = '#2f9e5b';
  g.strokeStyle = '#17583a';
  g.lineWidth = 1.3;
  g.fill(new Path2D(EXIT_DOOR));
  g.stroke(new Path2D(EXIT_DOOR));
  g.strokeStyle = '#fff';
  g.lineWidth = 1.8;
  g.lineCap = 'round';
  g.stroke(new Path2D(EXIT_ARROW));
  g.restore();
}

// Draws one door slot. kind: '' normal, 'l' locked, 'd' destructible wall.
// Draws one door in its wall tile: 2 tiles long, 1 tile thick.
// kind: '' normal, 'l' locked, 'd' destructible wall.
function drawDoor(g, kind, x, y, horiz, cs) {
  const st = DOOR_STYLE[kind];
  const rw = horiz ? cs * 2 : cs;
  const rh = horiz ? cs : cs * 2;

  g.save();
  g.fillStyle = st.fill;
  g.strokeStyle = st.stroke;
  g.lineWidth = Math.max(1, cs * 0.08);
  if (kind === 'd') g.setLineDash([cs * 0.3, cs * 0.2]);
  g.fillRect(x - rw / 2, y - rh / 2, rw, rh);
  g.strokeRect(x - rw / 2, y - rh / 2, rw, rh);
  g.setLineDash([]);

  if (kind === 'l') {
    // Keyhole
    g.fillStyle = '#e8f1fb';
    g.beginPath();
    g.arc(x, y - cs * 0.1, cs * 0.22, 0, Math.PI * 2);
    g.fill();
    g.fillRect(x - cs * 0.07, y, cs * 0.14, cs * 0.34);
  } else if (kind === 'd') {
    // Crack across the wall
    const pts = [
      [-0.3, -0.4],
      [-0.1, 0],
      [0.05, -0.2],
      [0.3, 0.4]
    ];
    g.lineWidth = Math.max(1, cs * 0.1);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    pts.forEach(([u, v], i) => {
      const px = horiz ? x + u * cs * 2 : x + v * cs;
      const py = horiz ? y + v * cs : y + u * cs * 2;
      i ? g.lineTo(px, py) : g.moveTo(px, py);
    });
    g.stroke();
  }
  g.restore();
}

function drawVendorBag(g, x, y, size) {
  g.save();
  g.translate(x, y);
  g.scale(size / 24, size / 24);
  g.lineJoin = 'round';

  g.strokeStyle = '#0d6650';
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(9, 7.8);
  g.quadraticCurveTo(9.2, 3.6, 12, 3.6);
  g.quadraticCurveTo(14.8, 3.6, 15, 7.8);
  g.stroke();
  g.beginPath();
  g.moveTo(8, 8.4);
  g.lineTo(16, 8.4);
  g.stroke();

  g.fillStyle = '#1a9a78';
  g.strokeStyle = '#0d6650';
  g.lineWidth = 1.2;
  g.fill(new Path2D(VENDOR_BAG));
  g.stroke(new Path2D(VENDOR_BAG));

  g.fillStyle = '#f6d777';
  g.strokeStyle = '#956d18';
  g.lineWidth = 0.8;
  g.beginPath();
  g.arc(12, 14.5, 3.4, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.strokeStyle = '#795714';
  g.lineWidth = 0.8;
  g.lineCap = 'round';
  g.stroke(new Path2D(COIN_MARK));
  g.restore();
}

// Draws the level at a given tile size. Returns canvas size.
function draw(c, l, cs, opts = {}) {
  const pad = opts.pad ?? cs * 0.7;
  const LW = l.mw * P + 1; // size in tiles, walls included
  const LH = l.mh * P + 1;
  const W = LW * cs;
  const H = LH * cs;
  const g = c;

  g.save();
  g.translate(pad, pad);

  // Every position of the lattice is a tile: floor, shared wall or open seam.
  const kindAt = (i, j) => {
    const ci = i % P;
    const cj = j % P;
    const mi = Math.floor(i / P);
    const mj = Math.floor(j / P);
    if (ci && cj) return act(l, mi, mj) ? 'f' : '';
    if (!ci && cj) {
      const a = act(l, mi - 1, mj);
      const b = act(l, mi, mj);
      return a && b ? 's' : a || b ? 'w' : '';
    }
    if (ci && !cj) {
      const a = act(l, mi, mj - 1);
      const b = act(l, mi, mj);
      return a && b ? 's' : a || b ? 'w' : '';
    }
    const n = [
      act(l, mi - 1, mj - 1),
      act(l, mi, mj - 1),
      act(l, mi - 1, mj),
      act(l, mi, mj)
    ].filter(Boolean).length;
    return n === 4 ? 's' : n ? 'w' : '';
  };

  for (let j = 0; j < LH; j++) {
    for (let i = 0; i < LW; i++) {
      const k = kindAt(i, j);
      if (!k) continue;

      if (k === 'w') {
        g.fillStyle = '#3d3d39';
        g.fillRect(i * cs, j * cs, cs, cs);
        if (cs >= 10) {
          g.strokeStyle = '#575751';
          g.lineWidth = 1;
          g.strokeRect(i * cs + 0.5, j * cs + 0.5, cs - 1, cs - 1);
        }
      } else {
        g.fillStyle = '#f1eee7';
        g.fillRect(i * cs, j * cs, cs, cs);
        if (cs >= 10) {
          g.strokeStyle = '#d6d2c8';
          g.lineWidth = 1;
          g.strokeRect(i * cs + 0.5, j * cs + 0.5, cs, cs);
        }
      }
    }
  }

  // Tile content of every active module.
  const cell = (x, y) => l.cells[x + ',' + y] || '';
  for (let my = 0; my < l.mh; my++) {
    for (let mx = 0; mx < l.mw; mx++) {
      if (!act(l, mx, my)) continue;

      for (let j = 0; j < M; j++) {
        for (let i = 0; i < M; i++) {
          const x = mx * M + i;
          const y = my * M + j;
          tile(g, cell(x, y), x, y, cs);
          const object = l.objects[x + ',' + y];
          if (object) tile(g, object, x, y, cs, true);
        }
      }
    }
  }

  // Draw the boss last and at a larger size.
  for (const k in l.objects) {
    if (l.objects[k] !== 'B') continue;

    const [x, y] = k.split(',').map(Number);
    if (!act(l, Math.floor(x / M), Math.floor(y / M))) continue;

    const bx = (lat(x) + 0.5) * cs;
    const by = (lat(y) + 0.5) * cs;
    const br = cs * 1.5;

    g.fillStyle = 'rgba(0,0,0,.15)';
    g.beginPath();
    g.ellipse(bx, by + br * 0.95, br * 0.8, br * 0.14, 0, 0, 7);
    g.fill();

    drawSkull(
      g,
      BOSS_SKULL,
      bx - br,
      by - br,
      br * 2,
      '#a63737',
      '#5c1313'
    );

    g.save();
    g.translate(bx - br, by - br);
    g.scale((br * 2) / 24, (br * 2) / 24);
    g.fillStyle = '#e6b94f';
    g.strokeStyle = '#5c1313';
    g.lineWidth = 0.7;
    g.fill(new Path2D(BOSS_CROWN));
    g.stroke(new Path2D(BOSS_CROWN));
    g.restore();
  }

  // Dashed line through the open seam between modules of the same room.
  g.strokeStyle = '#777';
  g.lineWidth = 1.2;
  g.setLineDash([cs * 0.3, cs * 0.2]);

  for (let my = 0; my < l.mh; my++) {
    for (let mx = 0; mx < l.mw; mx++) {
      if (!act(l, mx, my)) continue;

      if (act(l, mx + 1, my)) {
        g.beginPath();
        g.moveTo(((mx + 1) * P + 0.5) * cs, (my * P + 1) * cs);
        g.lineTo(((mx + 1) * P + 0.5) * cs, ((my + 1) * P) * cs);
        g.stroke();
      }
      if (act(l, mx, my + 1)) {
        g.beginPath();
        g.moveTo((mx * P + 1) * cs, ((my + 1) * P + 0.5) * cs);
        g.lineTo(((mx + 1) * P) * cs, ((my + 1) * P + 0.5) * cs);
        g.stroke();
      }
    }
  }

  g.setLineDash([]);

  // Door locations: the middle of every outer wall, between floor tiles 5 and 6.
  const slots = [];
  for (let my = 0; my < l.mh; my++) {
    for (let mx = 0; mx < l.mw; mx++) {
      if (!act(l, mx, my)) continue;

      const cx = (mx * P + 1 + M / 2) * cs;
      const cy = (my * P + 1 + M / 2) * cs;
      if (!act(l, mx, my - 1)) slots.push([mx, my, 'n', cx, (my * P + 0.5) * cs]);
      if (!act(l, mx, my + 1)) slots.push([mx, my, 's', cx, ((my + 1) * P + 0.5) * cs]);
      if (!act(l, mx - 1, my)) slots.push([mx, my, 'w', (mx * P + 0.5) * cs, cy]);
      if (!act(l, mx + 1, my)) slots.push([mx, my, 'e', ((mx + 1) * P + 0.5) * cs, cy]);
    }
  }

  // Draw doors or optional door hints.
  for (const s of slots) {
    const key = s[0] + ',' + s[1] + ',' + s[2];
    const has = l.doors.includes(key) && !(opts.skipDoors && opts.skipDoors.has(key));
    const horiz = s[2] === 'n' || s[2] === 's';

    if (has) {
      drawDoor(g, l.doorTypes[key] || '', s[3], s[4], horiz, cs);
    } else if (opts.hint !== undefined) {
      g.save();
      g.globalAlpha = 0.4;
      g.fillStyle = DOOR_STYLE[opts.hint].fill;
      g.strokeStyle = DOOR_STYLE[opts.hint].stroke;
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(s[3], s[4], cs * 1.1, 0, 7);
      g.fill();
      if (opts.hint === 'd') g.stroke();
      g.restore();
    }
  }

  if (opts.hover && !isDoorTool(tool)) {
    const [hx, hy] = opts.hover;
    g.strokeStyle = '#d95f35';
    g.lineWidth = 2;
    g.strokeRect(lat(hx) * cs + 1, lat(hy) * cs + 1, cs - 2, cs - 2);
  }

  g.restore();
  return { W: W + pad * 2, H: H + pad * 2, pad, slots };
}

// Canvas sizing and rendering
let CS = 26;

function fit() {
  const l = L();
  const st = $('stage');
  const aw = st.clientWidth - 70;
  const ah = st.clientHeight - 170;
  CS = Math.max(
    12,
    Math.min(
      34,
      Math.floor(Math.min(aw / (l.mw * P + 1 + 1.4), ah / (l.mh * P + 1 + 1.4)))
    )
  );
}

addEventListener('resize', () => (mode === 'rooms' ? render() : renderF()));

function render() {
  if (mode !== 'rooms') return;
  fit();

  const l = L();
  const pad = CS * 0.7;
  cv.width = (l.mw * P + 1) * CS + pad * 2;
  cv.height = (l.mh * P + 1) * CS + pad * 2;
  ctx.clearRect(0, 0, cv.width, cv.height);
  draw(ctx, l, CS, {
    hover,
    hint: isDoorTool(tool) ? DOOR_TOOLS[tool] : undefined
  });

  $('info').textContent = `${l.name ? l.name + ' · ' : ''}${stats(l)}${
    l.note ? ' · ' + l.note : ''
  }`;
}

function refresh() {
  const l = L();
  $('levels').innerHTML = '';

  levels.forEach((v, i) => {
    const d = document.createElement('div');
    d.className = 'lv' + (i === cur ? ' on' : '');
    d.innerHTML = `<b>${letter(i)}</b><span>${v.name || 'Untitled'}</span>`;
    d.onclick = () => {
      cur = i;
      undo = [];
      redo = [];
      refresh();
    };
    $('levels').appendChild(d);
  });

  $('name').value = l.name;
  $('note').value = l.note;
  $('wv').textContent = l.mw;
  $('hv').textContent = l.mh;

  const m = $('mods');
  m.style.gridTemplateColumns = `repeat(${l.mw},36px)`;
  m.innerHTML = '';

  for (let y = 0; y < l.mh; y++) {
    for (let x = 0; x < l.mw; x++) {
      const b = document.createElement('div');
      b.className = 'mod' + (act(l, x, y) ? ' on' : '');
      b.onclick = () => {
        snap();
        l.mods[y * l.mw + x] = !l.mods[y * l.mw + x];
        refresh();
      };
      m.appendChild(b);
    }
  }

  document
    .querySelectorAll('.tool,.lg[data-t]')
    .forEach(b => b.classList.toggle('on', b.dataset.t === tool));

  render();
  save();
}

// Level editing and pointer interactions
function resize(dw, dh) {
  const l = L();
  const nw = Math.min(4, Math.max(1, l.mw + dw));
  const nh = Math.min(4, Math.max(1, l.mh + dh));
  if (nw === l.mw && nh === l.mh) return;

  snap();
  const nm = [];
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      nm.push(x < l.mw && y < l.mh ? l.mods[y * l.mw + x] : true);
    }
  }

  l.mw = nw;
  l.mh = nh;
  l.mods = nm;
  refresh();
}

function pos(e) {
  const r = cv.getBoundingClientRect();
  const k = cv.width / r.width;
  const pad = CS * 0.7;
  return [(e.clientX - r.left) * k - pad, (e.clientY - r.top) * k - pad];
}

// Pixel -> data tile. Wall tiles and seams are not paintable (returns null).
function tileAt(l, px, py, cs) {
  const i = Math.floor(px / cs);
  const j = Math.floor(py / cs);
  if (i < 0 || j < 0 || i % P === 0 || j % P === 0) return null;
  const mx = Math.floor(i / P);
  const my = Math.floor(j / P);
  if (!act(l, mx, my)) return null;
  return [mx * M + (i % P) - 1, my * M + (j % P) - 1];
}

function paint(e) {
  const [px, py] = pos(e);
  const l = L();
  const hit = tileAt(l, px, py, CS);
  hover = hit;

  if (!isDoorTool(tool) && painting && hit) {
    const [x, y] = hit;
    const k = x + ',' + y;
    const erase = e.button === 2 || e.buttons === 2 || tool === 'floor';
    const t = erase ? '' : TOOLS.find(t => t[0] === tool)[3];

    if (erase) {
      delete l.cells[k];
      delete l.objects[k];
    } else if (OBJECTS.has(t)) {
      if (t === 'B' || t === 'x') {
        // Only one boss and one emergency exit per level
        for (const kk in l.objects) {
          if (l.objects[kk] === t) delete l.objects[kk];
        }
      }
      l.objects[k] = t;
    } else if (t) {
      l.cells[k] = t;
    }

  }

  render();
}

cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  cv.setPointerCapture(e.pointerId);
  snap();

  if (isDoorTool(tool)) {
    doorClick(e);
    return;
  }

  painting = true;
  paint(e);
});
cv.addEventListener('pointermove', e => {
  if (!isDoorTool(tool)) paint(e);
});
cv.addEventListener('pointerup', () => {
  painting = false;
  save();
});
cv.addEventListener('pointerleave', () => {
  hover = null;
  render();
});

function doorClick(e) {
  const [px, py] = pos(e);
  const l = L();
  const info = draw(document.createElement('canvas').getContext('2d'), l, CS);
  let best = null;
  let bd = CS * 4;

  for (const s of info.slots) {
    const d = Math.hypot(s[3] - px, s[4] - py);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }

  if (!best) {
    undo.pop();
    return;
  }

  const k = best[0] + ',' + best[1] + ',' + best[2];
  const i = l.doors.indexOf(k);
  const kind = DOOR_TOOLS[tool];
  const setKind = () => {
    if (kind) l.doorTypes[k] = kind;
    else delete l.doorTypes[k];
  };

  if (i >= 0) {
    if (e.button === 2 || (l.doorTypes[k] || '') === kind) {
      // Same type again (or right-click) removes the door
      l.doors.splice(i, 1);
      delete l.doorTypes[k];
    } else {
      // Different type replaces the existing door
      setKind();
    }
  } else if (e.button === 2) {
    undo.pop();
    return;
  } else {
    l.doors.push(k);
    setKind();
  }
  refresh();
}

// Toolbar icons and legend
const R = '<rect x="3" y="3" width="18" height="18" rx="2"';
const ICON = {
  floor:
    R +
    ' fill="#f1eee7" stroke="#8d897d"/><path d="M12 3v18M3 12h18" stroke="#cfcac0"/>',
  void:
    R +
    ' fill="#8bb8ea" stroke="#3f6fa8"/><path d="M5.5 10q1.75-2.5 3.5 0t3.5 0 3.5 0M5.5 15.5q1.75-2.5 3.5 0t3.5 0 3.5 0" fill="none" stroke="#2f6fc0" stroke-width="1.5" stroke-linecap="round"/>',
  bridge:
    R +
    ' fill="#f2c26b" stroke="#b8883a"/><path d="M3 9h18M3 15h18" stroke="#b8883a"/>',
  wall:
    R +
    ' fill="#8a8a80" stroke="#5c5c54"/><path d="M3 9h18M3 15h18M12 3v6M8 9v6M16 9v6M12 15v6" stroke="#5c5c54"/>',
  chest:
    '<path d="M4 9q0-4 8-4t8 4z" fill="#cf8820" stroke="#6b3f05" stroke-width="1.3"/><rect x="4" y="9" width="16" height="10" rx="1.5" fill="#b8700f" stroke="#6b3f05" stroke-width="1.3"/><rect x="10.5" y="10.5" width="3" height="4" fill="#f2c26b" stroke="#6b3f05" stroke-width=".9"/>',
  enemy: `<path d="${ENEMY_SKULL}" fill="#dc4444" stroke="#8f2222" stroke-width="1.2" stroke-linejoin="round"/><circle cx="9.2" cy="11.1" r="1.8" fill="#8f2222"/><circle cx="14.8" cy="11.1" r="1.8" fill="#8f2222"/><path d="M12 13.1 10.9 15h2.2zM9 17.3h6m-4.5-.5v2m1.5-2v2.2m1.5-2.2v2" fill="none" stroke="#8f2222" stroke-width=".8" stroke-linejoin="round"/>`,
  vendor: `<path d="M9 7.8c.2-2.8 1.2-4.2 3-4.2s2.8 1.4 3 4.2M8 8.4h8" fill="none" stroke="#0d6650" stroke-width="1.4" stroke-linecap="round"/><path d="${VENDOR_BAG}" fill="#1a9a78" stroke="#0d6650" stroke-width="1.2" stroke-linejoin="round"/><circle cx="12" cy="14.5" r="3.4" fill="#f6d777" stroke="#956d18" stroke-width=".8"/><path d="${COIN_MARK}" fill="none" stroke="#795714" stroke-width=".8" stroke-linecap="round"/>`,
  stairs:
    R +
    ' fill="#a9a3ea" stroke="#7f78d0"/><path d="M6 18h4v-4h4v-4h4" fill="none" stroke="#4b44a8" stroke-width="1.8" stroke-linejoin="round"/>',
  boss: `<path d="${BOSS_CROWN}" fill="#e6b94f" stroke="#5c1313" stroke-width=".7" stroke-linejoin="round"/><path d="${BOSS_SKULL}" fill="#a63737" stroke="#5c1313" stroke-width="1.2" stroke-linejoin="round"/><circle cx="9.7" cy="13.8" r="1.7" fill="#5c1313"/><circle cx="14.3" cy="13.8" r="1.7" fill="#5c1313"/><path d="M12 15.3 11 17h2zM9.5 19h5m-3.5-.4v1.5m2-1.5v1.5" fill="none" stroke="#5c1313" stroke-width=".8" stroke-linejoin="round"/>`,
  door:
    '<rect x="7" y="3" width="10" height="18" rx="1.5" fill="#d95f35" stroke="#8f3a1c" stroke-width="1.5"/><circle cx="14.5" cy="12" r="1.1" fill="#f6c8b4"/>',
  exit: `<path d="${EXIT_DOOR}" fill="#2f9e5b" stroke="#17583a" stroke-width="1.3" stroke-linejoin="round"/><path d="${EXIT_ARROW}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  lock:
    '<rect x="7" y="3" width="10" height="18" rx="1.5" fill="#378add" stroke="#1d4f8c" stroke-width="1.5"/><circle cx="12" cy="10.6" r="1.7" fill="#e8f1fb"/><path d="M11.1 11.8h1.8l.5 3.8h-2.8z" fill="#e8f1fb"/>',
  crack:
    '<rect x="7" y="3" width="10" height="18" rx="1.5" fill="#f6e1dc" stroke="#c0392b" stroke-width="1.5" stroke-dasharray="3 2"/><path d="M9.5 6l3 5-2 1.5 3.5 6" fill="none" stroke="#c0392b" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  line: '<path d="M3 12h18" stroke="#2a2a28" stroke-width="3.5" stroke-linecap="square"/>',
  dash: '<path d="M3 12h18" stroke="#888" stroke-width="1.6" stroke-dasharray="3 2.5"/>'
};

const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
TOOLS.forEach((t, i) => {
  if (t[0] === 'chest' || t[0] === 'door') {
    const d = document.createElement('div');
    d.className = 'div';
    $('tools').appendChild(d);
  }

  const b = document.createElement('button');
  b.className = 'tool';
  b.dataset.t = t[0];
  b.title = `${t[1]} (${t[4].toUpperCase()})`;
  b.innerHTML = svg(t[0]) + `<i>${t[4].toUpperCase()}</i>`;
  b.onclick = () => {
    tool = t[0];
    refresh();
  };
  $('tools').appendChild(b);
});

const LEGEND_GROUPS = [
  [
    ['floor', 'Floor'],
    ['void', 'Void (impassable)'],
    ['bridge', 'Bridge (over void)'],
    ['wall', 'Obstacle (pillar, crates)']
  ],
  [
    ['chest', 'Chest'],
    ['vendor', 'Vendor'],
    ['stairs', 'Stairs (next level)'],
    ['exit', 'Emergency exit (1 per level)'],
    ['enemy', 'Enemy spawn'],
    ['boss', 'Boss']
  ],
  [
    ['door', 'Door (center of edge)'],
    ['lock', 'Locked door (needs key)'],
    ['crack', 'Destructible wall']
  ]
];

$('legend').innerHTML =
  `<header>Legend<button id="lgToggle" title="Show/hide">–</button></header><div class="lgbody">` +
  LEGEND_GROUPS.map(
    group =>
      group
        .map(
          ([k, n]) =>
            `<div class="lg" data-t="${k}">${svg(k)}<span>${n}</span></div>`
        )
        .join('') + '<div class="lgsep"></div>'
  ).join('') +
  `<div class="lg">${svg('line')}<span>Wall</span></div><div class="lg">${svg('dash')}<span>Module boundary</span></div></div>` +
  `<div class="lgfoot">Drag to paint · right-click to erase · Doors: pick a type, click near the center of an outer edge (same type again removes it)</div>`;

document.querySelectorAll('.lg[data-t]').forEach(el => {
  el.onclick = () => {
    tool = el.dataset.t;
    refresh();
  };
});

$('lgToggle').onclick = () => {
  const m = $('legend').classList.toggle('min');
  $('lgToggle').textContent = m ? '+' : '–';
};

// Keyboard shortcuts
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (mode === 'floors') return floorKey(e);

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? $('redo').click() : $('undo').click();
    return;
  }

  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = TOOLS.find(t => t[4] === e.key.toLowerCase());
  if (t) {
    tool = t[0];
    refresh();
  }
});

// Buttons and level metadata
$('undo').onclick = () => {
  if (!undo.length) return;
  redo.push(JSON.stringify(L()));
  restore(undo.pop());
};

$('redo').onclick = () => {
  if (!redo.length) return;
  undo.push(JSON.stringify(L()));
  restore(redo.pop());
};

$('clear').onclick = () => {
  snap();
  const l = L();
  l.cells = {};
  l.objects = {};
  l.doors = [];
  l.doorTypes = {};
  refresh();
};

$('addLv').onclick = () => {
  levels.push(newLevel());
  cur = levels.length - 1;
  undo = [];
  redo = [];
  refresh();
};

$('dupLv').onclick = () => {
  const c = JSON.parse(JSON.stringify(L()));
  c.name += ' copy';
  c.id = uid();
  levels.splice(cur + 1, 0, c);
  cur++;
  refresh();
};

$('delLv').onclick = () => {
  const used = floors.reduce(
    (n, f) => n + f.placed.filter(p => p.rid === L().id).length,
    0
  );
  if (
    used &&
    !confirm(`This room is placed ${used}x in floors. Delete it and remove those placements?`)
  ) {
    return;
  }

  if (levels.length < 2) {
    levels[0] = newLevel();
  } else {
    levels.splice(cur, 1);
    cur = Math.max(0, cur - 1);
  }
  floors.forEach(f => (f.placed = f.placed.filter(p => roomById(p.rid))));
  refresh();
};

$('name').oninput = e => {
  L().name = e.target.value;
  render();
  save();

  const s = $('levels').children[cur];
  if (s) s.lastChild.textContent = e.target.value || 'Untitled';
};

$('note').oninput = e => {
  L().note = e.target.value;
  render();
  save();
};

$('wm').onclick = () => resize(-1, 0);
$('wp').onclick = () => resize(1, 0);
$('hm').onclick = () => resize(0, -1);
$('hp').onclick = () => resize(0, 1);

// Export and import
$('png').onclick = () => {
  const l = L();
  const cs = 32;
  const off = document.createElement('canvas');
  const pad = cs * 0.7;
  const w = (l.mw * P + 1) * cs + pad * 2;
  const h = (l.mh * P + 1) * cs + pad * 2 + 70;

  off.width = w;
  off.height = h;
  const g = off.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  draw(g, l, cs);
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#2a2a28';
  g.font = 'bold 24px sans-serif';
  g.fillText(`${letter(cur)} · ${l.name || 'Untitled'}`, pad, h - 36);
  g.fillStyle = '#666';
  g.font = '18px sans-serif';
  g.fillText(stats(l) + (l.note ? ' · ' + l.note : ''), pad, h - 10);

  const a = document.createElement('a');
  a.download = (l.name || 'level') + '.png';
  a.href = off.toDataURL();
  a.click();
};

$('saveJson').onclick = () => {
  const a = document.createElement('a');
  a.download = 'levels.json';
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ levels, cur, floors, curFloor }, null, 1)], {
      type: 'application/json'
    })
  );
  a.click();
};

$('loadJson').onclick = () => $('file').click();
$('file').onchange = e => {
  const f = e.target.files[0];
  if (!f) return;

  const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result);
      if (d.levels && d.levels.length) {
        levels = d.levels;
        levels.forEach(normalizeLevel);
        ensureIds();
        cur = 0;
        undo = [];
        redo = [];
        floors = (d.floors || []).map(normalizeFloor);
        if (!floors.length) floors = [newFloor('Floor 1')];
        curFloor = 0;
        fsel = -1;
        fundoS = [];
        fredoS = [];
        setMode(mode);
      }
    } catch (x) {
      alert('Invalid JSON');
    }
  };

  r.readAsText(f);
  e.target.value = '';
};

// ---------------------------------------------------------------------------
// Floors: place rooms (levels) on a grid, one grid cell = one module
// ---------------------------------------------------------------------------
let floors = [];
let curFloor = 0;
let fundoS = [];
let fredoS = [];
let fsel = -1;
let fdrag = null;
let ghostEl = null;
let showConn = true;
let fz = null; // manual cell size, null = auto fit
let FC = 56; // current cell size in px
let flashT = 0;
const FPAD = 28;
const SIDE90 = { n: 'e', e: 's', s: 'w', w: 'n' };
const OPP = { n: 's', s: 'n', w: 'e', e: 'w' };
const fcv = $('fcv');
const fctx = fcv.getContext('2d');

const newFloor = n => ({ name: n || '', note: '', gw: 10, gh: 10, placed: [] });
const F = () => floors[curFloor];
const roomById = id => levels.find(l => l.id === id);
const roomIndex = id => levels.findIndex(l => l.id === id);

function normalizeFloor(f) {
  f.name ||= '';
  f.note ||= '';
  f.gw = clamp(+f.gw || 10, 4, 20);
  f.gh = clamp(+f.gh || 10, 4, 20);
  f.placed = (f.placed || [])
    .filter(p => roomById(p.rid))
    .map(p => {
      const o = {
        rid: p.rid,
        x: p.x | 0,
        y: p.y | 0,
        rot: (((p.rot | 0) % 4) + 4) % 4
      };
      if (p.entry) o.entry = true;
      return o;
    });
  return f;
}

// Rotates a room 90 degrees clockwise (tiles, objects, modules and doors).
function rot90(l) {
  const nw = l.mh;
  const nh = l.mw;
  const T = l.mh * M;
  const mods = new Array(nw * nh).fill(false);

  for (let my = 0; my < l.mh; my++) {
    for (let mx = 0; mx < l.mw; mx++) {
      mods[mx * nw + (l.mh - 1 - my)] = !!l.mods[my * l.mw + mx];
    }
  }

  const tiles = o => {
    const r = {};
    for (const k in o) {
      const [x, y] = k.split(',').map(Number);
      r[T - 1 - y + ',' + x] = o[k];
    }
    return r;
  };
  const dk = d => {
    const [mx, my, s] = d.split(',');
    return l.mh - 1 - Number(my) + ',' + mx + ',' + SIDE90[s];
  };

  const doorTypes = {};
  for (const d in l.doorTypes || {}) doorTypes[dk(d)] = l.doorTypes[d];

  return {
    mw: nw,
    mh: nh,
    mods,
    cells: tiles(l.cells),
    objects: tiles(l.objects),
    doors: l.doors.map(dk),
    doorTypes
  };
}

const rotCache = new Map();
function rotInfo(l, rot) {
  const sig = JSON.stringify([
    l.mw,
    l.mh,
    l.mods,
    l.cells,
    l.objects,
    l.doors,
    l.doorTypes
  ]);
  const key = l.id + '|' + rot;
  const hit = rotCache.get(key);
  if (hit && hit.sig === sig) return hit;

  let rl = l;
  for (let i = 0; i < rot; i++) rl = rot90(rl);
  const cells = [];
  rl.mods.forEach((a, i) => a && cells.push([i % rl.mw, Math.floor(i / rl.mw)]));
  const info = { sig, rl, cells, w: rl.mw, h: rl.mh };
  rotCache.set(key, info);
  return info;
}

const bmpCache = new Map();
function roomBitmap(l, rot, cs, skipDoors) {
  const info = rotInfo(l, rot);
  const key = l.id + '|' + rot + '|' + cs.toFixed(2);
  const custom = skipDoors && skipDoors.size > 0;
  const hit = custom ? null : bmpCache.get(key);
  if (hit && hit.sig === info.sig) return hit;

  const bp = Math.ceil(cs * 1.6);
  const c = document.createElement('canvas');
  c.width = Math.ceil((info.w * P + 1) * cs + bp * 2);
  c.height = Math.ceil((info.h * P + 1) * cs + bp * 2);
  draw(c.getContext('2d'), info.rl, cs, { pad: bp, skipDoors: custom ? skipDoors : undefined });

  const e = { c, bp, sig: info.sig };
  if (custom) return e; // one-off bitmap (export), not cached
  if (bmpCache.size > 150) bmpCache.clear();
  bmpCache.set(key, e);
  return e;
}

const placedCells = p =>
  rotInfo(roomById(p.rid), p.rot).cells.map(c => [p.x + c[0], p.y + c[1]]);

function fits(f, cells, ignore) {
  const occ = new Set();
  f.placed.forEach((p, i) => {
    if (i !== ignore) placedCells(p).forEach(c => occ.add(c[0] + ',' + c[1]));
  });
  return (
    cells.length > 0 &&
    cells.every(
      c =>
        c[0] >= 0 &&
        c[1] >= 0 &&
        c[0] < f.gw &&
        c[1] < f.gh &&
        !occ.has(c[0] + ',' + c[1])
    )
  );
}

// Drops placements whose room was deleted or no longer fits (room edited).
function repairFloor(f) {
  const kept = [];
  const occ = new Set();
  let dropped = 0;

  f.placed.forEach(p => {
    const l = roomById(p.rid);
    const cells = l ? placedCells(p) : [];
    const ok =
      cells.length &&
      cells.every(
        c =>
          c[0] >= 0 &&
          c[1] >= 0 &&
          c[0] < f.gw &&
          c[1] < f.gh &&
          !occ.has(c.join(','))
      );
    if (ok) {
      cells.forEach(c => occ.add(c.join(',')));
      kept.push(p);
    } else dropped++;
  });

  f.placed = kept;
  return dropped;
}

// Checks every door that faces outward: lined up / against a wall / leads nowhere.
function connections(f) {
  const occ = new Map();
  const dset = new Set();
  const doors = [];

  f.placed.forEach((p, i) =>
    placedCells(p).forEach(c => occ.set(c[0] + ',' + c[1], i))
  );

  f.placed.forEach((p, i) => {
    const rl = rotInfo(roomById(p.rid), p.rot).rl;
    rl.doors.forEach(d => {
      const [mx, my, s] = d.split(',');
      if (!act(rl, +mx, +my)) return;
      if (act(rl, +mx + DIRS[s][0], +my + DIRS[s][1])) return;
      const wx = p.x + +mx;
      const wy = p.y + +my;
      doors.push({ i, wx, wy, s, key: d });
      dset.add(wx + ',' + wy + ',' + s);
    });
  });

  const seen = new Set();
  const list = [];
  doors.forEach(d => {
    const [dx, dy] = DIRS[d.s];
    const nx = d.wx + dx;
    const ny = d.wy + dy;
    // Middle of the shared wall tile, centred on the 2-tile door.
    const mid = (1 + M / 2) / P;
    const x = dx > 0 ? d.wx + 1 + 0.5 / P : dx < 0 ? d.wx + 0.5 / P : d.wx + mid;
    const y = dy > 0 ? d.wy + 1 + 0.5 / P : dy < 0 ? d.wy + 0.5 / P : d.wy + mid;
    const other = occ.get(nx + ',' + ny);

    let kind = 'open';
    if (other !== undefined && other !== d.i) {
      kind = dset.has(nx + ',' + ny + ',' + OPP[d.s]) ? 'ok' : 'wall';
    }
    if (kind === 'ok') {
      const key = x + ',' + y;
      if (seen.has(key)) return;
      seen.add(key);
    }
    list.push({ x, y, kind, room: d.i, key: d.key });
  });
  return list;
}

function roomCounts(l) {
  const c = { mods: 0, en: 0, boss: 0, chest: 0, vendor: 0, stairs: 0, exit: 0 };
  l.mods.forEach(a => a && c.mods++);
  const live = k => {
    const [x, y] = k.split(',').map(Number);
    return act(l, Math.floor(x / M), Math.floor(y / M));
  };
  for (const k in l.objects) {
    if (!live(k)) continue;
    const t = l.objects[k];
    if (t === 'e') c.en++;
    else if (t === 'B') c.boss++;
    else if (t === 'c') c.chest++;
    else if (t === 's') c.vendor++;
    else if (t === 'x') c.exit++;
  }
  for (const k in l.cells) {
    if (live(k) && l.cells[k] === 't') c.stairs++;
  }
  return c;
}

function floorSummary(f) {
  const s = { rooms: 0, mods: 0, en: 0, boss: 0, chest: 0, vendor: 0, stairs: 0, exit: 0 };
  f.placed.forEach(p => {
    const c = roomCounts(roomById(p.rid));
    s.rooms++;
    for (const k in c) s[k] += c[k];
  });
  s.entry = f.placed.some(p => p.entry);
  return s;
}

const summaryText = s =>
  `${s.rooms} ${s.rooms === 1 ? 'room' : 'rooms'} · ${s.mods} modules · entry ${
    s.entry ? '✓' : '✗'
  } · stairs ${s.stairs ? '✓' : '✗'} · exit ${s.exit ? '✓' : '–'}${
    s.boss ? ' · boss' : ''
  } · ${s.chest} chests · ${s.vendor} vendors · ${s.en} enemies`;

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function tag(g, x, y, text, fs, bg) {
  g.font = `600 ${fs}px sans-serif`;
  const w = g.measureText(text).width + fs * 0.9;
  const h = fs * 1.5;
  g.fillStyle = bg;
  rr(g, x, y, w, h, h / 3);
  g.fill();
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x + w / 2, y + h / 2 + 0.5);
  return w;
}

// o: { pad, sel, skip, ghost, conn, hideDoors, connKinds }
// hideDoors: don't draw the door art (export shows connection dots instead); connKinds: only draw dots of these kinds
function drawFloor(g, f, fc, o = {}) {
  const pad = o.pad ?? FPAD;
  const cs = fc / P; // one floor-grid cell = one module pitch (12 floor tiles + 1 wall tile)
  const gw = f.gw * fc;
  const gh = f.gh * fc;

  g.save();
  g.translate(pad, pad);

  g.fillStyle = '#faf8f3';
  g.fillRect(0, 0, gw, gh);
  g.strokeStyle = '#e1ddd2';
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i <= f.gw; i++) {
    g.moveTo(i * fc + 0.5, 0);
    g.lineTo(i * fc + 0.5, gh);
  }
  for (let j = 0; j <= f.gh; j++) {
    g.moveTo(0, j * fc + 0.5);
    g.lineTo(gw, j * fc + 0.5);
  }
  g.stroke();

  // Coordinates
  g.fillStyle = '#8f8b80';
  g.font = `${Math.round(clamp(fc * 0.22, 10, 14))}px sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < f.gw; i++) g.fillText(i, i * fc + fc / 2, -pad / 2);
  for (let j = 0; j < f.gh; j++) g.fillText(j, -pad / 2, j * fc + fc / 2);

  // Rooms
  f.placed.forEach((p, i) => {
    if (o.skip === i) return;
    const l = roomById(p.rid);
    if (!l) return;
    const b = roomBitmap(l, p.rot, cs, o.hideDoors ? new Set(rotInfo(l, p.rot).rl.doors) : undefined);
    g.drawImage(b.c, p.x * fc - b.bp, p.y * fc - b.bp);
  });

  // Room tags
  const fs = Math.round(clamp(fc * 0.2, 9, 14));
  f.placed.forEach((p, i) => {
    if (o.skip === i) return;
    const c0 = placedCells(p)[0];
    if (!c0) return;
    const w = tag(g, c0[0] * fc + 4, c0[1] * fc + 4, letter(roomIndex(p.rid)), fs, '#2a2a28');
    if (p.entry) tag(g, c0[0] * fc + 7 + w, c0[1] * fc + 4, 'IN', fs, '#2f9e5b');
  });

  // Door connections
  if (o.conn) {
    const r = Math.max(4, fc * 0.085);
    const colors = { ok: '#2fae62', wall: '#dc4444', open: '#f0a020' };
    g.lineWidth = 2;
    g.strokeStyle = '#fff';
    connections(f).forEach(c => {
      if (o.connKinds && !o.connKinds.has(c.kind)) return;
      g.fillStyle = colors[c.kind];
      g.beginPath();
      g.arc(c.x * fc, c.y * fc, r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    });
  }

  // Selection outline
  if (o.sel >= 0 && f.placed[o.sel] && o.skip !== o.sel) {
    const cells = placedCells(f.placed[o.sel]);
    const set = new Set(cells.map(c => c.join(',')));
    g.strokeStyle = '#d95f35';
    g.lineWidth = 3;
    g.lineCap = 'square';
    g.beginPath();
    cells.forEach(([x, y]) => {
      const X = x * fc;
      const Y = y * fc;
      if (!set.has(x + ',' + (y - 1))) {
        g.moveTo(X, Y);
        g.lineTo(X + fc, Y);
      }
      if (!set.has(x + ',' + (y + 1))) {
        g.moveTo(X, Y + fc);
        g.lineTo(X + fc, Y + fc);
      }
      if (!set.has(x - 1 + ',' + y)) {
        g.moveTo(X, Y);
        g.lineTo(X, Y + fc);
      }
      if (!set.has(x + 1 + ',' + y)) {
        g.moveTo(X + fc, Y);
        g.lineTo(X + fc, Y + fc);
      }
    });
    g.stroke();
  }

  // Drag ghost
  if (o.ghost) {
    const gh = o.ghost;
    const l = roomById(gh.rid);
    const b = roomBitmap(l, gh.rot, cs);
    g.globalAlpha = 0.8;
    g.drawImage(b.c, gh.x * fc - b.bp, gh.y * fc - b.bp);
    g.globalAlpha = 1;
    g.fillStyle = gh.valid ? 'rgba(47,158,91,.28)' : 'rgba(220,68,68,.35)';
    rotInfo(l, gh.rot).cells.forEach(c =>
      g.fillRect((gh.x + c[0]) * fc, (gh.y + c[1]) * fc, fc, fc)
    );
  }

  g.restore();
}

function fitF() {
  if (fz) {
    FC = fz;
    return;
  }
  const f = F();
  const st = $('fstage');
  const aw = st.clientWidth - 60 - FPAD * 2;
  const ah = st.clientHeight - 150 - FPAD * 2;
  FC = clamp(Math.floor(Math.min(aw / f.gw, ah / f.gh)), 24, 110);
}

function renderF() {
  if (mode !== 'floors') return;
  const f = F();
  fitF();
  fcv.width = f.gw * FC + FPAD * 2;
  fcv.height = f.gh * FC + FPAD * 2;

  let ghost = null;
  let skip = -1;
  if (fdrag && fdrag.cell) {
    const x = fdrag.cell[0] - fdrag.grab[0];
    const y = fdrag.cell[1] - fdrag.grab[1];
    const cells = rotInfo(roomById(fdrag.rid), fdrag.rot).cells.map(c => [
      x + c[0],
      y + c[1]
    ]);
    ghost = { rid: fdrag.rid, rot: fdrag.rot, x, y, valid: fits(f, cells, fdrag.idx) };
    if (fdrag.src === 'placed') skip = fdrag.idx;
  }

  drawFloor(fctx, f, FC, { sel: fsel, skip, ghost, conn: showConn });

  const bad = connections(f).filter(c => c.kind !== 'ok').length;
  $('finfo').textContent =
    summaryText(floorSummary(f)) + (bad ? ` · ⚠ ${bad} unlinked doors` : '');
  $('fzoom').value = FC;
}

function flashF(msg) {
  $('finfo').textContent = msg;
  clearTimeout(flashT);
  flashT = setTimeout(renderF, 1800);
}

function thumb(c, l) {
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  if (!rotInfo(l, 0).cells.length) return;
  const b = roomBitmap(l, 0, 8);
  const k = Math.min(c.width / b.c.width, c.height / b.c.height);
  const w = b.c.width * k;
  const h = b.c.height * k;
  g.imageSmoothingQuality = 'high';
  g.drawImage(b.c, (c.width - w) / 2, (c.height - h) / 2, w, h);
}

function renderPalette() {
  const box = $('palette');
  box.innerHTML = '';
  const f = F();

  levels.forEach((l, i) => {
    const d = document.createElement('div');
    d.className = 'pal';
    d.title = 'Drag onto the grid';

    const c = document.createElement('canvas');
    c.width = c.height = 112;
    thumb(c, l);

    const t = document.createElement('div');
    t.className = 'pt';
    t.innerHTML = '<b></b><small></small>';
    const cc = roomCounts(l);
    const n = f.placed.filter(p => p.rid === l.id).length;
    t.firstChild.textContent = `${letter(i)} · ${l.name || 'Untitled'}`;
    t.lastChild.textContent = `${cc.mods} ${
      cc.mods === 1 ? 'module' : 'modules'
    } · ${cc.en} enemies${n ? ` · ×${n} placed` : ''}`;

    d.append(c, t);
    d.onpointerdown = e => {
      if (e.button !== 0) return;
      e.preventDefault();
      startPaletteDrag(e, l.id, c);
    };
    box.appendChild(d);
  });
}

function refreshF() {
  const f = F();

  const list = $('floors');
  list.innerHTML = '';
  floors.forEach((v, i) => {
    const d = document.createElement('div');
    d.className = 'lv' + (i === curFloor ? ' on' : '');
    const b = document.createElement('b');
    b.textContent = i + 1;
    const s = document.createElement('span');
    s.textContent = v.name || 'Untitled';
    d.append(b, s);
    d.onclick = () => {
      curFloor = i;
      fsel = -1;
      fundoS = [];
      fredoS = [];
      refreshF();
    };
    list.appendChild(d);
  });

  $('fname').value = f.name;
  $('fnote').value = f.note;
  $('fwv').textContent = f.gw;
  $('fhv').textContent = f.gh;
  $('fconn').classList.toggle('on', showConn);

  renderPalette();
  renderF();
  save();
}

// ---- Undo / redo ----
function fsnap() {
  fundoS.push(JSON.stringify(F()));
  if (fundoS.length > 100) fundoS.shift();
  fredoS = [];
}

function frestore(s) {
  floors[curFloor] = JSON.parse(s);
  fsel = -1;
  refreshF();
}

$('fundo').onclick = () => {
  if (!fundoS.length) return;
  fredoS.push(JSON.stringify(F()));
  frestore(fundoS.pop());
};

$('fredo').onclick = () => {
  if (!fredoS.length) return;
  fundoS.push(JSON.stringify(F()));
  frestore(fredoS.pop());
};

// ---- Floor list and settings ----
$('addFl').onclick = () => {
  floors.push(newFloor('Floor ' + (floors.length + 1)));
  curFloor = floors.length - 1;
  fsel = -1;
  fundoS = [];
  fredoS = [];
  refreshF();
};

$('dupFl').onclick = () => {
  const c = JSON.parse(JSON.stringify(F()));
  c.name += ' copy';
  floors.splice(curFloor + 1, 0, c);
  curFloor++;
  fsel = -1;
  fundoS = [];
  fredoS = [];
  refreshF();
};

$('delFl').onclick = () => {
  if (floors.length < 2) floors[0] = newFloor('Floor 1');
  else {
    floors.splice(curFloor, 1);
    curFloor = Math.max(0, curFloor - 1);
  }
  fsel = -1;
  fundoS = [];
  fredoS = [];
  refreshF();
};

$('fname').oninput = e => {
  F().name = e.target.value;
  save();
};
$('fname').onchange = refreshF;
$('fnote').oninput = e => {
  F().note = e.target.value;
  save();
};

function resizeF(dw, dh) {
  const f = F();
  const gw = clamp(f.gw + dw, 4, 20);
  const gh = clamp(f.gh + dh, 4, 20);
  if (gw === f.gw && gh === f.gh) return;
  const inside = f.placed.every(p =>
    placedCells(p).every(c => c[0] < gw && c[1] < gh)
  );
  if (!inside) {
    flashF('Move the rooms inside first, they would fall off the grid');
    return;
  }
  fsnap();
  f.gw = gw;
  f.gh = gh;
  refreshF();
}

$('fwm').onclick = () => resizeF(-1, 0);
$('fwp').onclick = () => resizeF(1, 0);
$('fhm').onclick = () => resizeF(0, -1);
$('fhp').onclick = () => resizeF(0, 1);
$('fzoom').oninput = e => {
  fz = +e.target.value;
  renderF();
};
$('ffit').onclick = () => {
  fz = null;
  renderF();
};

// ---- Toolbar actions ----
function rotateSel() {
  const f = F();
  if (fsel < 0) return;
  const p = f.placed[fsel];
  const l = roomById(p.rid);
  const nr = (p.rot + 1) % 4;
  const oi = rotInfo(l, p.rot);
  const ni = rotInfo(l, nr);
  const tries = [
    [p.x + Math.floor((oi.w - ni.w) / 2), p.y + Math.floor((oi.h - ni.h) / 2)],
    [p.x, p.y]
  ];

  for (const [x, y] of tries) {
    const cells = ni.cells.map(c => [x + c[0], y + c[1]]);
    if (fits(f, cells, fsel)) {
      fsnap();
      p.rot = nr;
      p.x = x;
      p.y = y;
      refreshF();
      return;
    }
  }
  flashF('No space to rotate here');
}

function toggleEntry() {
  if (fsel < 0) return;
  const f = F();
  const p = f.placed[fsel];
  const on = !p.entry;
  fsnap();
  f.placed.forEach(q => delete q.entry);
  if (on) p.entry = true;
  refreshF();
}

function removePlaced(i) {
  if (i < 0) return;
  fsnap();
  F().placed.splice(i, 1);
  fsel = -1;
  refreshF();
}

$('frot').onclick = rotateSel;
$('fentry').onclick = toggleEntry;
$('fdel').onclick = () => removePlaced(fsel);
$('fclear').onclick = () => {
  if (!F().placed.length) return;
  fsnap();
  F().placed = [];
  fsel = -1;
  refreshF();
};
$('fconn').onclick = () => {
  showConn = !showConn;
  $('fconn').classList.toggle('on', showConn);
  renderF();
};

// ---- Drag and drop ----
function dragCell(e) {
  const r = fcv.getBoundingClientRect();
  if (
    e.clientX < r.left ||
    e.clientX >= r.right ||
    e.clientY < r.top ||
    e.clientY >= r.bottom
  ) {
    return null;
  }
  const k = fcv.width / r.width;
  const px = (e.clientX - r.left) * k - FPAD;
  const py = (e.clientY - r.top) * k - FPAD;
  return [Math.floor(px / FC), Math.floor(py / FC)];
}

function findPlaced(f, cx, cy) {
  for (let i = f.placed.length - 1; i >= 0; i--) {
    if (placedCells(f.placed[i]).some(c => c[0] === cx && c[1] === cy)) return i;
  }
  return -1;
}

function addDragListeners() {
  addEventListener('pointermove', onDragMove);
  addEventListener('pointerup', onDragEnd);
  addEventListener('pointercancel', cancelDrag);
}

function endDragUI() {
  removeEventListener('pointermove', onDragMove);
  removeEventListener('pointerup', onDragEnd);
  removeEventListener('pointercancel', cancelDrag);
  if (ghostEl) {
    ghostEl.remove();
    ghostEl = null;
  }
}

function cancelDrag() {
  fdrag = null;
  endDragUI();
  renderF();
}

function startPaletteDrag(e, rid, src) {
  const info = rotInfo(roomById(rid), 0);
  if (!info.cells.length) return;

  fdrag = { src: 'pal', rid, rot: 0, idx: -1, grab: info.cells[0], cell: null };
  fsel = -1;

  ghostEl = document.createElement('img');
  ghostEl.className = 'dragghost';
  ghostEl.src = src.toDataURL();
  ghostEl.style.left = e.clientX + 'px';
  ghostEl.style.top = e.clientY + 'px';
  document.body.appendChild(ghostEl);
  addDragListeners();
}

function onDragMove(e) {
  if (!fdrag) return;
  fdrag.cell = dragCell(e);
  if (ghostEl) {
    ghostEl.style.left = e.clientX + 'px';
    ghostEl.style.top = e.clientY + 'px';
    ghostEl.style.display = fdrag.cell ? 'none' : 'block';
  }
  renderF();
}

function onDragEnd(e) {
  const d = fdrag;
  fdrag = null;
  endDragUI();
  if (!d) return;

  const cell = dragCell(e);
  if (!cell) {
    renderF();
    return;
  }

  const f = F();
  const x = cell[0] - d.grab[0];
  const y = cell[1] - d.grab[1];
  const cells = rotInfo(roomById(d.rid), d.rot).cells.map(c => [x + c[0], y + c[1]]);

  if (!fits(f, cells, d.idx)) {
    flashF("It doesn't fit there");
    return;
  }

  if (d.src === 'pal') {
    fsnap();
    f.placed.push({ rid: d.rid, x, y, rot: d.rot });
    fsel = f.placed.length - 1;
  } else {
    const p = f.placed[d.idx];
    if (p.x !== x || p.y !== y || p.rot !== d.rot) {
      fsnap();
      p.x = x;
      p.y = y;
      p.rot = d.rot;
    }
    fsel = d.idx;
  }
  refreshF();
}

function rotateDrag() {
  const d = fdrag;
  d.rot = (d.rot + 1) % 4;
  d.grab = rotInfo(roomById(d.rid), d.rot).cells[0];
  renderF();
}

fcv.addEventListener('contextmenu', e => e.preventDefault());

fcv.addEventListener('pointerdown', e => {
  e.preventDefault();
  const f = F();
  const cell = dragCell(e);
  const idx = cell ? findPlaced(f, cell[0], cell[1]) : -1;

  if (e.button === 2) {
    removePlaced(idx);
    return;
  }
  if (idx < 0) {
    fsel = -1;
    renderF();
    return;
  }

  const p = f.placed[idx];
  fsel = idx;
  fdrag = {
    src: 'placed',
    rid: p.rid,
    rot: p.rot,
    idx,
    grab: [cell[0] - p.x, cell[1] - p.y],
    cell
  };
  addDragListeners();
  renderF();
});

fcv.addEventListener('pointermove', e => {
  if (fdrag) return;
  const cell = dragCell(e);
  fcv.style.cursor =
    cell && findPlaced(F(), cell[0], cell[1]) >= 0 ? 'grab' : 'default';
});

function floorKey(e) {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') {
    e.preventDefault();
    (e.shiftKey ? $('fredo') : $('fundo')).click();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  if (k === 'r') {
    fdrag ? rotateDrag() : rotateSel();
  } else if (k === 'e') {
    toggleEntry();
  } else if (k === 'delete' || k === 'backspace') {
    removePlaced(fsel);
  } else if (k === 'escape') {
    if (fdrag) cancelDrag();
    else {
      fsel = -1;
      renderF();
    }
  }
}

// ---- Export ----
$('fpng').onclick = () => {
  const f = F();
  const fc = 104;
  const pad = 36;
  const W = f.gw * fc + pad * 2;
  const font = 'system-ui, sans-serif';

  const stats = [
    `${f.gw}×${f.gh} grid`,
    ...summaryText(floorSummary(f)).split(' · '),
    f.note
  ].filter(Boolean);
  const used = [...new Set(f.placed.map(p => p.rid))]
    .map(id => ({ i: roomIndex(id), l: roomById(id) }))
    .sort((a, b) => a.i - b.i)
    .map(o => `${letter(o.i)} ${o.l.name || 'Untitled'}`);

  // Wrap the footer text so long room lists stay readable.
  const m = document.createElement('canvas').getContext('2d');
  m.font = `16px ${font}`;
  const wrap = items => {
    const lines = [];
    let line = '';
    items.forEach(t => {
      const next = line ? line + ' · ' + t : t;
      if (line && m.measureText(next).width > W - pad * 2) {
        lines.push(line);
        line = t;
      } else line = next;
    });
    if (line) lines.push(line);
    return lines;
  };
  const statLines = wrap(stats);
  const roomLines = wrap(used);
  const foot = 52 + (statLines.length + roomLines.length) * 22 + 16;

  // Lay everything out in logical units, then scale up so the PNG is at least MIN_EXPORT px on both sides.
  const MIN_EXPORT = 2000;
  const H = f.gh * fc + pad * 2 + foot;
  const scale = Math.max(1, MIN_EXPORT / W, MIN_EXPORT / H);

  const c = document.createElement('canvas');
  c.width = Math.ceil(W * scale);
  c.height = Math.ceil(H * scale);
  const g = c.getContext('2d');
  g.scale(c.width / W, c.height / H);

  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  // Export shows connection dots instead of the door art; unlinked ones are optional.
  const kinds = new Set($('fhideDead').checked ? ['ok'] : ['ok', 'wall', 'open']);
  drawFloor(g, f, fc, { pad, sel: -1, conn: true, hideDoors: true, connKinds: kinds });

  const y0 = f.gh * fc + pad * 2;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#242422';
  g.font = `700 26px ${font}`;
  g.fillText(f.name || 'Floor ' + (curFloor + 1), pad, y0 + 6);

  g.fillStyle = '#77756e';
  g.font = `16px ${font}`;
  let y = y0 + 36;
  statLines.forEach(t => {
    g.fillText(t, pad, y);
    y += 22;
  });
  g.fillStyle = '#242422';
  roomLines.forEach(t => {
    g.fillText(t, pad, y);
    y += 22;
  });

  const a = document.createElement('a');
  a.download = (f.name || 'floor-' + (curFloor + 1)).replace(/\s+/g, '-') + '.png';
  a.href = c.toDataURL('image/png');
  a.click();
};

// ---- Tabs ----
function setMode(m) {
  mode = m;
  $('tabRooms').classList.toggle('on', m === 'rooms');
  $('tabFloors').classList.toggle('on', m === 'floors');
  $('roomSide').hidden = m !== 'rooms';
  $('floorSide').hidden = m !== 'floors';
  $('stage').hidden = m !== 'rooms';
  $('fstage').hidden = m !== 'floors';

  if (m === 'rooms') {
    refresh();
    return;
  }

  let dropped = 0;
  floors.forEach(f => (dropped += repairFloor(f)));
  fsel = -1;
  refreshF();
  if (dropped) {
    flashF(`${dropped} placement(s) removed: their room was deleted or edited`);
  }
}

$('tabRooms').onclick = () => setMode('rooms');
$('tabFloors').onclick = () => setMode('floors');
$('fSaveJson').onclick = $('saveJson').onclick;
$('fLoadJson').onclick = $('loadJson').onclick;

load();
setMode(mode);