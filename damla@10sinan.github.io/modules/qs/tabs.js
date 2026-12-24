// Quick Settings page host. General is the island itself; the other pages
// (Wi-Fi / Bluetooth / Sound / System / Clipboard) belong to the QS modules, which
// register them in ctx.pages (lib/qsPages.js) and open them from their own
// cards and buttons. This module shows the open page under a "‹ Back" + title
// header, hiding every other section while it shows (ctx.focus).
//
// The card (or button) that opened a page grows into it, and ‹ Back shrinks it back.
// General and the page share one column, so they are never laid out together: a
// "surface" that looks like the card moves behind them (ctx.backdrop) while one fades out,
// the layout is swapped, and the other fades in. lib/qsGrow.js has the timing.
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {adjustAnimationTime} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import {IslandModule} from '../base.js';
import * as C from '../../lib/constants.js';
import {GrowState, lerpColor, lerpRect, underAlpha} from '../../lib/qsGrow.js';
import {tabTitle} from '../../lib/qsTabs.js';
import {_} from '../../lib/i18n.js';
import {pressFeedback} from '../../lib/widgets.js';

const OUTSET = 8;       // px the surface reaches past the page content (inside .di-expanded's padding)
const SLIDE_PX = 26;    // a page without a card slides in from this far

/** Laid-out rect of `actor` inside `ancestor`; transforms (press / stagger effects) are ignored. */
function rectIn(actor, ancestor) {
    const own = actor.get_allocation_box();
    let x = 0, y = 0;
    for (let a = actor; a && a !== ancestor; a = a.get_parent()) {
        const b = a.get_allocation_box();
        x += b.x1;
        y += b.y1;
    }
    return {x, y, w: own.get_width(), h: own.get_height()};
}

const outset = r => ({x: r.x - OUTSET, y: r.y - OUTSET, w: r.w + 2 * OUTSET, h: r.h + 2 * OUTSET});

/** Background colour and corner radius an actor is drawn with. */
function lookOf(actor) {
    const node = actor.get_theme_node();
    const c = node.get_background_color();
    return {color: {r: c.red, g: c.green, b: c.blue, a: c.alpha / 255},
        radius: node.get_border_radius(St.Corner.TOPLEFT)};
}

export default class QsTabsModule extends IslandModule {
    static id = 'qs-tabs';
    static slot = 'banner';

    async init() {
        this._shown = 'general';
        this._grow = new GrowState({moveMs: C.SLIDE_IN_MS, leaveMs: C.FADE_OUT_MS, arriveMs: C.FADE_IN_MS});
        this._origin = null;       // the card the page grows out of
        this._swapped = false;     // the page is laid out, general is hidden
    }

    get _pages() {
        return this.ctx?.pages ?? null;
    }

    buildExpanded() {
        this._root = new St.BoxLayout({style_class: 'di-qs-tabs-root', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true});
        this._host = new St.BoxLayout({style_class: 'di-qs-page', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true, visible: false});
        // page header, first child of the host: ‹ Back + page title + what the page adds (a switch)
        this._head = new St.BoxLayout({style_class: 'di-qs-page-head', x_expand: true});
        this._back = new St.Button({style_class: 'di-qs-back', label: `‹ ${_('Back')}`, can_focus: false,
            accessible_name: _('Back'), y_align: Clutter.ActorAlign.CENTER});
        this._back.connect('clicked', () => this._pages?.close());
        pressFeedback(this._back);
        this._pageTitle = new St.Label({style_class: 'di-qs-page-title', x_expand: true, natural_width: 0,
            min_width: 0, y_align: Clutter.ActorAlign.CENTER});
        this._headEnd = new St.Bin({y_align: Clutter.ActorAlign.CENTER});
        this._head.add_child(this._back);
        this._head.add_child(this._pageTitle);
        this._head.add_child(this._headEnd);
        this._host.add_child(this._head);
        this._root.add_child(this._host);
        // the open page can change size (a list fills in): the surface follows it
        this._host.connect('notify::allocation', () => this._queuePaint());

        // the actors can go before the module does (shell shutdown), and the other sections
        // close their page as they are destroyed: nothing may touch the dead host then
        this._root.connect('destroy', () => this._teardown());

        this._surface = new St.Widget({style_class: 'di-qs-surface', visible: false});
        this.ctx?.backdrop?.add_child(this._surface);

        this._unsub = this._pages?.subscribe(s => this._sync(s)) ?? null;
        if (this._pages)
            this._sync({ids: this._pages.ids(), current: this._pages.current});
        return this._root;
    }

