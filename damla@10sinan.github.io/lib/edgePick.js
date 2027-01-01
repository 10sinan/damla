// Which hidden island comes out for the pointer (setting auto-hide)? Pure, unit-tested;
// the pointer itself is watched in lib/edgeReveal.js.

const REACH = 18;   // px below (or above) the closed pill that still count as "going there"

/**
 * @param {{x: number, y: number, pressed: boolean}} pointer  pressed: a mouse button is held
 * @param {{x, y, width, height}} monitor  the one with the panel
 * @param {Array<{id: string, rect: {x, y, w, h}|null, hover: boolean}>} islands
 *   rect: place of the closed pill, null: not on screen; hover: the pointer is on it (or in its open panel)
 * @returns {string|null} id of the one island to show
 */
export function pickIsland({x, y, pressed}, monitor, islands) {
    const here = islands.filter(i => i.rect);
    const on = here.find(i => i.hover);
    if (on)
        return on.id;   // also far below the edge, in an open panel: no neighbour comes out
    // a held button drags something (a window to the top edge): stay out of the way
    if (pressed || x < monitor.x || x >= monitor.x + monitor.width || y < monitor.y)
        return null;
    const away = r => Math.max(r.x - x, x - (r.x + r.w), 0);
    return here.filter(i => y >= i.rect.y - REACH && y <= i.rect.y + i.rect.h + REACH)
        .sort((a, b) => away(a.rect) - away(b.rect))[0]?.id ?? null;
}
