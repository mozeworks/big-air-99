import * as THREE from 'three';

// Draw everything there is once while the game is loading: the bear, the
// rescue helicopter, the finish party, all of it, whether it's hidden or
// behind the camera. The first time a graphics card draws a new kind of thing
// it stops to get ready for it, and that used to land in the middle of a run.
export function warmUp(renderer, scene, camera) {
    const was = [], size = renderer.getSize(new THREE.Vector2());
    (function show(o) {
        // Not a hidden light: that would be a different picture altogether.
        if (o.isLight) return;
        let lit = false;
        if (!o.visible) o.traverse(c => { lit ||= c.isLight; });
        if (lit) return;
        was.push([o, o.visible, o.frustumCulled, o.isInstancedMesh ? o.count : 0]);
        o.visible = true;
        o.frustumCulled = false;
        if (o.isInstancedMesh && !o.count) o.count = 1;
        for (const c of o.children) show(c);
    })(scene);
    // Into a corner a few pixels across; the real first frame goes over it.
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, 4, 4);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, size.x, size.y);
    renderer.shadowMap.needsUpdate = true;
    for (const [o, visible, culled, count] of was) {
        o.visible = visible;
        o.frustumCulled = culled;
        if (o.isInstancedMesh) o.count = count;
    }
}
