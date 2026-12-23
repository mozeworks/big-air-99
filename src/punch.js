import * as THREE from 'three';

// An arm throwing a punch at a point in the world: cocked, out, and back.
// t runs 0..1 through it; it lands at PUNCH_LANDS. Added on top of whatever
// pose the rider is in.
export const PUNCH_LANDS = 0.16;
const _at = new THREE.Vector3(), _from = new THREE.Vector3();
const ease01 = k => k * k * (3 - 2 * k);

export function throwPunch(rider, root, target, t) {
    if (t >= 1) return;
    const at = _at.copy(target);
    root.updateMatrixWorld();
    rider.rig.worldToLocal(at);
    const side = at.z < 0 ? 'l' : 'r', p = rider.pose, z = side === 'l' ? -0.2 : 0.2;
    const from = _from.set(p.hip[0] + 0.05, p.hip[1] + 0.48, p.hip[2] + z);
    at.sub(from).normalize();
    const out = t < PUNCH_LANDS ? -0.35 * t / PUNCH_LANDS : t < 0.42 ? 1 : 1 - (t - 0.42) / 0.58;
    const k = t < 0.42 ? 1 : 1 - ease01((t - 0.42) / 0.58), hand = p[side + 'Hand'], reach = 0.2 + 0.46 * Math.max(-0.4, out);
    hand[0] += (from.x + at.x * reach - hand[0]) * k;
    hand[1] += (from.y + at.y * reach - hand[1]) * k;
    hand[2] += (from.z + at.z * reach - hand[2]) * k;
    p[side + 'Grab'] = 0;
    p.twist += (side === 'l' ? 1 : -1) * 0.35 * Math.max(0, out) * k * 0.3;
    // Snap: past the springs that smooth everything else he does.
    for (let i = 0; i < 3; i++) rider._shown[side + 'Hand'][i] = hand[i];
}
