// Volume + brightness: two tall fill tiles on the bento grid (lib/widgets.js FillSlider).
// The "Sound" page (in ctx.pages, opened by the volume tile's ›) has a volume slider
// (GNOME's own Slider), the sound output chooser and the per-app volumes (audio.js / mixer.js).
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Volume from 'resource:///org/gnome/shell/ui/status/volume.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';

import {IslandModule} from '../base.js';
import {_} from '../../lib/i18n.js';
import {FillSlider} from '../../lib/widgets.js';
import AudioSection from './audio.js';
import MixerSection from './mixer.js';

function volumeIcon(frac, muted) {
    if (muted || frac <= 0)
        return 'audio-volume-muted-symbolic';
    if (frac < 0.34)
        return 'audio-volume-low-symbolic';
    if (frac < 0.67)
        return 'audio-volume-medium-symbolic';
    return 'audio-volume-high-symbolic';
}

export default class SlidersModule extends IslandModule {
    static id = 'sliders';
    static slot = 'main';

    async init() {
        this._control = Volume.getMixerControl();
        this._streamIds = [];
        this._controlIds = [
            this._control.connect('default-sink-changed', () => this._bindStream()),
            this._control.connect('state-changed', () => this._bindStream()),
        ];
        this._audio = new AudioSection(this.ctx, () => this.ctx?.requestExpandedRelayout?.());
        this._mixer = new MixerSection(this.ctx, () => this.ctx?.requestExpandedRelayout?.());
        await Promise.all([this._audio.init(), this._mixer.init()]);
        this._pageVol = null;
        this._manager = Main.brightnessManager ?? null;
        this._managerId = this._manager?.connect('changed', () => this._bindScale()) ?? 0;
    }

    _slider(onChange) {
        const slider = new Slider(0);
        slider.add_style_class_name('di-slider');
        slider.x_expand = true;
        slider.y_align = Clutter.ActorAlign.CENTER;
        slider.set_style(`-barlevel-active-background-color: ${this.accent};`);
        slider.connect('notify::value', () => {
            if (!this._syncing)
                onChange(slider.value);
        });
        // Dragging may leave the island's area: keep it open meanwhile.
        slider.connect('drag-begin', () => this.ctx?.holdOpen?.(true));
        slider.connect('drag-end', () => this.ctx?.holdOpen?.(false));
        return slider;
    }

    _row(iconButton, slider, pct) {
        const row = new St.BoxLayout({style_class: 'di-slider-row'});
        row.add_child(iconButton);
        row.add_child(slider);
        row.add_child(pct);
        return row;
    }

    /** [mute icon] ───●── 58% : one volume row, bound to the default sink. */
    _volumeRow() {
        const icon = new St.Icon({icon_name: 'audio-volume-high-symbolic', icon_size: 16});
        const mute = new St.Button({style_class: 'di-icon-button', child: icon, can_focus: false});
        mute.connect('clicked', () => {
            if (this._stream)
                this._stream.change_is_muted(!this._stream.is_muted);
        });
        const slider = this._slider(v => {
            const s = this._stream;
            if (!s)
                return;
            s.volume = v * this._control.get_vol_max_norm();
            if (s.is_muted && v > 0)
                s.change_is_muted(false);
            s.push_volume();
        });
        const pct = new St.Label({style_class: 'di-slider-pct', y_align: Clutter.ActorAlign.CENTER});
        return {row: this._row(mute, slider, pct), slider, icon, pct};
    }

    /** Two tall fill tiles (design R5): volume (› opens the Sound page) and brightness. */
    buildTiles() {
        const hold = v => this.ctx?.holdOpen?.(v);
        this._vol = new FillSlider({
            iconName: 'audio-volume-high-symbolic',
            onDrag: hold,
            onChange: v => {
                const s = this._stream;
                if (!s)
                    return;
                s.volume = v * this._control.get_vol_max_norm();
                if (s.is_muted && v > 0)
                    s.change_is_muted(false);
                s.push_volume();
            },
            more: {name: _('Sound'), onClick: () => this.ctx?.pages?.open('sound')},
        });
        // brightness (only with a controllable backlight)
        this._light = new FillSlider({
            iconName: 'display-brightness-symbolic',
            onDrag: hold,
            onChange: v => {
                if (this._scale)
                    this._scale.value = v;
            },
        });

        this.ctx?.pages?.register({
            id: 'sound',
            build: host => this._buildSoundPage(host),
            onClose: () => {
                this._pageVol = null;   // the host destroys the actors; the sections clean up on destroy
            },
        });

        this._vol.actor.connect('destroy', () => {
            this.ctx?.pages?.unregister('sound');
            this._vol = this._light = null;
        });
        this._bindStream();
        this._bindScale();
        return {volume: this._vol.actor, brightness: this._light.actor};
    }

    // ------------------------------------------------------------ sound page

    _buildSoundPage(host) {
        this._pageVol = this._volumeRow();
        host.add_child(this._pageVol.row);
        host.add_child(this._audio.build());
        host.add_child(this._mixer.build());
        this._syncVolume();
    }

    onShown() {
        this._audio?.onShown();
    }

    _bindStream() {
        if (this._stream) {
            for (const id of this._streamIds)
                this._stream.disconnect(id);
        }
        this._streamIds = [];
        this._stream = this._control?.get_default_sink() ?? null;
        if (this._stream) {
            this._streamIds = ['notify::volume', 'notify::is-muted']
                .map(sig => this._stream.connect(sig, () => this._syncVolume()));
        }
        this._syncVolume();
    }

    _syncVolume() {
        if (!this._vol)
            return;
        const s = this._stream;
        const frac = s ? Math.min(1, s.volume / this._control.get_vol_max_norm()) : 0;
        const muted = !s || s.is_muted;
        const rows = [{slider: this._vol, icon: this._vol.icon, pct: this._vol.label}, this._pageVol].filter(Boolean);
        this._syncing = true;
        for (const r of rows) {
            r.slider.value = muted ? 0 : frac;
            r.icon.icon_name = volumeIcon(frac, muted);
            r.pct.text = s ? (muted ? _('muted') : `${Math.round(frac * 100)}%`) : '–';
        }
        this._syncing = false;
    }

    _bindScale() {
        if (this._scale && this._scaleId)
            this._scale.disconnect(this._scaleId);
        this._scale = this._manager?.globalScale ?? null;
        this._scaleId = this._scale?.connect('notify::value', () => this._syncLight()) ?? 0;
        this._syncLight();
    }

    _syncLight() {
        if (!this._light)
            return;
        this._light.actor.visible = !!this._scale;
        if (!this._scale)
            return;
        this._syncing = true;
        this._light.value = this._scale.value;
        this._syncing = false;
        this._light.label.text = `${Math.round(this._scale.value * 100)}%`;
    }

    destroy() {
        if (this._stream) {
            for (const id of this._streamIds)
                this._stream.disconnect(id);
        }
        for (const id of this._controlIds ?? [])
            this._control.disconnect(id);
        if (this._scale && this._scaleId)
            this._scale.disconnect(this._scaleId);
        if (this._manager && this._managerId)
            this._manager.disconnect(this._managerId);
        this._audio?.destroy();
        this._mixer?.destroy();
        this._audio = this._mixer = null;
        this._stream = this._control = this._scale = this._manager = null;
        this._vol = this._light = this._pageVol = null;
        super.destroy();
    }
}
