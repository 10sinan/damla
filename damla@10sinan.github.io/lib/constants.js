// Fixed values. Everything a user may want to change lives in GSettings
// (schemas/*.gschema.xml, edited with tools/damla-config).

import Clutter from 'gi://Clutter';

export const LOG_PREFIX = '[damla]';

// Geometry (logical pixels)
export const PANEL_INSET = 2;        // the open island's content starts this far below the top edge
export const SHOULDER = 9;           // an island hangs from the top edge: width of its concave shoulders
export const BORDER = 2;             // 2 * border width of .di-island
export const COMPACT_MIN_W = 60;
export const EXPANDED_MIN_W = 300;
export const ACTIVITY_MIN_W = 200;
export const SLOT_MARGIN = 20;       // extra panel space reserved around the pill: half on each side, holds a shoulder
export const EXPANDED_RADIUS = 26;   // radius = min(EXPANDED_RADIUS, height / 2), every frame
export const FLOAT_H = 34;           // height when there is no panel slot
export const FLOAT_GAP = 6;
export const SCREEN_MARGIN = 4;
export const HIT_SLACK_X = 4;
export const EXIT_SLACK = 8;         // an open island keeps hover this far outside its edge (hysteresis: entering needs the pill, leaving needs this much more)

// Timing (ms) that is not user-configurable
export const HOVER_INTENT_MS = 60;     // the pointer must stay this long before the island opens (a brush-by does nothing)
export const MIN_OPEN_MS = 250;        // an island that just opened is not collapsed before this (no half-open twitch)
export const LEAVE_STREAK_MS = 900;    // leaving again within this long of the last leave = hand jitter at the edge: wait longer
export const COLLAPSE_MS = 260;                // island collapse (opening length is the user's `animation-duration`)
export const PILL_RESIZE_MS = 400;             // the closed pill's glide to a new width (Claude project name)
export const SPRING_DAMPING = 0.74;            // < 1: a small bounce when opening ('spring' setting)
export const SPRING_DAMPING_COLLAPSE = 0.92;
export const MORPH_BLUR = 14;                  // px, content blur at the start of a morph
export const MORPH_BLUR_SHARE = 0.8;           // blur fades over this share of the animation duration
export const FADE_IN_DELAY_MS = 90;    // incoming island content waits for the outgoing one to leave
export const REBUILD_DEBOUNCE_MS = 150;
export const ACTIVITY_LEAVE_MS = 1500;  // activity paused by hover ends this long after leaving
export const OSD_DURATION_MS = 1500;

// Setting auto-hide: the pill comes out of the edge as a drop and spreads, and goes the same way back
export const DROP_W = 30;
export const DROP_OVER = 12;           // the drop hangs this much lower than the closed pill
export const EXPAND_MS = 420;          // default of `animation-duration`; the two below grow and shrink with that setting
export const DROP_MS = 620;            // spring lengths; each part is cut short at 80 % by the next
export const SPREAD_MS = 460;

// The body: dark at the screen edge, clearer and lit towards the bottom. These are the values at
// glass-strength 60, its default; 0 is solid. The open island lies over windows: a bit more opaque.
export const HANG_STRENGTH = 60;
export const HANG_TOP_ALPHA = 0.88;
export const HANG_BOTTOM_ALPHA = 0.66;
export const OPEN_BOTTOM_ALPHA = 0.75;
export const HANG_BOTTOM_LIGHT = 0.20;         // share of white mixed in at the bottom
export const OPEN_BOTTOM_LIGHT = 0.10;
export const HANG_GLOW = 0.42;                 // light along the bottom edge
export const HANG_GLOW_HOVER = 1.25;           // it brightens a little while hovered
// Liquid glass (setting liquid-glass): the open island, lib/glass.js; the look comes from the liquid-glass-* settings
export const GLASS_REFRACTION_PX_PER_STEP = 0.64;   // liquid-glass-refraction 0..100 -> 0..64 px
export const GLASS_MIN_MARGIN = 16;            // px of backdrop always kept around the pill
export const GLASS_SATURATION = 1.25;          // backdrop vibrancy
export const GLASS_LIGHT_HOVER = 1.3;          // rim highlights brighten while hovered
export const GLASS_BLEND_PX = 40;              // the open look (glass, OPEN_*) is all there this much taller than closed

