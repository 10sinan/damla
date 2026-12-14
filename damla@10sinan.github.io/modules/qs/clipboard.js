// Clipboard history (last 10 copies): the "Clipboard" tab of the right island
// (a page in ctx.pages; nothing on the first screen).
// Click an entry to put it back on the clipboard, then paste it yourself.
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {IslandModule} from '../base.js';
import {_, _f} from '../../lib/i18n.js';

function ago(ms) {
    const s = Math.floor((Date.now() - ms) / 1000);
    if (s < 60)
        return _('now');
    if (s < 3600)
        return `${Math.floor(s / 60)} ${_('min')}`;
    return `${Math.floor(s / 3600)} ${_('h')}`;
}

export default class ClipboardModule extends IslandModule {
    static id = 'clipboard';
    static slot = 'main';

    async init() {
        this._store = this.ctx?.services?.clipboard ?? null;
        this.available = !!this._store;   // history switched off in settings -> no section
        this._unsub = this._store?.onChange(() => this._rebuild());
    }

    /** Bento tile (design R5): opens the clipboard page. */
    buildTiles() {
        this._registerPage();
        const box = new St.BoxLayout({style_class: 'di-toggle-inner', x_expand: true});
        box.add_child(new St.Icon({icon_name: 'edit-paste-symbolic', icon_size: 16, y_align: Clutter.ActorAlign.CENTER}));
        const text = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        text.add_child(new St.Label({style_class: 'di-toggle-title', text: _('Clipboard')}));
        this._tileSub = new St.Label({style_class: 'di-toggle-sub', text: '', natural_width: 0, min_width: 0});
        text.add_child(this._tileSub);
        box.add_child(text);
        const tile = new St.Button({style_class: 'di-qs-clip-tile', child: box, can_focus: false,
            accessible_name: _('Clipboard')});
        tile.connect('clicked', () => this.ctx?.pages?.open('clipboard'));
        tile.connect('destroy', () => {
            this._tileSub = null;
        });
        this._syncTile();
        return {clipboard: tile};
    }

    _syncTile() {
        if (this._tileSub)
            this._tileSub.text = _f('%s copies', this._store?.items.length ?? 0);
    }

    _registerPage() {
        this.ctx?.pages?.register({
            id: 'clipboard',
            build: host => host.add_child(this._buildList()),
            onClose: () => {
                this._list = this._scroll = this._clear = null;   // the host destroys the actors
            },
        });
    }

    _buildList() {
        const box = new St.BoxLayout({style_class: 'di-clip', orientation: Clutter.Orientation.VERTICAL});
        const head = new St.BoxLayout({style_class: 'di-clip-head'});
        head.add_child(new St.Label({style_class: 'di-section-title', text: _('CLIPBOARD HISTORY'), x_expand: true,
            y_align: Clutter.ActorAlign.CENTER}));
        this._clear = new St.Button({style_class: 'di-chip', label: _('Clear'), can_focus: false});
        this._clear.connect('clicked', () => this._store?.clear());
        head.add_child(this._clear);
        box.add_child(head);

        this._scroll = new St.ScrollView({style_class: 'di-clip-scroll', overlay_scrollbars: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC});
        this._list = new St.BoxLayout({style_class: 'di-clip-list', orientation: Clutter.Orientation.VERTICAL});
        this._scroll.set_child(this._list);
        box.add_child(this._scroll);
        box.connect('destroy', () => {
            this._list = this._scroll = this._clear = null;
        });
        this._rebuild();
        return box;
    }

    _rebuild() {
        this._syncTile();
        if (!this._list)
            return;
        this._list.destroy_all_children();
        const items = this._store?.items ?? [];
        this._clear.visible = items.length > 0;
        if (!items.length) {
            this._list.add_child(new St.Label({style_class: 'di-notifs-empty', text: _('Things you copy show up here')}));
        }
        for (const item of items)
            this._list.add_child(this._row(item));
        this.ctx?.requestExpandedRelayout?.();
    }

    _row(item) {
        const row = new St.Button({style_class: 'di-clip-row', can_focus: false, x_expand: true});
        const box = new St.BoxLayout({style_class: 'di-clip-row-box', x_expand: true});
        if (item.kind === 'image') {
            const thumb = new St.Icon({style_class: 'di-clip-thumb', gicon: item.thumb, icon_size: 30,
                y_align: Clutter.ActorAlign.CENTER});
            box.add_child(thumb);
        } else {
            box.add_child(new St.Icon({style_class: 'di-clip-kind', icon_name: 'edit-copy-symbolic', icon_size: 14,
                y_align: Clutter.ActorAlign.CENTER}));
        }
        const label = new St.Label({style_class: 'di-clip-text', text: item.kind === 'image' ? _('Image') : item.preview, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        const time = new St.Label({style_class: 'di-clip-time', text: ago(item.at), y_align: Clutter.ActorAlign.CENTER});
        box.add_child(label);
        box.add_child(time);
        row.set_child(box);
        row.connect('clicked', () => {
            this._store?.restore(item);
            this.ctx?.collapse?.();
        });
        return row;
    }

    onShown() {
        this._rebuild();   // refreshes the "2 dk" ages
    }

    destroy() {
        this.ctx?.pages?.unregister('clipboard');
        this._unsub?.();
        this._store = null;
        this._list = this._scroll = this._clear = null;
        super.destroy();
    }
}
