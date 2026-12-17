// Which level this page is: the big-air run (default) or the halfpipe
// (?level=pipe). The terrain, physics and finish are all built from module
// constants, so switching levels reloads the page with the other one.
const params = new URLSearchParams(location.search);
export const LEVEL = params.get('level') === 'pipe' ? 'pipe' : 'bigair';
export const IS_PIPE = LEVEL === 'pipe';

// Finishing the big-air run unlocks the halfpipe.
const UNLOCK_KEY = 'snowboard.unlocked.pipe';
export function pipeUnlocked() {
    try { return localStorage.getItem(UNLOCK_KEY) === '1' || params.has('unlock'); } catch { return false; }
}
export function unlockPipe() {
    const fresh = !pipeUnlocked();
    try { localStorage.setItem(UNLOCK_KEY, '1'); } catch { }
    return fresh;
}

// Reload into another level, keeping the other query options (stance etc.).
export function goToLevel(level) {
    const p = new URLSearchParams(location.search);
    if (level === 'pipe') p.set('level', 'pipe'); else p.delete('level');
    const q = p.toString();
    location.href = location.pathname + (q ? '?' + q : '');
}

// Best score is kept per level.
export const BEST_KEY = IS_PIPE ? 'snowboard.best.pipe' : 'snowboard.best';