    _sync({current}) {
        if (!this._host || current === this._shown)
            return;
        this._shown = current;
        if (current === 'general') {
            // the card went away while its page was open (adapter unplugged): just fade
            if (this._origin && !this._origin.visible && !this._originFocusHidden)
                this._setOrigin(null);
            this._grow.aim(false);
        } else {
            this._openPage(current);
        }
        this._run();
    }

    _openPage(id) {
        const box = this._surface.get_parent().get_parent();
        const inner = this._root.get_parent().get_parent();
        // a closed island has no layout yet: no card to grow from
        const origin = this.ctx.isExpanded() ? this._pages.origin : null;
        // the outgoing page goes before the new one is built: its sections drop their references
        this._clearPage();
        if (!this._swapped) {
            // General's height, measured while it is laid out: a shorter page is padded to it so the
            // island does not shrink away from the pointer (it opened from General's bottom row)
            this._generalH = inner.get_preferred_height(-1)[1];
            if (origin !== this._origin)
                this._grow.p = 0;   // starts over from the new card
        }
        this._setOrigin(origin);
        this._pageTitle.text = tabTitle(id);
        try {
            this._pages.page(id)?.build(this._host, this._headEnd);
        } catch (e) {
            console.warn(`${C.LOG_PREFIX} page ${id} failed: ${e}`);
        }
        if (this._swapped) {
            this._padPage();
        } else {
            // where the page will be: at the top of the content, as wide as General
            const node = inner.get_theme_node();
            const top = node.get_padding(St.Side.TOP), left = node.get_padding(St.Side.LEFT);
            const at = rectIn(inner, box);
            const w = at.w - left - node.get_padding(St.Side.RIGHT);
            const h = this._generalH - top - node.get_padding(St.Side.BOTTOM);
            // St styles labels only once they are mapped: show the page just to measure it
            this._host.show();
            const pageH = this._host.get_preferred_height(w)[1];
            this._host.hide();
            this._pageRect = {x: at.x + left, y: at.y + top, w, h: Math.max(h, pageH)};
        }
        this._grow.aim(true);
    }

    _setOrigin(origin) {
        if (this._origin === origin)
            return;
        if (this._origin)
            this._origin.disconnect(this._originId);
        this._origin = origin;
        this._originId = origin?.connect('destroy', () => {
            this._origin = null;
        }) ?? 0;
        this._originFocusHidden = false;
        this._cardRect = null;
    }

    /** Destroy the page's own actors, keep the header. */
    _clearPage() {
        this._host.set_style(null);
        this._headEnd.destroy_all_children();
        for (const child of this._host.get_children()) {
            if (child !== this._head)
                child.destroy();
        }
    }

    /** Make a page shorter than General as tall as General; it can still get taller later. */
    _padPage() {
        const inner = this._root.get_parent().get_parent();
        const shortBy = this._generalH - inner.get_preferred_height(-1)[1];
        if (shortBy > 0) {
            // a CSS floor, not the actor's own min / natural height: those would pin it. CSS px are unscaled
            const h = this._host.get_preferred_height(-1)[1] + shortBy;
            const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
            this._host.set_style(`min-height: ${h / scaleFactor}px;`);
        }
    }

    // ------------------------------------------------------------ transition

    _run() {
        if (!this.ctx?.isExpanded?.() || !this._surface.get_parent()?.mapped || !adjustAnimationTime(C.SLIDE_IN_MS)) {
            this._finish();
            return;
        }
        this._apply();
        if (this._tl)
            return;   // already moving: it just heads the other way
        let last = 0;
        // open-ended; GrowState says when it is done
        this._tl = new Clutter.Timeline({actor: this._surface.get_parent(), duration: 60000});
        this._tl.connect('new-frame', (_t, msecs) => {
            const dt = Math.max(0, msecs - last);
            last = msecs;
            this._grow.step(dt);
            if (this._grow.done)
                this._finish();
            else
                this._apply();
        });
        this._tl.start();
    }

