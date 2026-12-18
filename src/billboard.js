export const AD_ASPECT = 826 / 1024;   // of assets/moseley-method.webp, height / width
const INK = '#140d1c';

// The MOSELEY billboard's backing: the rider (assets/moseley-method.webp, the
// game's own rig mid-method) stands in front of the right-hand side of it.
export function drawAd() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 400;
    const g = canvas.getContext('2d');
    // Sunburst from behind him.
    g.fillStyle = '#16b4e6'; g.fillRect(0, 0, 1024, 400);
    g.fillStyle = '#4fd0f5';
    for (let i = 0; i < 18; i++) {
        const a = i / 18 * Math.PI * 2, w = Math.PI / 36;
        g.beginPath(); g.moveTo(680, 232);
        for (const b of [a - w, a + w]) g.lineTo(680 + Math.cos(b) * 1200, 232 + Math.sin(b) * 1200);
        g.fill();
    }
    g.fillStyle = '#ffffff';
    for (let y = 0, r = 0; y < 400; y += 15, r++) for (let x = r % 2 * 8; x < 1024; x += 16) {
        const s = Math.max(0, (y - 210) / 190) * 6;
        if (s > 0.5) { g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); }
    }
    const type = (text, x, y, size, fill, w) => {
        g.save(); g.translate(x, y); g.rotate(-0.05); g.transform(1, 0, -0.18, 1, 0, 0);
        g.font = `900 ${size}px Impact, 'Arial Black', sans-serif`;
        g.textBaseline = 'middle'; g.lineJoin = 'round';
        g.strokeStyle = INK; g.lineWidth = size * 0.2; g.strokeText(text, 3, 4, w);
        g.fillStyle = fill; g.fillText(text, 0, 0, w);
        g.restore();
    };
    type('MOSELEY', 44, 104, 138, '#ffffff', 490);
    type('SNOWBOARDS', 40, 206, 62, '#ffe62e', 330);
    type('GO BIG. STOMP IT.', 34, 290, 34, '#ffffff', 300);
    type('WALK AWAY.', 30, 336, 34, '#ffffff', 300);
    g.strokeStyle = INK; g.lineWidth = 14; g.strokeRect(7, 7, 1010, 386);
    return canvas;
}
