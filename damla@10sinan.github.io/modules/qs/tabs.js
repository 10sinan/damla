// Quick Settings page host. General is the island itself; the other pages
// (Network / Sound / System / Clipboard) belong to the QS modules, which
// register them in ctx.pages (lib/qsPages.js) and open them from their own
// cards and buttons. This module shows the open page under a "‹ Back" + title
// header, hiding every other section while it shows (ctx.focus).
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {IslandModule} from '../base.js';
import * as C from '../../lib/constants.js';
import {tabTitle} from '../../lib/qsTabs.js';
import {_} from '../../lib/i18n.js';
import {pressFeedback} from '../../lib/widgets.js';

export default class QsTabsModule extends IslandModule {
    static id = 'qs-tabs';
    static slot = 'banner';

    async init() {
        this._shown = 'general';
    }

    get _pages() {
        return this.ctx?.pages ?? null;
    }

    buildExpanded() {
        this._root = new St.BoxLayout({style_class: 'di-qs-tabs-root', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true});
        this._host = new St.BoxLayout({style_class: 'di-qs-page', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true, visible: false});
        // page header, first child of the host: ‹ Back + page title
        this._head = new St.BoxLayout({style_class: 'di-qs-page-head', x_expand: true});
        this._back = new St.Button({style_class: 'di-qs-back', label: `‹ ${_('Back')}`, can_focus: false,
            accessible_name: _('Back'), y_align: Clutter.ActorAlign.CENTER});
        this._back.connect('clicked', () => this._pages?.close());
        pressFeedback(this._back);
        this._pageTitle = new St.Label({style_class: 'di-qs-page-title', x_expand: true, natural_width: 0,
            min_width: 0, y_align: Clutter.ActorAlign.CENTER});
        this._head.add_child(this._back);
        this._head.add_child(this._pageTitle);
        this._host.add_child(this._head);
        this._root.add_child(this._host);
        this._unsub = this._pages?.subscribe(s => this._sync(s)) ?? null;
        if (this._pages)
            this._sync({ids: this._pages.ids(), current: this._pages.current});
        return this._root;
    }

    _sync({current}) {
        if (!this._host)
            return;
        if (current !== this._shown)
            this._show(current);
    }

    _show(id) {
        // General's height, measured as we leave it: a shorter page is padded to it so the
        // island does not shrink away from the pointer (it opened from General's bottom row)
        const inner = this._root.get_parent()?.get_parent();
        if (this._shown === 'general')
            this._generalH = inner?.get_preferred_height(-1)[1] ?? 0;
        this._shown = id;
        this._host.remove_all_transitions();
        this._host.set({min_height_set: false, natural_height_set: false});
        // keep the header: destroy only the page's own actors
        for (const child of this._host.get_children()) {
            if (child !== this._head)
                child.destroy();
        }
        if (id === 'general') {
            this._host.hide();
            this.ctx?.focus?.(null);
            return;
        }
        this._pageTitle.text = tabTitle(id);
        try {
            this._pages.page(id)?.build(this._host);
        } catch (e) {
            console.warn(`${C.LOG_PREFIX} page ${id} failed: ${e}`);
        }
        this.ctx?.focus?.(this);
        this._host.show();
        const shortBy = (this._generalH ?? 0) - (inner?.get_preferred_height(-1)[1] ?? 0);
        if (shortBy > 0) {
            // min AND natural: a min above the natural height aborts Clutter's box layout
            const h = this._host.get_preferred_height(-1)[1] + shortBy;
            this._host.set({min_height: h, natural_height: h});
        }
        this._host.set({opacity: 0, translation_x: 26});
        this._host.ease({opacity: 255, translation_x: 0, duration: C.SLIDE_IN_MS, mode: C.EASE_SLIDE});
        this.ctx?.requestExpandedRelayout?.();
    }

    onHidden() {
        this._pages?.close();
    }

    destroy() {
        this._unsub?.();
        this._unsub = null;
        this._root = this._host = this._head = this._back = this._pageTitle = null;
        super.destroy();
    }
}
