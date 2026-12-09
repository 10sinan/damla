# Music card poster Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The open music card shows a blurred, darkened copy of the cover as its background and the cover itself on the card's left edge, fading into that background (design A).

**Architecture:** Two pure pixel functions in a new `lib/poster.js` (unit-tested with `gjs -m`) build the RGBA bytes once per track and card size; `modules/music.js` shows them through `St.ImageContent` layers, replacing the tint, flow, glow and pulse layers. No shader, no per-frame effect.

**Tech Stack:** GJS ES modules, St / Clutter / Cogl, GdkPixbuf. Tests: `gjs -m tests/*.test.js`, `tests/headless-smoke.sh`.

**Spec:** `docs/superpowers/specs/2026-12-08-music-card-poster-design.md`

## Global Constraints

- Card height stays as today (the 112 px cover wrapper sets it); the island must not get wider.
- Out of scope, unchanged: compact pill (cover + equalizer), "now playing" popup, player logic, settings. No new setting.
- Card radius 20 px (`.di-music-tint` / `.di-music-flow` today); pictures are built at 2× like `COVER_PX`.
- Fade: the cover's right ~45 % goes from opaque to transparent. Darken: ~35 % black over the backdrop.
- No art: backdrop is today's flat tint (`art?.tint ?? {r: 28, g: 28, b: 32}`), cover area a dark square with the music icon, same fade.
- Accent colour (equalizer, island border, body tint via `_updateBorder`) still comes from the cover.
- Code and comments in English; CHANGELOG entry in Turkish under "Yayımlanmamış" with a `Kontrol:` line.
- Commits only after the user says so (CLAUDE.md).

## Review Focus

- A white / very light cover: title and artist must stay readable → darken is applied; smoke screenshot `music-card` checked by eye with a light cover (Task 3 adds a white cover to the fake player run).
- Track change while the card is open: backdrop must cross-fade, not flash to black → Task 2 keeps an old/new layer pair like `_tintOld/_tintNew`.
- Card resized (island re-measured, glass on/off, overview): backdrop must be rebuilt for the new size, not stretched with distorted corners → Task 2 rebuilds on `notify::allocation` when the size really changes; smoke checks the content size equals the card size.
- No cover / cover fetch fails: card must still build and show the placeholder → Task 3 smoke case without `artUrl`.
- Repeated open/close and disable/enable: no leaked layers or timelines → Task 3 extends the existing disable/enable leak check.

---

### Task 1: Pure poster pixels (`lib/poster.js`)

**Files:**
- Create: `dynamic-island@10sinan.github.io/lib/poster.js`
- Test: `tests/poster.test.js` (same style as `tests/color.test.js`: plain asserts, non-zero exit on failure)