// Meter bar widths
export const BAR_W_TILE = 58;
export const BAR_W_OSD = 200;

// ---------------------------------------------------------------------------
// Motion: ONE place for every animation length (ms) and easing. Animations of the
// same kind use the same entry, so the interface moves with one rhythm.
// (Dwell times - how long a popup stays - are not animations; they stay with their feature.)
//
//   kind        what                                             duration      easing
//   fade in     something appears / gets bright                 FADE_IN_MS    EASE_FADE
//   fade out    something goes away                             FADE_OUT_MS   EASE_FADE
//   slide in    a panel / row / page slides + fades in          SLIDE_IN_MS   EASE_SLIDE
//   snap        a small control moves (switch knob)             SNAP_MS       EASE_SLIDE
//   pop         scale-up with a little overshoot                POP_MS        EASE_POP
//   glide       a value moves (bars, ring, progress)            GLIDE_MS      EASE_SLIDE
//   colour      palette / tint changes                          COLOUR_MS     EASE_FADE
//   text swap   old text leaves, new text arrives               TEXT_OUT_MS / TEXT_IN_MS
//   live        follows a control that is being dragged         LIVE_MS       EASE_FADE
//   press       button shrinks while held / springs back        PRESS_MS / SNAP_MS  EASE_FADE / EASE_POP
//   swing       a skip icon jumps its way, swings and settles   SWING_MS      EASE_FADE, then EASE_LOOP
//   turn        the card's cover turns over to the next one     TURN_OUT_MS / TURN_IN_MS  EASE_LEAVE / EASE_POP
//   alert       warn/crit icon pulses a few times               ALERT_UP_MS / ALERT_DOWN_MS  EASE_FADE / EASE_LOOP
//   ambient     endless slow loops (flow, glow, pulse)          AMBIENT_*     EASE_LOOP
// ---------------------------------------------------------------------------
export const FADE_IN_MS = 220;
export const FADE_OUT_MS = 120;
export const SLIDE_IN_MS = 260;
export const SNAP_MS = 200;
export const POP_MS = 400;
export const GLIDE_MS = 500;
export const COLOUR_MS = 700;
export const TEXT_OUT_MS = 150;
export const TEXT_IN_MS = 340;
export const LIVE_MS = 120;
export const PRESS_MS = 80;
export const SWING_MS = 520;            // the whole swing, all its steps
export const ALERT_UP_MS = 160;
export const ALERT_DOWN_MS = 220;
export const FLASH_MS = 340;
export const COVER_FADE_MS = 460;
export const TURN_OUT_MS = 210;
export const TURN_IN_MS = 380;
export const AMBIENT_SLOW_MS = 4800;
export const AMBIENT_PULSE_MS = 1700;
export const AMBIENT_ICON_MS = 700;
// Expanded island: rows glide in one after the other (a slide-in per row)
export const STAGGER_MS = SLIDE_IN_MS;
export const STAGGER_STEP_MS = 45;     // delay between rows
export const STAGGER_RISE = 10;        // px each row rises from

export const EASE_FADE = Clutter.AnimationMode.EASE_OUT_QUAD;
export const EASE_SLIDE = Clutter.AnimationMode.EASE_OUT_CUBIC;
export const EASE_POP = Clutter.AnimationMode.EASE_OUT_BACK;
export const EASE_LEAVE = Clutter.AnimationMode.EASE_IN_QUAD;
export const EASE_LOOP = Clutter.AnimationMode.EASE_IN_OUT_SINE;
export const EASE_COLOUR_TIMELINE = Clutter.AnimationMode.EASE_IN_OUT_QUAD;
