// Run: gjs -m tests/poster.test.js
import {backdropRgba, isAppIcon, posterCoverRgba, sameCover} from '../damla@10sinan.github.io/lib/poster.js';

let failures = 0;
const check = (name, cond, detail = '') => {
    print(`  ${cond ? 'ok  ' : 'FAIL'} ${name} ${cond ? '' : detail}`);
    if (!cond)
        failures++;
};

// size x size image of one colour, `ch` channels
function solid(rgb, size, ch = 3) {
    const px = new Uint8Array(size * size * ch);
    for (let i = 0; i < size * size; i++) {
        px.set(rgb, i * ch);
        if (ch === 4)
            px[i * ch + 3] = 255;
    }
    return px;
}
const at = (buf, w, x, y) => Array.from(buf.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));

print('sameCover');
{
    const tiny = (rgb, ch = 3) => ({pixels: solid(rgb, 16, ch), ch, stride: 16 * ch});
    check('same picture, other file (alpha, slightly other levels)', sameCover(tiny([200, 40, 30]), tiny([203, 38, 33], 4)));
    check('another picture', !sameCover(tiny([200, 40, 30]), tiny([30, 90, 230])));
    check('no cover on one side', !sameCover(null, tiny([0, 0, 0])) && !sameCover(tiny([0, 0, 0]), undefined));
}

print('backdropRgba');
{
    const red = solid([255, 0, 0], 16);
    check('backdrop size', backdropRgba(red, 3, 48, 16, 40, 10, 0, 0).length === 40 * 10 * 4);

    const flat = backdropRgba(solid([200, 100, 50], 16), 3, 48, 16, 40, 10, 0, 0.35);
    const c = at(flat, 40, 20, 5);
    const near = (a, b) => Math.abs(a - b) <= 1;
    check('backdrop flat colour, darkened', near(c[0], 130) && near(c[1], 65) && near(c[2], 33) && c[3] === 255,
        JSON.stringify(c));

    // left half black, right half white
    const half = new Uint8Array(16 * 16 * 3);
    for (let y = 0; y < 16; y++) {
        for (let x = 8; x < 16; x++)
            half.set([255, 255, 255], (y * 16 + x) * 3);
    }
    const ramp = backdropRgba(half, 3, 48, 16, 64, 8, 0, 0);
    const row = Array.from({length: 64}, (_, x) => at(ramp, 64, x, 4)[0]);
    const monotone = row.every((v, i) => i === 0 || v >= row[i - 1]);
    check('backdrop is smooth (never drops)', monotone, JSON.stringify(row));
    check('backdrop is smooth (a soft ramp)', new Set(row).size >= 10, `${new Set(row).size} distinct values`);

    // a white cover: darkened further, so its average brightness stays under maxLuma
    const white = backdropRgba(solid([255, 255, 255], 16), 3, 48, 16, 40, 10, 0, 0.35, 0.4);
    const wc = at(white, 40, 20, 5);
    check('light cover darkened to maxLuma', Math.abs(wc[0] - 102) <= 2 && wc[0] === wc[1], JSON.stringify(wc));
    // a dark cover is left at the plain darken
    const dark = backdropRgba(solid([60, 40, 40], 16), 3, 48, 16, 40, 10, 0, 0.35, 0.4);
    check('dark cover keeps the plain darken', Math.abs(at(dark, 40, 20, 5)[0] - 39) <= 1, JSON.stringify(at(dark, 40, 20, 5)));

    // dark top and bottom, white middle stripe: a wide card shows only the middle band,
    // so the cap must judge that band, not the whole cover
    const stripe = new Uint8Array(16 * 16 * 3);
    for (let y = 6; y < 10; y++) {
        for (let x = 0; x < 16; x++)
            stripe.set([255, 255, 255], (y * 16 + x) * 3);
    }
    const band = backdropRgba(stripe, 3, 48, 16, 72, 20, 0, 0.35, 0.35);
    check('cap judges the visible band', at(band, 72, 36, 10)[0] <= 0.35 * 255 + 2, JSON.stringify(at(band, 72, 36, 10)));

    const round = backdropRgba(red, 3, 48, 16, 40, 10, 4, 0);
    check('backdrop corner transparent', at(round, 40, 0, 0)[3] === 0);
    check('backdrop inside opaque', at(round, 40, 4, 4)[3] === 255);
    check('backdrop all four corners', at(round, 40, 39, 0)[3] === 0 && at(round, 40, 0, 9)[3] === 0 &&
        at(round, 40, 39, 9)[3] === 0);
}

print('isAppIcon');
{
    // alpha per pixel: a circle (app logo), a square with rounded corners (cover)
    const shape = alpha => {
        const pixels = new Uint8Array(16 * 16 * 4);
        for (let y = 0; y < 16; y++)
            for (let x = 0; x < 16; x++)
                pixels[(y * 16 + x) * 4 + 3] = alpha(x + 0.5, y + 0.5) ? 255 : 0;
        return {pixels, ch: 4, stride: 64};
    };
    check('round logo', isAppIcon(shape((x, y) => Math.hypot(x - 8, y - 8) < 8)));
    const inset = v => Math.max(0, 3 - v, v - 13);
    check('cover with rounded corners', !isAppIcon(shape((x, y) => Math.hypot(inset(x), inset(y)) < 3)));
    check('opaque cover', !isAppIcon(shape(() => true)) && !isAppIcon({pixels: new Uint8Array(768), ch: 3, stride: 48}));
}

print('posterCoverRgba');
{
    const opaque = solid([10, 200, 30], 20, 4);
    const fade = posterCoverRgba(opaque, 4, 80, 20, 0, 0.55);
    const alpha = x => at(fade, 20, x, 10)[3];
    check('cover fade: left part opaque', [0, 5, 10].every(x => alpha(x) === 255), [0, 5, 10].map(alpha).join());
    check('cover fade: right edge nearly gone', alpha(19) < 30, String(alpha(19)));
    const tail = Array.from({length: 9}, (_, i) => alpha(11 + i));
    check('cover fade: falls steadily', tail.every((v, i) => i === 0 || v < tail[i - 1]), tail.join());
    check('cover keeps its colour', at(fade, 20, 5, 10).slice(0, 3).join() === '10,200,30');

    const corners = posterCoverRgba(opaque, 4, 80, 20, 4, 1);
    check('cover: left corners rounded', at(corners, 20, 0, 0)[3] === 0 && at(corners, 20, 0, 19)[3] === 0);
    check('cover: right corners square', at(corners, 20, 19, 0)[3] === 255 && at(corners, 20, 19, 19)[3] === 255);
}

if (failures) {
    print(`${failures} FAILED`);
    imports.system.exit(1);
}
print('all ok');
