// One per island: the Quick Settings pages the modules offer, and which one
// is open. No St here: the page host (modules/qs/tabs.js) draws it.

/**
 * @typedef {object} Page
 * @property {string} id       page id: wifi / bluetooth / sound / system / clipboard ('general' is the island)
 * @property {(host: object, headEnd: object) => void} build   fills the page host; headEnd is an
 *                                     empty bin at the end of the page header (e.g. for a switch)
 * @property {() => void} [onClose]           the page left the screen
 */
export class PageRegistry {
    constructor() {
        /** @type {Map<string, Page>} */
        this._pages = new Map();
        this._current = 'general';
        this._origin = null;
        this._subs = new Set();
        this._dead = false;
    }

    get current() {
        return this._current;
    }

    /** The card or button the open page grew out of (opaque here), or null. */
    get origin() {
        return this._origin;
    }

    ids() {
        return [...this._pages.keys()];
    }

    page(id) {
        return this._pages.get(id) ?? null;
    }

    register(page) {
        if (this._dead)
            return;
        if (this._pages.has(page.id))
            this.unregister(page.id);
        this._pages.set(page.id, page);
        this._emit();
    }

    unregister(id) {
        if (this._dead || !this._pages.has(id))
            return;
        if (this._current === id)
            this._leave();
        this._pages.delete(id);
        this._emit();
    }

    /** @param {object|null} origin  the card the page grows out of; null: it slides in */
    open(id, origin = null) {
        if (this._dead || id === this._current)
            return;
        if (id === 'general') {
            this.close();
            return;
        }
        if (!this._pages.has(id))
            return;
        this._leave();
        this._current = id;
        this._origin = origin;
        this._emit();
    }

    close() {
        if (this._dead || this._current === 'general')
            return;
        this._leave();
        this._emit();
    }

    /** @returns {() => void} unsubscribe */
    subscribe(fn) {
        this._subs.add(fn);
        return () => this._subs.delete(fn);
    }

    destroy() {
        this._dead = true;
        this._pages.clear();
        this._subs.clear();
        this._current = 'general';
        this._origin = null;
    }

    _leave() {
        const page = this._pages.get(this._current);
        this._current = 'general';
        this._origin = null;
        try {
            page?.onClose?.();
        } catch (e) {
            console.warn(`[damla] page ${page.id} close failed: ${e}`);
        }
    }

    _emit() {
        const state = {ids: this.ids(), current: this._current};
        for (const fn of [...this._subs]) {
            try {
                fn(state);
            } catch (e) {
                console.warn(`[damla] page subscriber failed: ${e}`);
            }
        }
    }
}
