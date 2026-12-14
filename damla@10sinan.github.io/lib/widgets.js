// Small reusable building blocks for module UIs.
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {Graph} from './graph.js';
import {BAR_W_COMPACT, BAR_W_TILE, EASE_FADE, EASE_POP, EASE_SLIDE, GLIDE_MS, PRESS_MS, SNAP_MS} from './constants.js';

const DEFAULT_ACCENT = '#5ee6b5';

/**
 * Press feedback for a St.Button: it shrinks slightly while held and
 * springs back on release. Uses a transform only (no relayout); the
 * handler dies with the actor, so nothing needs disconnecting.
 */
export function pressFeedback(button, pressedScale = 0.92) {
    button.set_pivot_point(0.5, 0.5);
    button.connect('notify::pressed', () => {
        button.remove_all_transitions();
        const down = button.pressed;
        button.ease({
            scale_x: down ? pressedScale : 1,
            scale_y: down ? pressedScale : 1,
            duration: down ? PRESS_MS : SNAP_MS,
            mode: down ? EASE_FADE : EASE_POP,
        });
    });
    return button;
}

/**
 * Thin horizontal level bar: a track with a coloured fill.
 * The fill always has the full width and is scaled horizontally
 * (scale_x, pivot at the left edge): animating a transform never
 * triggers a relayout, unlike animating `width`.
 */
