// Which level this page is: the big-air run (default), the halfpipe
// (?level=pipe), deep powder in the redwoods (?level=powder) or the indoor park
// (?level=warehouse). The terrain,
// physics and finish are all built from module constants, so switching levels
// reloads the page with the other one.
const params = new URLSearchParams(location.search);
// In order: finishing one opens the next.
export const LEVELS = [
    { id: 'bigair', name: 'Big Air' },
    { id: 'pipe', name: 'Halfpipe', next: 'SUPERPIPE' },
    { id: 'powder', name: 'Deep Powder', next: 'DEEP POWDER' },
    { id: 'warehouse', name: 'Warehouse', next: 'THE WAREHOUSE' },
];
export const LEVEL = LEVELS.some(l => l.id === params.get('level')) ? params.get('level') : 'bigair';
export const IS_BIGAIR = LEVEL === 'bigair', IS_PIPE = LEVEL === 'pipe', IS_POWDER = LEVEL === 'powder', IS_WAREHOUSE = LEVEL === 'warehouse';
export const LEVEL_INDEX = LEVELS.findIndex(l => l.id === LEVEL);
export const NEXT_LEVEL = LEVELS[LEVEL_INDEX + 1] ?? null;

// Best score is kept per level.
const bestKey = id => id === 'bigair' ? 'snowboard.best' : `snowboard.best.${id}`;
export const BEST_KEY = bestKey(LEVEL);

const unlockKey = id => `snowboard.unlocked.${id}`;
export function unlocked(id) {
    const i = LEVELS.findIndex(l => l.id === id);
    if (i <= 0 || id === LEVEL || params.has('unlock')) return true;
    try {
        // Finished the level before it back when it was the last one: that counts.
        return localStorage.getItem(unlockKey(id)) === '1' || (id !== 'pipe' && Number(localStorage.getItem(bestKey(LEVELS[i - 1].id))) > 0);
    } catch { return false; }
}
// Opens level `id`. True if it wasn't open already.
export function unlock(id) {
    const fresh = !unlocked(id);
    try { localStorage.setItem(unlockKey(id), '1'); } catch { }
    return fresh;
}

// Whether this page was opened from another level, rather than fresh.
const HOP_KEY = 'snowboard.hop';
export const cameFromLevel = (() => {
    try {
        const hop = sessionStorage.getItem(HOP_KEY) === '1';
        sessionStorage.removeItem(HOP_KEY);
        return hop;
    } catch { return false; }
})();

// Reload into another level, keeping the other query options (stance etc.).
export function goToLevel(level) {
    const p = new URLSearchParams(location.search);
    if (level === 'bigair') p.delete('level'); else p.set('level', level);
    const q = p.toString();
    try { sessionStorage.setItem(HOP_KEY, '1'); } catch { }
    location.href = location.pathname + (q ? '?' + q : '');
}
