
import * as THREE from 'three';
import DxfParser from 'dxf-parser';

let scene, camera, renderer, group;
let initialized = false;
let animationId = null;

export function initCadViewer() {
    const canvas = document.getElementById('cad-canvas');
    if (!canvas) throw new Error('CAD canvas not found');

    if (initialized) {
        canvas.style.display = 'block';
        return;
    }

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x10291d);

    camera = new THREE.OrthographicCamera(
        -100, 100, 100, -100, 0.1, 100000
    );
    camera.position.set(0, 0, 1000);

    renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false
    });

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    group = new THREE.Group();
    scene.add(group);

    function resize() {
        const width = canvas.clientWidth || window.innerWidth;
        const height = canvas.clientHeight || window.innerHeight;

        renderer.setSize(width, height, false);

        const aspect = width / height;
        const size = 100;

        camera.left = -size * aspect;
        camera.right = size * aspect;
        camera.top = size;
        camera.bottom = -size;

        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
    }

    window.addEventListener('resize', resize);
    resize();

    function animate() {
        animationId = requestAnimationFrame(animate);
        renderer.render(scene, camera);
    }

    animate();

    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    canvas.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch') return;

        dragging = true;
        lastX = event.clientX;
        lastY = event.clientY;
        canvas.setPointerCapture(event.pointerId);
    });

    canvas.addEventListener('pointermove', event => {
        if (!dragging) return;

        camera.position.x -=
            (event.clientX - lastX) / camera.zoom;

        camera.position.y +=
            (event.clientY - lastY) / camera.zoom;

        lastX = event.clientX;
        lastY = event.clientY;
    });

    canvas.addEventListener('pointerup', () => {
        dragging = false;
    });

    canvas.addEventListener('pointercancel', () => {
        dragging = false;
    });

    canvas.addEventListener('wheel', event => {
        event.preventDefault();

        camera.zoom *= event.deltaY < 0 ? 1.12 : 0.89;
        camera.zoom = Math.max(0.02, Math.min(100, camera.zoom));

        camera.updateProjectionMatrix();
    }, { passive: false });

    initialized = true;
}

export async function loadDXF(file) {
    if (!initialized) initCadViewer();

    try {
        const text = await file.text();
        const parser = new DxfParser();
        const data = parser.parseSync(text);

        if (!data || !data.entities) {
            throw new Error('Invalid DXF drawing');
        }

        group.clear();

        const material = new THREE.LineBasicMaterial({
            color: 0x65efa0
        });

        for (const entity of data.entities) {
            let points = [];

            if (entity.type === 'LINE' && entity.vertices?.length >= 2) {
                points = entity.vertices.map(v =>
                    new THREE.Vector3(v.x, v.y, 0)
                );
            }

            if (
                ['LWPOLYLINE', 'POLYLINE'].includes(entity.type)
            ) {
                points = (entity.vertices || []).map(v =>
                    new THREE.Vector3(v.x, v.y, 0)
                );

                if (entity.shape && points.length > 2) {
                    points.push(points[0].clone());
                }
            }

            if (
                ['CIRCLE', 'ARC'].includes(entity.type) &&
                entity.center && Number.isFinite(entity.radius)
            ) {
                const start = entity.type === 'ARC'
                    ? entity.startAngle : 0;

                const end = entity.type === 'ARC'
                    ? entity.endAngle : Math.PI * 2;

                const segments = 96;

                for (let i = 0; i <= segments; i++) {
                    const angle = start + (end - start) * i / segments;

                    points.push(new THREE.Vector3(
                        entity.center.x + entity.radius * Math.cos(angle),
                        entity.center.y + entity.radius * Math.sin(angle),
                        0
                    ));
                }
            }

            if (points.length >= 2) {
                const geometry = new THREE.BufferGeometry()
                    .setFromPoints(points);

                group.add(new THREE.Line(geometry, material));
            }
        }

        const bounds = new THREE.Box3().setFromObject(group);

        if (!bounds.isEmpty()) {
            const center = bounds.getCenter(new THREE.Vector3());
            const size = bounds.getSize(new THREE.Vector3());

            group.position.set(-center.x, -center.y, 0);

            const width = renderer.domElement.clientWidth;
            const height = renderer.domElement.clientHeight;

            const fitScale = Math.min(
                width / Math.max(size.x, 1),
                height / Math.max(size.y, 1)
            ) * 0.85;

            camera.position.set(0, 0, 1000);
            camera.zoom = Math.max(0.02, Math.min(100, fitScale));
            camera.updateProjectionMatrix();
        }

        renderer.render(scene, camera);
        return true;

    } catch (error) {
        console.error('DXF Error:', error);
        throw error;
    }
}
