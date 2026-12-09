// Quick Settings tab bar: General / Network / Sound / System / Clipboard.
// The pages themselves belong to the QS modules, which register them in
// ctx.pages (lib/qsPages.js); this module draws the bar and hosts the open
// page, hiding every other section while it shows (ctx.focus).
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {IslandModule} from '../base.js';
import * as C from '../../lib/constants.js';
import {showTabBar, tabTitle, visibleTabs} from '../../lib/qsTabs.js';
import {pressFeedback} from '../../lib/widgets.js';

export default class QsTabsModule extends IslandModule {
    static id = 'qs-tabs';
    static slot = 'banner';

    async init() {
        this._tabIds = ['general'];
        this._shown = 'general';
    }

    get _pages() {
        return this.ctx?.pages ?? null;
    }

    buildExpanded() {
        this._root = new St.BoxLayout({style_class: 'di-qs-tabs-root', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true});
        this._bar = new St.BoxLayout({style_class: 'di-qs-tabs', x_expand: true, visible: false});
        this._host = new St.BoxLayout({style_class: 'di-qs-page', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true, visible: false});
        this._root.add_child(this._bar);
        this._root.add_child(this._host);
        this._buttons = new Map();
        this._unsub = this._pages?.subscribe(s => this._sync(s)) ?? null;
        if (this._pages)
            this._sync({ids: this._pages.ids(), current: this._pages.current});
        return this._root;
    }

    _sync({ids, current}) {
        if (!this._bar)
            return;
        const tabs = visibleTabs(ids);
        if (tabs.join() !== this._tabIds.join() || !this._buttons.size) {
            this._tabIds = tabs;
            this._bar.destroy_all_children();
            this._buttons.clear();
            for (const id of tabs) {
                const b = new St.Button({style_class: 'di-qs-tab', label: tabTitle(id), toggle_mode: true,
                    can_focus: false, x_expand: true, accessible_name: tabTitle(id)});
                b.get_child()?.set?.({x_align: Clutter.ActorAlign.CENTER});
                b.connect('clicked', () => this._pages?.open(id));
                pressFeedback(b);
                this._bar.add_child(b);
                this._buttons.set(id, b);
            }
        }
        this._bar.visible = showTabBar(tabs);
        for (const [id, b] of this._buttons)
            b.checked = id === current;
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
        this._root = this._bar = this._host = null;
        this._buttons?.clear();
        super.destroy();
    }
}
