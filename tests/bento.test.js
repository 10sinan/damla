// gjs -m tests/bento.test.js — bento grid: tile placement and the islands' layouts
import {CENTER_LAYOUT, placeTiles, QS_LAYOUT, STATS_LAYOUT} from '../damla@10sinan.github.io/lib/bento.js';

let fails = 0;
const eq = (a, b, m) => {
    const sa = JSON.stringify(a), sb = JSON.stringify(b);
    if (sa !== sb) {
        fails++;
        print(`FAIL ${m}: ${sa} !== ${sb}`);
    }
};
const at = cells => Object.fromEntries(cells.map(c => [c.id, [c.col, c.row, c.w, c.h]]));

// dense first-fit, in order, like CSS grid-auto-flow: dense
const L = {cols: 4, tiles: [
    {id: 'big', w: 2, h: 2}, {id: 'a'}, {id: 'b'}, {id: 'c'}, {id: 'd'},
    {id: 'wide', w: 2}, {id: 'e'}, {id: 'f'}, {id: 'full', w: 4},
]};
const all = L.tiles.map(t => t.id);
eq(at(placeTiles(L, all)), {
    big: [0, 0, 2, 2], a: [2, 0, 1, 1], b: [3, 0, 1, 1], c: [2, 1, 1, 1], d: [3, 1, 1, 1],
    wide: [0, 2, 2, 1], e: [2, 2, 1, 1], f: [3, 2, 1, 1], full: [0, 3, 4, 1],
}, 'all present: the designed layout');

// a missing tile leaves no hole: the next one that fits moves up
eq(at(placeTiles(L, all.filter(id => id !== 'd'))), {
    big: [0, 0, 2, 2], a: [2, 0, 1, 1], b: [3, 0, 1, 1], c: [2, 1, 1, 1],
    wide: [0, 2, 2, 1], e: [3, 1, 1, 1], f: [2, 2, 2, 1], full: [0, 3, 4, 1],
}, 'missing small tile: the hole is filled');

// a missing big tile: everything moves up, no empty rows
eq(at(placeTiles(L, ['a', 'b', 'full'])), {a: [0, 0, 1, 1], b: [1, 0, 3, 1], full: [0, 1, 4, 1]},
    'missing big tile: rows close up');
eq(placeTiles(L, []), [], 'nothing present: no cells');
eq(at(placeTiles(L, ['f'])), {f: [0, 0, 4, 1]}, 'one tile: the whole row');
eq(at(placeTiles(L, ['x', 'a'])), {a: [0, 0, 4, 1]}, 'unknown ids ignored');
eq(placeTiles(L, ['f', 'a']).map(c => c.id), ['a', 'f'], 'layout order, not the order of the ids');
// too wide for the grid: clamped to the width
eq(at(placeTiles({cols: 2, tiles: [{id: 'w', w: 4}]}, ['w'])), {w: [0, 0, 2, 1]}, 'wider than the grid: clamped');

// the left island's design: no overlap, nothing outside, every stats module has a place
const overlap = cells => {
    const seen = new Set();
    for (const c of cells) {
        for (let x = c.col; x < c.col + c.w; x++) {
            for (let y = c.row; y < c.row + c.h; y++) {
                const k = `${x},${y}`;
                if (seen.has(k) || x >= STATS_LAYOUT.cols)
                    return k;
                seen.add(k);
            }
        }
    }
    return null;
};
const statsIds = STATS_LAYOUT.tiles.map(t => t.id);
eq(statsIds, ['cpu', 'ram', 'temp', 'net', 'gpu', 'procs', 'battery', 'disk', 'workspaces'], 'left island tiles');
eq(overlap(placeTiles(STATS_LAYOUT, statsIds)), null, 'left island: no overlap');
eq(at(placeTiles(STATS_LAYOUT, statsIds)), {
    cpu: [0, 0, 2, 2], ram: [2, 0, 1, 1], temp: [3, 0, 1, 1], net: [2, 1, 1, 1], gpu: [3, 1, 1, 1],
    procs: [0, 2, 2, 1], battery: [2, 2, 1, 1], disk: [3, 2, 1, 1], workspaces: [0, 3, 4, 1],
}, 'left island: L2');
// empty cells at the end of a row: the last tile there widens to the edge
eq(at(placeTiles(STATS_LAYOUT, statsIds.filter(id => id !== 'gpu' && id !== 'battery'))), {
    cpu: [0, 0, 2, 2], ram: [2, 0, 1, 1], temp: [3, 0, 1, 1], net: [2, 1, 1, 1], procs: [0, 2, 4, 1],
    disk: [3, 1, 1, 1], workspaces: [0, 3, 4, 1],
}, 'left island without gpu/battery: processes widen, no hole');
eq(at(placeTiles(L, ['a', 'b'])), {a: [0, 0, 1, 1], b: [1, 0, 3, 1]}, 'last tile of a row widens');
eq(at(placeTiles(L, ['big', 'a'])), {big: [0, 0, 2, 2], a: [2, 0, 2, 2]}, 'widens, then grows down beside a tall tile');
// empty cells under a tile (next to a taller one): the tile above grows down
eq(at(placeTiles(STATS_LAYOUT, ['procs', 'cpu', 'workspaces'])), {
    cpu: [0, 0, 2, 2], procs: [2, 0, 2, 2], workspaces: [0, 2, 4, 1],
}, 'left island with cpu, procs, workspaces: processes grow down, no hole');
eq(at(placeTiles(L, ['big', 'a', 'b'])), {big: [0, 0, 2, 2], a: [2, 0, 1, 2], b: [3, 0, 1, 2]},
    'tiles next to a tall one grow down');
