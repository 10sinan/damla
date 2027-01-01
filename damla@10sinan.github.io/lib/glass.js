// Liquid glass body for an open island: a live copy of what is behind the pill
// (windows + wallpaper + top panel), drawn through a shader that makes it read as a
// thick piece of glass instead of a tinted panel with a stroke:
//
//   * refraction: near the edge the backdrop is pulled in from outside the pill, as a
//     rounded glass rim bends light; the flat middle stays undistorted
//   * dispersion: red and blue split a little where the rim bends the most
//   * a light from the top left: a specular band on the rim that faces it, a weaker one
//     on the opposite rim, a hair-thin bright edge and a soft inner glow
//   * the body tint (theme colour, or the album gradient while music plays)
//   * rounded-corner mask with anti-aliasing (Shell.BlurEffect alone is a plain rectangle)
//
// Actor tree (child of the island's root, below the tinted body and the content):
//
//   actor   Clutter.Actor, clip_to_allocation, GlassEffect.   pill + margin on every side
//   └ scene Clutter.Actor, clip_to_allocation, optional Shell.BlurEffect (frosted)
//     ├ Clutter.Clone(global.window_group)   wallpaper + windows
//     ├ Clutter.Clone(overviewGroup)         the overview, while it is shown
//     └ Clutter.Clone(Main.panel)            the bar the island hangs from
//
// In the overview GNOME hides the window group and shows overviewGroup instead
// (workspaces, dash, app grid, search): the glass copies whichever of the two is on screen,
// so an island opened in the overview refracts and frosts the overview behind it.
// The island is top chrome (uiGroup), so none of the sources contains it: no feedback loop.
// Main.panel, not its parent panelBox: Blur my Shell puts its panel blur in panelBox, next
// to Main.panel, and that blur reads the framebuffer it is painted into. Painted a second
// time inside our offscreen buffer it broke the real panel's blur. Without it the clone
// shows the panel's own background (black, or transparent with BMS: then the wallpaper
// from the window group shows through, as it does on screen behind the blur).
//
// The whole thing exists only while the island is open; compact sits on the panel and
// keeps the cheap CSS body. Every look setting (cfg.glass, lib/settings.js) applies live
// through configure(): no rebuild.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as C from './constants.js';

const DECL = `
uniform sampler2D tex;
uniform vec2 size;          // actor size, px (pill + margin on every side)
uniform float margin;       // px of backdrop around the pill
uniform vec4 radius;        // pill corner radii, px (top-left, top-right, bottom-right, bottom-left)
uniform float bevel;        // px, width of the curved rim
uniform float refraction;   // px, how far the very edge reaches out for its backdrop
uniform float dispersion;   // share of the bend by which red and blue split
uniform float saturation;   // backdrop vibrancy
uniform vec4 tint_a;        // body tint, straight rgba
uniform vec4 tint_b;
uniform float tint_horizontal;
uniform vec3 rim_color;
uniform float light;        // highlight strength (brighter on hover)
uniform vec4 sample_box;    // px (x0, y0, x1, y1): part of the actor that is on screen
uniform float shoulder;     // px, 0: a floating pill; else it hangs from the screen edge at its top

// p is centred on the pill, y down; each quadrant takes its own corner's radius
float di_sd(vec2 p, vec2 b, vec4 R) {
    float r = p.x < 0.0 ? (p.y < 0.0 ? R.x : R.w) : (p.y < 0.0 ? R.y : R.z);
    vec2 q = abs(p) - b + vec2(r);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Hanging: the body joined with the space above the edge, rounded where they meet. One
// distance for all of it: a shoulder added as a shape of its own would bend along the seam.
float di_shape(vec2 p, vec2 b, vec4 R) {
    if (shoulder <= 0.0)
        return di_sd(p, b, R);
    float v = p.y + b.y;
    float body = di_sd(vec2(p.x, max(p.y, 0.0)), b, R);
    return max(shoulder, min(body, v)) - length(max(vec2(shoulder - body, shoulder - v), 0.0));
}

vec4 di_tex(vec2 px) {
    return texture2D(tex, clamp(px, sample_box.xy, sample_box.zw) / size);
}
`;

