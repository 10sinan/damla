// Bento grid: an island's tiles of different sizes on a fixed number of columns.
// Pure logic (no Shell imports), tested with `gjs -m tests/bento.test.js`.
//
// A layout is {cols, tiles: [{id, w = 1, h = 1}]} in the designed order. Tiles
// whose module is off or unavailable are left out and the rest are packed
// densely in that order (like CSS `grid-auto-flow: dense`), so a missing tile
// leaves no hole and no empty row; the last tile of a row with empty cells
// after it widens to the edge, and a tile with empty cells under it grows down.

/** The left (statistics) island: design "L2". */
export const STATS_LAYOUT = {
    cols: 4,
    tiles: [
        {id: 'cpu', w: 2, h: 2},   // with the CPU graph
        {id: 'ram'},
        {id: 'temp'},
        {id: 'net'},
        {id: 'gpu'},
        {id: 'procs', w: 2},       // top CPU / top memory
        {id: 'battery'},           // accent tile
        {id: 'disk'},
        {id: 'workspaces', w: 4},  // desktops and their windows
    ],
    skip: ['graph'],               // its graphs are inside the CPU and network tiles
};

/**
 * The centre island: design "C11" with "D2". The clock column is narrower than
 * the right one (homogeneous: false). Pages (the month calendar, the notification
 * list, the big player, Claude's details) cover the right column (pageArea).
 */
export const CENTER_LAYOUT = {
    cols: 2,
    homogeneous: false,
    tiles: [
        {id: 'clock', h: 3, expand: false},   // big time and date; its own width
        {id: 'music'},             // cover, title, controls
        {id: 'calendar'},          // this week
        {id: 'notifications'},     // the latest one
        {id: 'claude', w: 2},      // orange strip; its details open on hover
    ],
    pageArea: {col: 1, hoverPages: ['claude']},   // hover pages: no back button
};

/**
 * The right (quick settings) island: design "R5". The tiles come from several
 * modules (buildTiles): toggles, sliders, system and clipboard.
 */
export const QS_LAYOUT = {
    cols: 4,
    tiles: [
        {id: 'wifi', w: 2},
        {id: 'volume', h: 2},      // tall fill sliders
        {id: 'brightness', h: 2},
        {id: 'bt', w: 2},
        {id: 'dark'},
        {id: 'night'},
        {id: 'battery', w: 2},     // accent tile
        {id: 'dnd'},
        {id: 'power'},
        {id: 'actions', w: 2},     // screenshot, settings, lock, power off
        {id: 'awake'},
        {id: 'airplane'},
        {id: 'clipboard', w: 2},
    ],
};

/**
 * Place the present tiles of `layout` on its grid.
 * @param {{cols:number, tiles:Array<{id:string, w?:number, h?:number}>}} layout
 *        (also homogeneous?: false for columns of different widths, pageArea?: {col}
 *        for pages that cover that column, skip?: ids that get no tile)
 * @param {Iterable<string>} presentIds  ids of the tiles that exist
 * @returns {Array<{id:string, col:number, row:number, w:number, h:number}>}  in layout order
 */
export function placeTiles(layout, presentIds) {
    const present = new Set(presentIds);
    const cols = Math.max(1, layout.cols);
    const taken = [];   // taken[row][col]
    const free = (col, row, w, h) => {
        for (let y = row; y < row + h; y++) {
            for (let x = col; x < col + w; x++) {
                if (taken[y]?.[x])
                    return false;
            }
        }
        return true;
    };
    const out = [];
    for (const t of layout.tiles) {
        if (!present.has(t.id))
            continue;
        const w = Math.min(cols, Math.max(1, t.w ?? 1));
        const h = Math.max(1, t.h ?? 1);
        for (let row = 0; ; row++) {
            const col = [...Array(cols - w + 1).keys()].find(c => free(c, row, w, h));
            if (col === undefined)
                continue;
            for (let y = row; y < row + h; y++) {
                taken[y] ??= [];
                for (let x = col; x < col + w; x++)
                    taken[y][x] = true;
            }
            out.push({id: t.id, col, row, w, h});
            break;
        }
    }
    // Empty cells at the end of a row (a missing tile nothing else fits into):
    // the last tile there widens to the edge, while the cells are free in all its rows.
    for (const c of [...out].reverse()) {
        while (c.col + c.w < cols && free(c.col + c.w, c.row, 1, c.h) &&
               !out.some(o => o !== c && o.col > c.col && o.row < c.row + c.h && o.row + o.h > c.row)) {
            for (let y = c.row; y < c.row + c.h; y++)
                taken[y][c.col + c.w] = true;
            c.w++;
        }
    }
    // Empty cells under a tile (it sits next to a taller one): it grows down.
    const rows = Math.max(0, ...out.map(c => c.row + c.h));
    for (const c of out) {
        while (c.row + c.h < rows && free(c.col, c.row + c.h, c.w, 1)) {
            for (let x = c.col; x < c.col + c.w; x++)
                taken[c.row + c.h][x] = true;
            c.h++;
        }
    }
    return out;
}