export class LevelBar {
    constructor(width, {compact = false, accent = DEFAULT_ACCENT, animMs = GLIDE_MS, height = null} = {}) {
        this._accent = accent;
        this._animMs = animMs;
        const h = height ?? (compact ? 4 : 5);
        this.actor = new St.Widget({
            style_class: 'di-bar-track',
            width,
            height: h,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._fill = new St.Widget({
            style_class: 'di-bar-fill',
            width,
            height: h,
            scale_x: 0,
        });
        this._fill.set_pivot_point(0, 0.5);
        this.actor.add_child(this._fill);
        this._frac = 0;
        this._sev = null;
        this._setSeverity('ok');
    }

    _setSeverity(sev) {
        if (sev === this._sev)
            return;
        if (this._sev && this._sev !== 'ok')
            this._fill.remove_style_class_name(`di-sev-${this._sev}`);
        if (sev === 'warn' || sev === 'crit') {
            this._fill.add_style_class_name(`di-sev-${sev}`);
            this._fill.set_style(null);
            this._sev = sev;
        } else {
            // "ok" uses the user's accent colour.
            this._fill.set_style(`background-color: ${this._accent};`);
            this._sev = 'ok';
        }
    }

    set(fraction, sev = 'ok') {
        const f = Math.max(0, Math.min(1, fraction));
        this._setSeverity(sev);
        if (Math.abs(f - this._frac) < 0.002)
            return;   // nothing visible would change
        this._frac = f;
        this._fill.ease({
            scale_x: f,
            duration: this._animMs,
            mode: EASE_SLIDE,
        });
    }
}

/**
 * A labelled meter.
 *  compact: [TITLE ▬▬ 23%] on one line
 *  tile:    TITLE / big value / bar / small sub-text, stacked
 * Options: {title, compact, bar (default true), accent}
 */
export class Meter {
    /**
     * @param {object} [o.graph]  tiles only: a live graph under the value
     *                            ({source, max, color?, height}, see lib/graph.js)
     */
    constructor({title, compact = false, bar = true, accent = DEFAULT_ACCENT, graph = null}) {
        this._dead = false;

        this.actor = new St.BoxLayout({
            style_class: compact ? 'di-meter-compact' : 'di-tile',
            orientation: compact ? Clutter.Orientation.HORIZONTAL : Clutter.Orientation.VERTICAL,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: !compact,
        });
        // Actors die with the island; stop touching them after that.
        this.actor.connect('destroy', () => {
            this._dead = true;
        });
        this.actor.connect('notify::mapped', () => {
            if (this.actor.mapped && this._latest && !this._dead) {
                const args = this._latest;
                this._latest = null;
                this._apply(...args);
            }
        });

        this._title = new St.Label({style_class: 'di-title', text: title,
            y_align: Clutter.ActorAlign.CENTER});
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this._value = new St.Label({style_class: compact ? 'di-value-compact' : 'di-value',
            text: '–', y_align: Clutter.ActorAlign.CENTER});
        this._bar = bar
            ? new LevelBar(compact ? BAR_W_COMPACT : BAR_W_TILE, {compact, accent})
            : null;

        this.actor.add_child(this._title);
        if (compact) {
            if (this._bar)
                this.actor.add_child(this._bar.actor);
            this.actor.add_child(this._value);
        } else {
            this.actor.add_child(this._value);
            if (this._bar)
                this.actor.add_child(this._bar.actor);
            if (graph) {
                this._graph = new Graph({width: 40, height: graph.height, color: graph.color ?? accent,
                    source: graph.source, max: graph.max});
                this._graph.actor.set({x_expand: true, y_expand: true});
                this.actor.add_child(this._graph.actor);
            }
            this._sub = new St.Label({style_class: 'di-sub', text: ''});
            this.actor.add_child(this._sub);
        }
    }

    update(valueText, fraction = 0, sev = 'ok', subText = null) {
        if (this._dead)
            return;
        // A meter that is not on screen (the tile of a collapsed island, or an island hidden
        // in fullscreen) is not touched: no text/relayout/animation for nothing. The newest
        // reading is applied the moment it shows up.
        if (!this.actor.mapped) {
            this._latest = [valueText, fraction, sev, subText];
            return;
        }
        this._latest = null;
        this._apply(valueText, fraction, sev, subText);
    }

    _apply(valueText, fraction, sev, subText) {
        // Setting identical text still queues a relayout; skip it.
        if (this._value.text !== valueText)
            this._value.text = valueText;
        this._bar?.set(fraction, sev);
        this._graph?.redraw();
        if (this._sub && subText !== null && this._sub.text !== subText)
            this._sub.text = subText;
    }

    setTitle(text) {
        if (!this._dead && this._title.text !== text)
            this._title.text = text;
    }
}

/**
 * Tall tile that is its own slider (bento quick settings: volume, brightness):
 * the fill rises from the bottom to the value, the percentage sits on top and
 * the icon at the bottom. Drag or scroll on it to change the value.
 */
export class FillSlider {
    /**
     * @param {object} o
     * @param {string} o.iconName
     * @param {(v: number) => void} o.onChange   only for the user's changes, not for `value =`
     * @param {(dragging: boolean) => void} [o.onDrag]
     * @param {{name: string, onClick: () => void}} [o.more]  small › button at the top right
     */
    constructor({iconName, onChange, onDrag = null, more = null}) {
        this._onChange = onChange;
        this._onDrag = onDrag;
        this._value = 0;
        this.actor = new St.Widget({style_class: 'di-fill-tile', reactive: true, clip_to_allocation: true,
            layout_manager: new Clutter.BinLayout()});
        this.track = this.actor;
        this.fill = new St.Widget({style_class: 'di-fill', x_align: Clutter.ActorAlign.FILL,
            y_align: Clutter.ActorAlign.END, height: 0});
        this.icon = new St.Icon({style_class: 'di-fill-icon', icon_name: iconName, icon_size: 16,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.END});
        const top = new St.BoxLayout({style_class: 'di-fill-top', x_align: Clutter.ActorAlign.FILL,
            y_align: Clutter.ActorAlign.START});
        this.label = new St.Label({style_class: 'di-fill-label', text: '', x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        top.add_child(this.label);
        this.more = null;
        if (more) {
            this.more = new St.Button({style_class: 'di-fill-more', can_focus: false, accessible_name: more.name,
                child: new St.Icon({icon_name: 'go-next-symbolic', icon_size: 12})});
            this.more.connect('clicked', () => more.onClick());
            top.add_child(this.more);
        }
        for (const a of [this.fill, this.icon, top]) {
            a.set({x_expand: true, y_expand: true});   // BinLayout aligns expanding children only
            this.actor.add_child(a);
        }

        this.actor.connect('notify::height', () => this._paint());
        this.actor.connect('button-press-event', (_a, e) => {
            if (e.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            this._grab = global.stage.grab(this.actor);
            this._onDrag?.(true);
            this._dragTo(e.get_coords()[1]);
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('motion-event', (_a, e) => {
            if (!this._grab)
                return Clutter.EVENT_PROPAGATE;
            this._dragTo(e.get_coords()[1]);
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('button-release-event', () => {
            if (!this._grab)
                return Clutter.EVENT_PROPAGATE;
            this._endDrag();
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('scroll-event', (_a, e) => {
            const dir = e.get_scroll_direction();
            const step = dir === Clutter.ScrollDirection.UP ? 0.05
                : dir === Clutter.ScrollDirection.DOWN ? -0.05
                : dir === Clutter.ScrollDirection.SMOOTH ? -e.get_scroll_delta()[1] * 0.05 : 0;
            if (step)
                this._userSet(this._value + step);
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('destroy', () => this._endDrag());
    }

    get value() {
        return this._value;
    }

    /** Set from outside (the real volume changed): no onChange. */
    set value(v) {
        this._value = Math.min(1, Math.max(0, Number(v) || 0));
        this._paint();
    }

    _dragTo(stageY) {
        const [, ty] = this.track.get_transformed_position();
        const h = this.track.height;
        if (h > 0)
            this._userSet(1 - (stageY - ty) / h);
    }

    _userSet(v) {
        const before = this._value;
        this.value = v;
        if (this._value !== before)
            this._onChange?.(this._value);
    }

    _endDrag() {
        if (!this._grab)
            return;
        this._grab.dismiss();
        this._grab = null;
        this._onDrag?.(false);
    }

    _paint() {
        if (!this.actor.get_stage())
            return;   // sizes are unknown off stage; notify::height paints it once placed
        const h = Math.round(this._value * this.track.height);
        if (this.fill.height !== h)
            this.fill.height = h;
        // the icon sits on the fill once the fill reaches it
        if (h > 30)
            this.icon.add_style_class_name('di-fill-icon-on');
        else
            this.icon.remove_style_class_name('di-fill-icon-on');
        // ... and the percentage at the top once the fill gets there
        if (this._value > 0.8)
            this.actor.add_style_class_name('di-fill-full');
        else
            this.actor.remove_style_class_name('di-fill-full');
    }
}
