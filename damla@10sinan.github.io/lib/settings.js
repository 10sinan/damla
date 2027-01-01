// GSettings -> plain config snapshot. Islands are rebuilt when settings
// change (see extension.js), so nothing below needs to be live, except the
// liquid glass look (readGlass), which extension.js hands to the islands live.

import {themeFor} from './themes.js';

const HEX = /^#[0-9a-fA-F]{6}$/;

/** The open liquid glass's look; these keys apply live (extension.js GLASS_LIVE_KEYS). */
export function readGlass(settings) {
    return {
        refraction: settings.get_int('liquid-glass-refraction'),
        rim: settings.get_int('liquid-glass-rim'),
        tint: settings.get_int('liquid-glass-tint'),
        blur: settings.get_boolean('liquid-glass-blur'),
        blurRadius: settings.get_int('liquid-glass-blur-radius'),
        highlight: settings.get_int('liquid-glass-highlight'),
        dispersion: settings.get_int('liquid-glass-dispersion'),
    };
}

export function readConfig(settings) {
    const accent = settings.get_string('accent-color');
    const theme = themeFor(settings.get_string('theme'));
    return {
        language: settings.get_string('language'),
        theme,
        centerEnabled: settings.get_boolean('center-enabled'),
        qsEnabled: settings.get_boolean('qs-enabled'),
        statsEnabled: settings.get_boolean('stats-enabled'),

        expandOnHover: settings.get_boolean('expand-on-hover'),
        autoHide: settings.get_boolean('auto-hide'),
        hidePanel: settings.get_boolean('hide-panel'),
        hoverDelay: settings.get_int('hover-expand-delay'),
        leaveDelay: settings.get_int('leave-collapse-delay'),
        autoCollapse: settings.get_int('auto-collapse'),

        expandMs: settings.get_int('animation-duration'),
        claudeRealUsage: settings.get_boolean('claude-real-usage'),
        claudeQuotaAlerts: settings.get_boolean('claude-quota-alerts'),
        claudePermissionButtons: settings.get_boolean('claude-permission-buttons'),
        claudeNotify: settings.get_boolean('claude-notify'),
        claudeAgentsPanel: settings.get_boolean('claude-agents-panel'),
        claudeLimit: settings.get_int('claude-token-limit') * 1000,
        glassStrength: settings.get_int('glass-strength'),
        liquidGlass: settings.get_boolean('liquid-glass'),
        glass: readGlass(settings),
        spring: settings.get_boolean('spring'),
        morphBlur: settings.get_boolean('morph-blur'),

        pollCompact: settings.get_int('poll-compact'),
        pollExpanded: settings.get_int('poll-expanded'),

        centerCompactModules: settings.get_strv('center-compact-modules'),
        centerModules: settings.get_strv('center-modules'),
        qsModules: settings.get_strv('qs-modules'),
        statsModules: settings.get_strv('stats-modules'),
        statsCompactModules: settings.get_strv('stats-compact-modules'),
        events: settings.get_strv('events'),

        accent: HEX.test(accent) ? accent : theme.accent,
        showSeconds: settings.get_boolean('show-seconds'),

        clipboardHistory: settings.get_boolean('clipboard-history'),
        meetingMode: settings.get_boolean('meeting-mode'),
        autoPowerSaver: settings.get_boolean('auto-power-saver'),
        autoPowerSaverLevel: settings.get_int('auto-power-saver-level'),

        osdEnabled: settings.get_boolean('osd-enabled'),
        notificationPreview: settings.get_boolean('notification-preview'),
        screenshotPreview: settings.get_boolean('screenshot-preview'),
        notificationDuration: settings.get_int('notification-duration'),
        musicPopup: settings.get_boolean('music-popup'),
    };
}
