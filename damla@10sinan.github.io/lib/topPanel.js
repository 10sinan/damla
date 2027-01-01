// Setting hide-panel: GNOME's top panel is not drawn and lets clicks through. It stays mapped and
// in place: the islands hang in its slots (lib/panelSlot.js) and its menus (Super+V) still open.
// Lives as long as the extension, not one set of islands: windows must not jump on a rebuild.
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class TopPanel {
    constructor() {
        this._box = Main.layoutManager.panelBox;   // all of it: Blur my Shell's blur lies beside Main.panel
        this._hidden = this._free = false;
        // the shell destroys its actors before it disables extensions
        this._destroyId = this._box.connect('destroy', () => {
            this._box = null;
        });
    }

    /** @param {boolean} free  windows get the panel's space too */
    set(hidden, free) {
        if (!this._box)
            return;
        if (hidden !== this._hidden) {
            this._hidden = hidden;
            this._box.opacity = hidden ? 0 : 255;
            Shell.util_set_hidden_from_pick(this._box, hidden);
        }
        if (free !== this._free) {
            this._free = free;
            Main.layoutManager.untrackChrome(this._box);
            Main.layoutManager.trackChrome(this._box, {trackFullscreen: true, affectsStruts: !free});
        }
    }

    destroy() {
        this.set(false, false);
        this._box?.disconnect(this._destroyId);
        this._box = null;
    }
}