const SRC = `
vec2 px = cogl_tex_coord_in[0].st * size;
vec2 hs = max(size * 0.5 - vec2(margin), vec2(1.0));
vec2 p = px - size * 0.5;
vec4 r = min(radius, vec4(min(hs.x, hs.y)));
float d = di_shape(p, hs, r);
float cover = clamp(0.5 - d, 0.0, 1.0);
float v = p.y + hs.y;                             // px below the top
if (shoulder > 0.0)
    cover = min(cover, clamp(v + 0.5, 0.0, 1.0));   // nothing on a monitor above

// outward normal
vec2 n = vec2(di_shape(p + vec2(0.5, 0.0), hs, r) - di_shape(p - vec2(0.5, 0.0), hs, r),
              di_shape(p + vec2(0.0, 0.5), hs, r) - di_shape(p - vec2(0.0, 0.5), hs, r));
n = n / max(length(n), 0.0001);

float depth = max(-d, 0.0);
float bw = max(1.0, min(bevel, min(hs.x, hs.y)));
float t = clamp(1.0 - depth / bw, 0.0, 1.0);      // 0 in the flat middle .. 1 at the edge
// a rim shaped like a quarter circle: its slope, and so the bend, rises steeply at the edge
float bend = 1.0 - sqrt(1.0 - t * t);
if (shoulder > 0.0)
    bend *= smoothstep(shoulder, 3.0 * shoulder, v);   // or a window below the panel shines in the shoulders
vec2 off = n * (refraction * bend);

vec4 c = di_tex(px + off);
if (dispersion > 0.0 && bend > 0.002) {
    c.r = di_tex(px + off * (1.0 + dispersion)).r;
    c.b = di_tex(px + off * (1.0 - dispersion)).b;
}
float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));
vec3 col = clamp(mix(vec3(luma), c.rgb, saturation), 0.0, 1.0);

vec2 q = clamp((p + hs) / (2.0 * hs), 0.0, 1.0);
vec4 tint = mix(tint_a, tint_b, tint_horizontal > 0.5 ? q.x : q.y);
col = mix(col, tint.rgb, tint.a);

float edge = exp(-depth * depth * 0.7);
if (shoulder > 0.0) {
    // no outline: light along the bottom only, as on the closed pill
    col += rim_color * light * edge * 0.42 * smoothstep(2.0 * hs.y - r.z, 2.0 * hs.y, v);
} else {
    vec2 L = normalize(vec2(-0.45, -0.9));
    float facing = dot(n, L);
    float spec = pow(max(facing, 0.0), 3.0) + 0.5 * pow(max(-facing, 0.0), 3.0);
    float band = smoothstep(0.45, 1.0, t) * (1.0 - smoothstep(0.92, 1.0, t) * 0.5);
    col += rim_color * light * (band * spec * 0.40 + edge * (0.10 + 0.60 * spec));
    col += vec3(light * 0.06 * t * t);
}

cogl_color_out = vec4(min(col, vec3(1.0)), 1.0) * (cover * cogl_color_in.a);
`;

const GlassEffect = GObject.registerClass(
class GlassEffect extends Shell.GLSLEffect {
    constructor(params) {
        super(params);
        this._loc = {};
        for (const name of ['size', 'margin', 'radius', 'bevel', 'refraction', 'dispersion', 'saturation',
            'tint_a', 'tint_b', 'tint_horizontal', 'rim_color', 'light', 'sample_box', 'shoulder'])
            this._loc[name] = this.get_uniform_location(name);
        this._vals = {};
    }

    vfunc_build_pipeline() {
        this.add_glsl_snippet(Cogl.SnippetHook.FRAGMENT, DECL, SRC, true);
    }

    /** Set uniforms; numbers or arrays of 1-4 numbers. Unchanged values are skipped. */
    set(values) {
        let changed = false;
        for (const [name, v] of Object.entries(values)) {
            const arr = Array.isArray(v) ? v : [v];
            const prev = this._vals[name];
            if (prev && prev.length === arr.length && prev.every((x, i) => x === arr[i]))
                continue;
            this._vals[name] = arr;
            const loc = this._loc[name];
            if (loc !== undefined && loc >= 0)
                this.set_uniform_float(loc, arr.length, arr);
            changed = true;
        }
        if (changed)
            this.queue_repaint();
    }
});

/** Shader / blur parameters from the user-facing settings (lib/settings.js, cfg.glass). */
export function glassParams(glass) {
    const refraction = Math.max(0, glass.refraction) * C.GLASS_REFRACTION_PX_PER_STEP;
    return {
        refraction,
        bevel: Math.max(1, glass.rim),
        dispersion: Math.max(0, glass.dispersion) / 250,
        light: Math.max(0, glass.highlight) / 50,
        tint: Math.max(0, Math.min(100, glass.tint)) / 100,
        blurRadius: glass.blur ? Math.max(1, glass.blurRadius) : 0,
        // the rim reaches this far out for its backdrop: keep that much around the pill
        margin: Math.ceil(Math.max(C.GLASS_MIN_MARGIN, refraction + 8)),
    };
}

export class LiquidGlass {
    /** @param {object} glass  cfg.glass (lib/settings.js) */
    constructor(glass) {
        this.actor = new Clutter.Actor({reactive: false, clip_to_allocation: true, visible: false});
        this._scene = new Clutter.Actor({reactive: false, clip_to_allocation: true});
        this.actor.add_child(this._scene);
        this._windows = new Clutter.Clone({source: global.window_group});
        this._overview = new Clutter.Clone({source: Main.layoutManager.overviewGroup, visible: false});
        this._panel = new Clutter.Clone({source: Main.panel});
        this._scene.add_child(this._windows);
        this._scene.add_child(this._overview);
        this._scene.add_child(this._panel);
        // follow GNOME switching between the two (overview shown / hidden)
        this._sourceIds = [global.window_group, Main.layoutManager.overviewGroup].map(a =>
            [a, a.connect('notify::visible', () => this._syncSource())]);
        this._syncSource();
        this._blur = null;
        this._fx = new GlassEffect();
        this.actor.add_effect_with_name('di-liquid-glass', this._fx);
        this._fx.set({saturation: C.GLASS_SATURATION});
        this._geom = null;
        this.configure(glass);
    }

