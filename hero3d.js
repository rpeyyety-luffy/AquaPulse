// AquaPulse hero: a slowly turning 3D pot with a plant, a soil sensor and a
// water drop that drips into the soil. Decoration only: it shows no data and
// never talks to the server.
import {
  Scene, PerspectiveCamera, WebGLRenderer, HemisphereLight, DirectionalLight, Mesh, Group,
  CylinderGeometry, SphereGeometry, ConeGeometry, BoxGeometry, TorusGeometry, MeshStandardMaterial,
  ACESFilmicToneMapping, SRGBColorSpace, OrbitControls,
} from './vendor/three-bundle.js';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mat = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, ...extra });

export function mountHero(box) {
  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch (err) {
    box.hidden = true;
    return null;
  }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.setAttribute('aria-hidden', 'true');
  box.appendChild(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(35, 1, 0.1, 50);
  camera.position.set(0, 2.9, 8.2);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.75, 0);
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minPolarAngle = 0.8;
  controls.maxPolarAngle = 1.75;
  controls.autoRotate = !reduceMotion;
  controls.autoRotateSpeed = 1.6;
  controls.addEventListener('start', () => { controls.autoRotate = false; });
  controls.addEventListener('end', () => { setTimeout(() => { controls.autoRotate = !reduceMotion; }, 2500); });

  scene.add(new HemisphereLight('#ffffff', '#3d5a4a', 2.0));
  const key = new DirectionalLight('#fff2d6', 2.6);
  key.position.set(4, 7, 5);
  scene.add(key);
  const rim = new DirectionalLight('#7be0ae', 1.4);
  rim.position.set(-5, 3, -4);
  scene.add(rim);

  const model = new Group();
  scene.add(model);
  // pot
  const pot = new Mesh(new CylinderGeometry(1.0, 0.72, 1.3, 48), mat('#c0623e', { roughness: 0.85 }));
  pot.position.y = 0.65;
  const lip = new Mesh(new CylinderGeometry(1.08, 1.08, 0.18, 48), mat('#a9532f', { roughness: 0.85 }));
  lip.position.y = 1.27;
  const soil = new Mesh(new CylinderGeometry(0.98, 0.98, 0.06, 48), mat('#4a3220', { roughness: 1 }));
  soil.position.y = 1.24;
  const band = new Mesh(new TorusGeometry(0.88, 0.035, 10, 60), mat('#7be0ae', { emissive: '#1d7a55', emissiveIntensity: 0.5 }));
  band.rotation.x = Math.PI / 2; band.position.y = 0.55;
  model.add(pot, lip, soil, band);

  // plant: stem + broad leaves
  const leafMat = mat('#3c9a4b', { roughness: 0.5 });
  const stem = new Mesh(new CylinderGeometry(0.05, 0.07, 1.7, 10), leafMat);
  stem.position.y = 2.05;
  model.add(stem);
  for (let k = 0; k < 7; k++) {
    const leaf = new Mesh(new SphereGeometry(0.5, 16, 10), leafMat);
    leaf.geometry.translate(0, 0, 0.5);
    leaf.scale.set(0.34, 0.05, 0.95 - k * 0.07);
    leaf.position.y = 1.45 + k * 0.2;
    leaf.rotation.set(0.5 - k * 0.04, k * 2.3, 0, 'YXZ');
    model.add(leaf);
  }
  const bud = new Mesh(new SphereGeometry(0.13, 14, 10), mat('#7be0ae', { emissive: '#2c8f63', emissiveIntensity: 0.4 }));
  bud.position.y = 2.95;
  model.add(bud);

  // soil sensor
  const sensor = new Group();
  const board = new Mesh(new BoxGeometry(0.36, 0.26, 0.03), mat('#1f3f8f'));
  board.position.y = 1.6;
  sensor.add(board);
  [-0.09, 0.09].forEach(dx => {
    const prong = new Mesh(new BoxGeometry(0.05, 0.6, 0.015), mat('#d9c37a', { metalness: 0.6, roughness: 0.3 }));
    prong.position.set(dx, 1.25, 0);
    sensor.add(prong);
  });
  const led = new Mesh(new SphereGeometry(0.03, 8, 6), mat('#2bd46b', { emissive: '#2bd46b', emissiveIntensity: 1 }));
  led.position.set(0.12, 1.68, 0.02);
  sensor.add(led);
  sensor.position.set(0.55, 0, 0.45);
  sensor.rotation.y = -0.6;
  model.add(sensor);

  // floating water drop (sphere + cone = teardrop) and small drips
  const waterMat = mat('#3d9bff', { roughness: 0.08, metalness: 0.1, emissive: '#1b5fb0', emissiveIntensity: 0.35, transparent: true, opacity: 0.92 });
  const drop = new Group();
  const ball = new Mesh(new SphereGeometry(0.32, 32, 24), waterMat);
  const tip = new Mesh(new ConeGeometry(0.28, 0.5, 32, 1, true), waterMat);
  tip.position.y = 0.36;
  drop.add(ball, tip);
  drop.position.set(-0.75, 3.35, 0.2);
  scene.add(drop);
  const drips = [0, 1, 2].map(() => {
    const d = new Mesh(new SphereGeometry(0.07, 12, 10), waterMat);
    scene.add(d);
    return d;
  });
  const ripple = new Mesh(new TorusGeometry(0.2, 0.015, 8, 40), mat('#9fd0ff', { transparent: true, opacity: 0.8 }));
  ripple.rotation.x = Math.PI / 2;
  ripple.position.set(-0.6, 1.29, 0.15);
  scene.add(ripple);

  function resize() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.z = w / h < 1 ? 10.2 : 8.2;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(box);
  resize();

  let visible = true, raf = 0;
  function frame() {
    raf = 0;
    if (!visible || document.hidden) return;
    const t = performance.now() / 1000;
    controls.update();
    if (!reduceMotion) {
      drop.position.y = 3.35 + Math.sin(t * 1.6) * 0.12;
      drop.rotation.y = t * 0.6;
      drips.forEach((d, k) => {
        const u = (t * 0.7 + k / 3) % 1;
        d.position.set(-0.72 + Math.sin(k) * 0.05, 2.95 - u * 1.65, 0.18);
        d.scale.setScalar(1 - u * 0.4);
      });
      const r = (t * 0.7) % 1;
      ripple.scale.setScalar(0.5 + r * 2.2);
      ripple.material.opacity = 0.8 * (1 - r);
      model.children.forEach(c => { if (c.geometry && c.geometry.type === 'SphereGeometry' && c !== bud) c.rotation.z = Math.sin(t * 1.3 + c.position.y * 3) * 0.04; });
      led.material.emissiveIntensity = 0.6 + Math.sin(t * 4) * 0.4;
    } else {
      drips.forEach(d => { d.visible = false; });
      ripple.visible = false;
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  const wake = () => { if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame); };
  new IntersectionObserver(es => { visible = es[0].isIntersecting; wake(); }).observe(box);
  document.addEventListener('visibilitychange', wake);
  wake();
  box.classList.add('ready');
  return {};
}
