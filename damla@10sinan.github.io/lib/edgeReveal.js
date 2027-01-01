// Setting auto-hide: the islands stay in the top edge; the one nearest to the pointer drops
// out when the pointer comes close to the edge (which one: lib/edgePick.js; how: Island.setHidden).
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getPointerWatcher} from 'resource:///org/gnome/shell/ui/pointerWatcher.js';

import {LOG_PREFIX} from './constants.js';
import {Disposer} from './disposer.js';
import {pickIsland} from './edgePick.js';

const WATCH_MS = 50;    // GNOME polls the pointer this often while it is in use, not at all while it rests
const HIDE_MS = 450;
const BUTTONS = Clutter.ModifierType.BUTTON1_MASK | Clutter.ModifierType.BUTTON2_MASK | Clutter.ModifierType.BUTTON3_MASK;

export class EdgeReveal {
    /**
     * @param {import('./island.js').Island[]} islands  built hidden
     * @param {boolean} edge  setting hide-panel: windows reach up to the edge, stay off their title bars
     */
    constructor(islands, edge) {
        this._islands = islands;
        this._edge = edge;
        this._shown = null;            // id of the island that is wanted out
        this._d = new Disposer();
        this._timer = this._d.timer();   // its own: the watcher is silent while the pointer rests
        // an open panel that closes from under a resting pointer
        for (const i of islands)
            this._d.connect(i.actor, 'notify::hover', () => this.update());
        this._watch = getPointerWatcher().addWatch(WATCH_MS, () => this.update());
        this.update();                 // ...and does not report where the pointer is to begin with
    }

    /** Called with the pointer's place by the watcher (tests pass their own). */
    update([x, y, mods] = global.get_pointer()) {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        try {
            const id = pickIsland({x, y, pressed: (mods & BUTTONS) !== 0}, monitor, this._islands.map(i => ({
                id: i.id, rect: i.visible ? i.compactRect : null, hover: i.visible && i.actor.hover,
                edge: this._edge && i.id !== this._shown,
            })));
            if (id === this._shown)
                return;
            this._shown = id;
            this._islands.find(i => i.id === id)?.setHidden(false);
            this._timer.schedule(HIDE_MS, () => this._islands.forEach(i => i.setHidden(i.id !== this._shown)));
        } catch (e) {
            // this runs in the shell's own poll for every pointer watch
            console.error(`${LOG_PREFIX} auto-hide failed`, e);
        }
    }

    destroy() {
        this._watch?.remove();
        this._watch = null;
        this._d.dispose();
    }
}