// a desktop without battery or GPU still has no hole in the first rows
eq(overlap(placeTiles(STATS_LAYOUT, statsIds.filter(id => id !== 'gpu' && id !== 'battery'))), null,
    'left island without gpu/battery: no overlap');

// right island (design R5): Wi-Fi / Bluetooth wide, volume + brightness tall, chips on the left,
// battery / actions / clipboard wide on the right
const qsIds = QS_LAYOUT.tiles.map(t => t.id);
eq(qsIds, ['wifi', 'volume', 'brightness', 'bt', 'dark', 'night', 'battery', 'dnd', 'power', 'actions',
    'awake', 'airplane', 'clipboard'], 'right island tiles');
eq(overlap(placeTiles(QS_LAYOUT, qsIds)), null, 'right island: no overlap');
eq(at(placeTiles(QS_LAYOUT, qsIds)), {
    wifi: [0, 0, 2, 1], volume: [2, 0, 1, 2], brightness: [3, 0, 1, 2], bt: [0, 1, 2, 1],
    dark: [0, 2, 1, 1], night: [1, 2, 1, 1], battery: [2, 2, 2, 1], dnd: [0, 3, 1, 1], power: [1, 3, 1, 1],
    actions: [2, 3, 2, 1], awake: [0, 4, 1, 1], airplane: [1, 4, 1, 1], clipboard: [2, 4, 2, 1],
}, 'right island: R5');
// a desktop: no backlight, no battery -> dark / night move up beside the volume, no hole
eq(at(placeTiles(QS_LAYOUT, qsIds.filter(id => !['brightness', 'battery', 'airplane', 'clipboard'].includes(id)))), {
    wifi: [0, 0, 2, 1], volume: [2, 0, 1, 2], bt: [0, 1, 2, 1], dark: [3, 0, 1, 1], night: [3, 1, 1, 1],
    dnd: [0, 2, 1, 1], power: [1, 2, 1, 1], actions: [2, 2, 2, 1], awake: [0, 3, 4, 1],
}, 'right island on a desktop: no hole');

// centre island (design C11): clock column on the left, music / week / latest notification
// on the right, the Claude strip across the bottom; pages cover the right column (D2)
const cIds = CENTER_LAYOUT.tiles.map(t => t.id);
eq(cIds, ['clock', 'music', 'calendar', 'notifications', 'claude'], 'centre island tiles');
eq(at(placeTiles(CENTER_LAYOUT, cIds)), {
    clock: [0, 0, 1, 3], music: [1, 0, 1, 1], calendar: [1, 1, 1, 1], notifications: [1, 2, 1, 1], claude: [0, 3, 2, 1],
}, 'centre island: C11');
eq(at(placeTiles(CENTER_LAYOUT, cIds.filter(id => id !== 'music'))), {
    clock: [0, 0, 1, 3], calendar: [1, 0, 1, 1], notifications: [1, 1, 1, 2], claude: [0, 3, 2, 1],
}, 'centre island without music: notifications grow down, no hole');
eq(CENTER_LAYOUT.pageArea, {col: 1, hoverPages: ['claude']}, 'centre pages cover the right column; Claude opens on hover');
eq(CENTER_LAYOUT.homogeneous, false, 'centre columns: clock column narrower');
eq(CENTER_LAYOUT.tiles[0].expand, false, 'centre: the clock column does not stretch');

if (fails)
    throw new Error(`${fails} failure(s)`);
print('bento ok');