**Interfaces:**
- Produces:
  - `backdropRgba(src, srcCh, srcStride, srcPx, w, h, radius, darken) -> Uint8Array` — `src` is a small square cover (16×16 from `_artFor`'s `tiny`). Cover-fit: the centre band of `src` with aspect `w/h` is sampled **bilinearly** to `w×h` (this smooth upscale *is* the blur). Each channel is multiplied by `1 - darken`. Alpha 255 except the four rounded corners (`radius`, anti-aliased like `roundedRgba` in `lib/color.js`). Output stride `w*4`.
  - `posterCoverRgba(src, srcCh, srcStride, px, radius, fadeFrom) -> Uint8Array` — `src` already `px×px`. Left two corners rounded with `radius` (right corners square). Alpha multiplied by `1` for `x < fadeFrom*px`, then falls linearly to `0` at `x = px`. Output stride `px*4`.

- [ ] **Step 1: Write the failing tests** in `tests/poster.test.js`:
  - `backdrop size`: `backdropRgba(red16, 3, 48, 16, 40, 10, 0, 0).length === 40*10*4`.
  - `backdrop flat colour`: a uniform `(200,100,50)` source with `darken 0.35` gives every pixel `(130,65,33)` ±1 and alpha 255 at the centre.
  - `backdrop is smooth`: source left half black, right half white; along the middle row of a `64×8` result, the red channel never drops from one pixel to the next and has ≥ 10 distinct values (a soft ramp, not a hard edge).
  - `backdrop corners`: with `radius 4`, pixel (0,0) alpha `0`, pixel (4,4) alpha `255`.
  - `cover fade`: `posterCoverRgba(opaque, 4, 80, 20, 0, 0.55)`: alpha at x=0..10 is `255`, at x=19 is `< 30`, and strictly decreasing from x=11 to 19 on the middle row.
  - `cover corners`: with `radius 4` and `fadeFrom 1` (no fade): (0,0) and (0,19) alpha `0`, (19,0) and (19,19) alpha `255` (right corners stay square).
- [ ] **Step 2: Run** `gjs -m tests/poster.test.js` → fails (module missing).
- [ ] **Step 3: Implement** both functions in `lib/poster.js`. Reuse `clamp` from `lib/color.js` if exported; otherwise a local one. No GI imports (must run without Shell).
- [ ] **Step 4: Run** `gjs -m tests/poster.test.js` → all pass; `for t in tests/*.test.js; do gjs -m $t; done` → 0 failures.
- [ ] **Step 5: Commit** (after user approval): `Music card: poster and backdrop pixels (lib/poster.js)`.

### Task 2: Card layout in `modules/music.js`

**Files:**
- Modify: `dynamic-island@10sinan.github.io/modules/music.js` (`_artFor` ~575-600, `_applyArt` ~639, `_paintColors` ~684, `_cardMotion` ~713, `_setTint` ~745, `buildExpanded` ~858-955)
- Modify: `dynamic-island@10sinan.github.io/stylesheet.css` (music block ~624-760)

**Interfaces:**
- Consumes: `backdropRgba`, `posterCoverRgba` from Task 1.
- Produces (used by Task 3's smoke checks): `this._card`, `this._backNew` / `this._backOld` (St.Widget with `St.ImageContent` content), `this._poster` (St.Widget, the left cover), `this._posterPlaceholder` (St.Icon). `this._backSize` = `"WxH"` string of the bytes last built.

- [ ] **Step 1: Art object.** In `_artFor` add `tiny: {pixels, ch, stride}` (from the existing 16×16 `tiny`) and `poster: GdkPixbuf` built as `posterCoverRgba(square scaled to POSTER_PX, …, radius 40, fadeFrom 0.55)` with `POSTER_PX = 224` (112 px at 2×). Keep `pixbuf` only if something else still uses it (the card no longer does).
- [ ] **Step 2: Image helper.** One local function `imageContent(bytes, w, h) -> St.ImageContent` following GNOME Shell's `ui/screenshot.js` (`global.stage.context.get_backend().get_cogl_context()`, `set_bytes(ctx, GLib.Bytes, Cogl.PixelFormat.RGBA_8888, w, h, w*4)`).
- [ ] **Step 3: Layers in `buildExpanded`.** Card children, bottom to top: `_backOld`, `_backNew` (x/y expand, `content_gravity: RESIZE_FILL`), a `di-music-shade` widget (CSS, only for the no-art flat colour and a light top highlight if wanted), then the row. The row's first child is `_poster` (112×112, `content_gravity RESIZE_ASPECT`, no left padding: `.di-music-row` left padding 0, the poster touches the card's left edge) holding `_posterPlaceholder`. Remove `_tintOld/_tintNew`, `_flowA/_flowB`, `_glow`, `coverWrap` and `_cardCover`.
- [ ] **Step 4: Backdrop build.** `_buildBackdrop()` computes `w = round(card.width * scale)`, `h = round(card.height * scale)` (`scale` = `St.ThemeContext.get_for_stage(global.stage).scale_factor`), skips if `"WxH"` equals `_backSize` and the art is the same, otherwise builds `backdropRgba(tiny…, w, h, 20*scale, 0.35)` — or, with no art, a flat tint (one colour) with the same corners — and cross-fades `_backNew` in over `C.COLOUR_MS` like `_setTint` does today. Called from `_applyArt` and from `card.connect('notify::allocation')`.
- [ ] **Step 5: Colours and motion.** `_paintColors` keeps the equalizer, progress and accent; drops flow and glow. `_cardMotion` keeps only what is left (equalizer is separate) — if nothing, delete it and its callers. Play button: `.di-music-play` loses its accent background; same white icon as the others, icon size 20 vs 16. Progress fill `#ffffff`.
- [ ] **Step 6: Cleanup.** The `destroy` handler nulls every new field; nothing removed above is still referenced (`grep -n "_flowA\|_glow\|_tintOld\|_cardCover\|coverWrap" modules/music.js` → no hits).
- [ ] **Step 7: Run** `BODY=tests/smoke-body.sh tests/headless-smoke.sh 3 <dir>` alone (clean `/run/user/$UID/di-wl-test*` first) → `== passed`; open `<dir>/music-card.png` and `music-card-blue.png` and check: cover on the left edge fading into a blurred backdrop, text readable, card height unchanged.
- [ ] **Step 8: Commit** (after user approval): `Music card: blurred cover backdrop, poster cover on the left edge`.

### Task 3: Tests, docs, changelog

**Files:**
- Modify: `tests/smoke-body.sh` (music section ~310-405), `tests/fake-player.py` (only if a third, white cover is needed)
- Modify: `CHANGELOG.md`, README pictures via `tests/docs-shots-body.sh` + `tools/docs-gif.sh`

- [ ] **Step 1: Smoke checks** with `expect` (from `tests/check.sh`):
  - `music card height unchanged`: card height equals the value measured on `main` before this change (measure once, write the number into the expect).
  - `island no wider with the music card`: centre island width equals today's.
  - `backdrop matches the card`: `_backSize` equals `"${w}x${h}"` of the card at scale 1 (headless scale).
  - `poster on the left edge`: `_poster.get_transformed_position()[0]` equals the card's x.
  - `no art`: a track without `mpris:artUrl` → card visible, `_posterPlaceholder.visible === true`.
  - leak check: after the existing disable/enable cycles, no music card actors left (extend the existing leftovers check).
- [ ] **Step 2: Light cover**: add a white cover to the fake player run (third track), screenshot `music-card-white`, check by eye that text is readable.
- [ ] **Step 3: Run** smoke alone → `== passed`; deliberately break one new expect once, see exit 1, revert.
- [ ] **Step 4: Pictures**: `BODY=tests/docs-shots-body.sh tests/headless-smoke.sh 1 /tmp/shots && tools/docs-gif.sh /tmp/shots`; copy `music-card.png`, `islands.png`, `demo.gif` into `docs/img` (the script masks network names and real Claude sessions; check by eye anyway).
- [ ] **Step 5: CHANGELOG** "Yayımlanmamış → Değişenler": one Turkish entry (bulanık kapak zemini, kapak sol kenarda erir, oynat düğmesi sade, nabız ve akan renk kalktı), `Kontrol: tests/smoke-body.sh "music"`, `tests/poster.test.js`.
- [ ] **Step 6: Commit** (after user approval): `Music card: smoke checks, README pictures, changelog`.
