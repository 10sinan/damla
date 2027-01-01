// gjs -m tests/edgepick.test.js
import {pickIsland} from '../damla@10sinan.github.io/lib/edgePick.js';

let fails = 0;
const M = {x: 0, y: 0, width: 1920, height: 1080};
const island = (id, x, w, more = {}) => ({id, rect: {x, y: 0, w, h: 32}, hover: false, ...more});
const ALL = [island('center', 900, 120), island('stats', 10, 180), island('qs', 1790, 120)];
const is = (what, pointer, want, islands = ALL, monitor = M) => {
    const got = pickIsland({pressed: false, ...pointer}, monitor, islands);
    if (got !== want) {
        fails++;
        print(`FAIL ${what}: got ${got}, want ${want}`);
    }
};

is('on the left', {x: 60, y: 3}, 'stats');
is('in the middle', {x: 960, y: 0}, 'center');
is('on the right', {x: 1919, y: 10}, 'qs');
is('between two: the nearer one', {x: 500, y: 5}, 'stats');
is('... and the other', {x: 600, y: 5}, 'center');
is('a little below the panel', {x: 960, y: 50}, 'center');
is('too far down', {x: 960, y: 51}, null);
is('a window is dragged up', {x: 960, y: 0, pressed: true}, null);
is('no island there', {x: 960, y: 0}, null, []);
is('one is not on screen', {x: 960, y: 0}, 'stats', [{...ALL[0], rect: null}, ALL[1]]);
is('a hovered one that is not on screen', {x: 60, y: 0}, 'stats', [{...ALL[0], rect: null, hover: true}, ALL[1]]);
// the open statistics panel reaches past the middle between the two pills
is('in an open panel: no neighbour', {x: 640, y: 5}, 'stats', [ALL[0], {...ALL[1], hover: true}]);
is('... also far below the edge, also while dragging a slider', {x: 300, y: 400, pressed: true}, 'stats', [ALL[0], {...ALL[1], hover: true}]);
// other monitors: above, beside
const LOW = {x: 0, y: 1080, width: 1920, height: 1080}, low = ALL.map(i => ({...i, rect: {...i.rect, y: 1080}}));
is('on the monitor above', {x: 960, y: 1075}, null, low, LOW);
is('below its edge', {x: 960, y: 1085}, 'center', low, LOW);
is('on the monitor to the right', {x: 1930, y: 5}, null);
is('on the one to the left', {x: -5, y: 5}, null);

// setting hide-panel: windows reach up to the edge, only the edge itself counts
const edge = ALL.map(i => ({...i, edge: true}));
is('hidden panel: on a window\'s title bar', {x: 960, y: 12}, null, edge);
is('... at the very edge', {x: 960, y: 1}, 'center', edge);
is('... and on towards the one that is out', {x: 1000, y: 30}, 'center', [{...edge[0], edge: false}, edge[1], edge[2]]);

// a panel at the bottom: only near it, not anywhere above
const bottom = ALL.map(i => ({...i, rect: {...i.rect, y: 1048}}));
is('bottom panel, pointer in the middle of the screen', {x: 960, y: 500}, null, bottom);
is('... and near it', {x: 960, y: 1035}, 'center', bottom);

print(fails ? `${fails} FAILED` : 'edgepick ok');
imports.system.exit(fails ? 1 : 0);