    _stop() {
        this._tl?.stop();
        this._tl = null;
    }

    /** Jump to the end: the open page, or General exactly as it was. */
    _finish() {
        this._stop();
        this._grow.finish();
        this._apply();
        if (this._shown === 'general') {
            this._clearPage();
            this._setOrigin(null);
        }
    }

    _swap() {
        this._swapped = this._grow.swapped;
        if (this._swapped) {
            const was = this._origin?.visible;
            this.ctx?.focus?.(this);
            this._originFocusHidden = !!was && !this._origin?.visible;   // the card is a whole section
            this._host.show();
            this._padPage();
        } else {
            this._host.hide();
            this.ctx?.focus?.(null);
        }
        this.ctx?.requestExpandedRelayout?.();
    }

    _apply() {
        const g = this._grow;
        if (g.swapped !== this._swapped)
            this._swap();
        this.ctx?.dimOthers?.(this, Math.round(255 * g.general));
        this._host.opacity = Math.round(255 * g.page);
        this._host.translation_x = this._origin ? 0 : SLIDE_PX * (1 - g.page);
        this._paint();
    }

    /** Place and colour the surface for the current frame. */
    _paint() {
        const g = this._grow, s = this._surface;
        // a closed island has no layout yet: the host's allocation paints it once it opens (_queuePaint)
        s.visible = !(g.done && g.p === 0) && !!this.ctx?.isExpanded();
        if (!s.visible) {
            this._host.remove_clip();
            return;
        }
        const box = s.get_parent().get_parent();   // the layer fills it: same coordinates
        // whichever side is laid out is read live; the other keeps its last rect
        if (this._swapped)
            this._pageRect = rectIn(this._host, box);
        const page = this._pageLook ??= lookOf(s);   // from the stylesheet, before the first inline style
        let rect = outset(this._pageRect), look = page;
        if (this._origin) {
            if (!this._swapped || !this._cardRect)
                this._cardRect = rectIn(this._origin, box);
            const card = lookOf(this._origin);
            rect = lerpRect(this._cardRect, rect, g.p);
            look = {color: lerpColor(card.color, page.color, g.p),
                radius: card.radius + (page.radius - card.radius) * g.p};
            // the card itself still shows on top while General fades
            look.color.a = underAlpha(look.color.a, g.general);
        } else {
            look = {color: {...page.color, a: page.color.a * g.page}, radius: page.radius};
        }
        s.set_position(Math.round(rect.x), Math.round(rect.y));
        s.set_size(Math.max(1, Math.round(rect.w)), Math.max(1, Math.round(rect.h)));
        const {r, g: gr, b, a} = look.color;
        s.set_style(`background-color: rgba(${Math.round(r)}, ${Math.round(gr)}, ${Math.round(b)}, ${a.toFixed(3)}); ` +
            `border-radius: ${Math.round(Math.min(look.radius, rect.h / 2))}px;`);
        // the page's text never sticks out of the moving box
        if (g.p < 1 && this._swapped)
            this._host.set_clip(rect.x - this._pageRect.x, rect.y - this._pageRect.y, rect.w, rect.h);
        else
            this._host.remove_clip();
    }

    /** Repaint before the next frame (never from inside the allocation that asked for it). */
    _queuePaint() {
        if (this._laterId || !this._swapped || this._tl)
            return;
        this._laterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._laterId = 0;
            if (this._host && this._swapped && !this._tl)
                this._paint();
            return false;
        });
    }

    onHidden() {
        this._pages?.close();
        if (this._host)
            this._finish();   // no animation behind a closing island; it opens on General
    }

    destroy() {
        this._teardown();
        super.destroy();
    }

    _teardown() {
        this._unsub?.();
        this._unsub = null;
        this._stop();
        if (this._laterId)
            global.compositor.get_laters().remove(this._laterId);
        this._laterId = 0;
        this._setOrigin(null);
        this._root = this._host = this._head = this._headEnd = this._back = this._pageTitle = this._surface = null;
    }
}
