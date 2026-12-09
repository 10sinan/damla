// Power profiles (power-profiles-daemon): saver / balanced / performance.

/** Every profile, in the order the quick toggle cycles through them. */
export const PROFILE_ORDER = ['power-saver', 'balanced', 'performance'];

/** The profile after `current` among `available`, wrapping around; null when none. */
export function nextProfile(available, current) {
    const order = PROFILE_ORDER.filter(p => available.includes(p));
    if (!order.length)
        return null;
    return order[(order.indexOf(current) + 1) % order.length];
}