    /** Apply the look settings (live: called again whenever one changes). */
    configure(glass) {
        if (!this.actor)
            return;
        const p = glassParams(glass);
        this._p = p;
        this._fx.set({refraction: p.refraction, bevel: p.bevel, dispersion: p.dispersion, margin: p.margin});
        if (p.blurRadius > 0) {
            if (!this._blur) {
                this._blur = new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR, radius: p.blurRadius, brightness: 1});
                this._scene.add_effect_with_name('di-glass-frost', this._blur);
            } else if (this._blur.radius !== p.blurRadius) {
                this._blur.radius = p.blurRadius;
            }
        } else if (this._blur) {
            this._scene.remove_effect(this._blur);
            this._blur = null;
        }
        if (this._geom)
            this.setGeometry(this._geom);   // the margin may have changed
    }

    /** Copy the overview while it replaces the windows on screen, else the windows. */
    _syncSource() {
        if (!this._overview)
            return;
        const og = Main.layoutManager.overviewGroup;
        const inOverview = og.visible && !global.window_group.visible;
        this._overview.visible = inOverview;
        this._windows.visible = !inOverview;
        if (this._geom)
            this.setGeometry(this._geom);
    }

    get active() {
        return this.actor?.visible ?? false;
    }

    set active(on) {
        if (!this.actor || this.actor.visible === on)
            return;
        // Hidden: the clones paint nothing, so no cost while compact.
        this.actor.visible = on;
        if (on && this._geom)
            this.setGeometry(this._geom);
    }

    /**
     * Follow the pill. Called every morph frame.
     * @param {{x: number, y: number, w: number, h: number, stageX: number, stageY: number, radius: number[], shoulder: number}} g
     *   x / y in the parent's coordinates, stageX / stageY the same corner on the stage;
     *   radius per corner [top-left, top-right, bottom-right, bottom-left] (a number: all four)
     */
    setGeometry(g) {
        this._geom = g;
        if (!this.actor || !this.actor.visible)
            return;
        const M = this._p.margin;
        const w = Math.max(1, g.w + 2 * M), h = Math.max(1, g.h + 2 * M);
        const ox = g.stageX - M, oy = g.stageY - M;   // actor's top-left on the stage
        this.actor.set_position(g.x - M, g.y - M);
        this.actor.set_size(w, h);
        this._scene.set_size(w, h);
        const wg = global.window_group;
        this._windows.set_position(wg.x - ox, wg.y - oy);   // natural size: the clone paints 1:1
        const og = Main.layoutManager.overviewGroup;
        this._overview.set_position(og.x - ox, og.y - oy);
        // its size comes from a constraint (the whole stage), not from its content: the
        // clone's own preferred size would be 0 x 0
        this._overview.set_size(Math.max(1, og.width), Math.max(1, og.height));
        const pb = Main.layoutManager.panelBox, panel = Main.panel;
        this._panel.set_position(pb.x + panel.x - ox, pb.y + pb.translation_y + panel.y - oy);
        this._panel.set_size(Math.max(1, panel.width), Math.max(1, panel.height));
        this._panel.opacity = pb.opacity;   // a clone does not follow its source's parent (setting hide-panel)
        // only sample what is on screen (above the top edge there is nothing to bend in)
        const sw = global.stage.width, sh = global.stage.height;
        const box = [Math.max(0, -ox) + 0.5, Math.max(0, -oy) + 0.5,
            Math.min(w, sw - ox) - 0.5, Math.min(h, sh - oy) - 0.5];
        const rad = Array.isArray(g.radius) ? g.radius : [g.radius, g.radius, g.radius, g.radius];
        this._fx.set({size: [w, h], radius: rad.map(v => Math.max(0, v || 0)), sample_box: box,
            shoulder: g.shoulder ?? 0});
    }

    /** Body tint alpha (0..1) of the open glass. */
    get tint() {
        return this._p?.tint ?? 0.4;
    }

    /**
     * @param {{a: number[], b: number[], horizontal: boolean, rim: number[], hover: boolean}} s
     *   a / b straight rgba 0..1, rim rgb 0..1
     */
    setStyle(s) {
        this._fx?.set({
            tint_a: s.a, tint_b: s.b, tint_horizontal: s.horizontal ? 1 : 0,
            rim_color: s.rim, light: this._p.light * (s.hover ? C.GLASS_LIGHT_HOVER : 1),
        });
    }

    destroy() {
        for (const [a, id] of this._sourceIds ?? [])
            a.disconnect(id);
        this._sourceIds = null;
        this.actor?.destroy();   // children and effects go with it
        this.actor = this._scene = this._windows = this._overview = this._panel = this._fx = this._blur = null;
    }
}
