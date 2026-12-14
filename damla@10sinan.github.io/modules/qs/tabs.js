// Quick Settings page host. The tiles open the pages (Wi-Fi / Bluetooth ›,
// the volume tile's ›, battery or ⏻, clipboard); the pages belong to the QS
// modules, which register them in ctx.pages (lib/qsPages.js). An open page
// takes the place of the whole grid (ctx.focus) under a "‹ Back" button.
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {IslandModule} from '../base.js';
import * as C from '../../lib/constants.js';
import {_} from '../../lib/i18n.js';
import {pageTitle} from '../../lib/qsTabs.js';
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
        const head = new St.BoxLayout({style_class: 'di-qs-page-head', x_expand: true});
        this._back = new St.Button({style_class: 'di-qs-back', can_focus: false, visible: false,
            accessible_name: _('Back')});
        const backBox = new St.BoxLayout();
        backBox.add_child(new St.Icon({icon_name: 'go-previous-symbolic', icon_size: 12,
            y_align: Clutter.ActorAlign.CENTER}));
        backBox.add_child(new St.Label({text: _('Back'), y_align: Clutter.ActorAlign.CENTER}));
        this._back.set_child(backBox);
        this._back.connect('clicked', () => this._pages?.close());
        pressFeedback(this._back);
        this._title = new St.Label({style_class: 'di-qs-page-title', text: '', x_expand: true,
            x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.CENTER});
        head.add_child(this._back);
        head.add_child(this._title);
        this._head = head;
        head.visible = false;
        this._host = new St.BoxLayout({style_class: 'di-qs-page', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true, visible: false});
        this._root.add_child(head);
        this._root.add_child(this._host);
        this._unsub = this._pages?.subscribe(s => this._sync(s)) ?? null;
        // the actors can go before destroy(): another module's teardown then still emits
        this._root.connect('destroy', () => {
            this._unsub?.();
            this._unsub = null;
            this._root = null;
        });
        if (this._pages)
            this._sync({ids: this._pages.ids(), current: this._pages.current});
        return this._root;
    }

    _sync({current}) {
        if (!this._root)
            return;
        const onPage = current !== 'general';
        this._head.visible = this._back.visible = onPage;
        this._title.text = onPage ? pageTitle(current) : '';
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
        this._host.destroy_all_children();
        if (id === 'general') {
            this._host.hide();
            this.ctx?.focus?.(null);
            return;
        }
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
        this._root = this._head = this._back = this._title = this._host = null;
        super.destroy();
    }
}
