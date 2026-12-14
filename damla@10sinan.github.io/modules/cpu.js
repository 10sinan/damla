import {IslandModule} from './base.js';
import {Meter} from '../lib/widgets.js';
import {_} from '../lib/i18n.js';
import {readText, parseCpuStat, cpuUsage, severity} from '../lib/proc.js';

export default class CpuModule extends IslandModule {
    static id = 'cpu';
    static background = true;

    async init() {
        this._prev = parseCpuStat(await readText('/proc/stat', this.cancellable));
    }

    buildCompact() {
        this._compact = new Meter({accent: this.accent, title: 'CPU', compact: true});
        return this._compact.actor;
    }

    buildExpanded() {
        const h = this.ctx?.history;
        this._tile = new Meter({accent: this.accent, title: 'CPU', bar: false,
            graph: h ? {height: 64, source: () => h.series('cpu'), max: () => 1} : null});
        this._tile.actor.add_style_class_name('di-tile-graph');
        return this._tile.actor;
    }

    async tick() {
        const cur = parseCpuStat(await readText('/proc/stat', this.cancellable));
        const usage = cpuUsage(this._prev, cur);
        this._prev = cur;
        if (usage === null)
            return;
        this.ctx?.history?.push('cpu', usage);
        const text = `${Math.round(usage * 100)}%`;
        const sev = severity(usage, 0.6, 0.85);
        this._compact?.update(text, usage, sev);
        this._tile?.update(text, usage, sev, _('last minute'));
    }

    destroy() {
        this._compact = null;
        this._tile = null;
        super.destroy();
    }
}
