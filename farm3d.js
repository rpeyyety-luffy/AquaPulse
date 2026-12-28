// AquaPulse 3D view: a live 3D model of our setup (tank, 12V pump, pipes,
// 3 solenoid valves, 3 pots, ESP32 + relay, DHT11), built with Three.js.
// It only DISPLAYS data: soil colour, plant health, labels, water flow and
// rain all come from the same /api/status data as the plant cards. It never
// sends anything to the server and can never water.
import {
  Scene, PerspectiveCamera, WebGLRenderer, Color, Fog, HemisphereLight, DirectionalLight,
  Mesh, Group, BoxGeometry, CylinderGeometry, SphereGeometry, ConeGeometry, TubeGeometry,
  PlaneGeometry, MeshStandardMaterial, MeshBasicMaterial, CurvePath, LineCurve3, Vector3, Vector2,
  Raycaster, InstancedMesh, Object3D, ACESFilmicToneMapping, SRGBColorSpace, PCFShadowMap,
  CanvasTexture, BufferGeometry, Float32BufferAttribute, Points, PointsMaterial, MathUtils, OrbitControls,
} from './vendor/three-bundle.js';

const POT_X = [-0.4, 2.3, 5.0];
const PIPE_Y = 0.3, PIPE_Z = 1.7, RISE_Y = 1.75, SPOUT_Z = 0.5;
const DRY_SOIL = new Color('#c9a36b'), WET_SOIL = new Color('#3a2716'), NO_SOIL = new Color('#9a9a94');
const DRY_LEAF = new Color('#b9a548'), WET_LEAF = new Color('#3c9a4b');
const STATUS_COLOR = { none: '#8a948f', check_sensor: '#d9534f', water: '#2d7fc4', wait: '#e0a030', ok: '#2fa36b' };
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function statusOf(z) {
  if (!z || z.noData) return 'none';
  if (z.status === 'check_sensor') return 'check_sensor';
  if (z.rule === 'R2' || z.rule === 'R4') return 'wait';
  if (z.water || z.status === 'water') return 'water';
  return 'ok';
}

function mat(color, extra = {}) { return new MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.05, ...extra }); }

function textTexture(text, bg, fg, w = 256, h = 96, size = 44) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.font = `bold ${size}px system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function shadow(obj) { obj.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return obj; }

export function mountFarm3D(root) {
  const canvasBox = root.querySelector('.f3-canvas');
  const labelBox = root.querySelector('.f3-labels');
  const playBtn = root.querySelector('[data-f3="play"]');
  const resetBtn = root.querySelector('[data-f3="reset"]');
  const partsBtn = root.querySelector('[data-f3="parts"]');
  const note = root.querySelector('.f3-note');

  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
  } catch (err) {
    root.classList.add('f3-nogl');
    note.textContent = 'Your browser does not support 3D (WebGL), so the 3D view is hidden. Everything else works.';
    return null;
  }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  canvasBox.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const scene = new Scene();
  scene.background = new Color('#dfeee6');
  scene.fog = new Fog('#dfeee6', 22, 40);
  const camera = new PerspectiveCamera(40, 1, 0.1, 100);
  const HOME = { pos: new Vector3(1.2, 6.0, 9.6), target: new Vector3(0.6, 1.0, 0) };
  camera.position.copy(HOME.pos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(HOME.target);
  controls.enableDamping = true;
  controls.minDistance = 5;
  controls.maxDistance = 26;
  controls.maxPolarAngle = 1.4;
  controls.enablePan = false;
  controls.autoRotate = !reduceMotion;
  controls.autoRotateSpeed = 0.5;
  let touched = false;
  controls.addEventListener('start', () => { controls.autoRotate = false; touched = true; });
  // Narrow (phone) screens: move the camera back so the whole board fits.
  const homePos = () => {
    const k = camera.aspect < 1.4 ? Math.min(2.1, 1.4 / camera.aspect) : 1;
    return HOME.pos.clone().sub(HOME.target).multiplyScalar(k).add(HOME.target);
  };

  // ---------- light ----------
  scene.add(new HemisphereLight('#ffffff', '#7a8f6e', 1.6));
  const sun = new DirectionalLight('#fff4dc', 2.4);
  sun.position.set(-6, 12, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 7, bottom: -7, near: 1, far: 30 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // ---------- table / ground ----------
  const ground = new Mesh(new PlaneGeometry(80, 80), mat('#cfe3d4', { roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.3; ground.receiveShadow = true;
  scene.add(ground);
  const board = shadow(new Mesh(new BoxGeometry(13, 0.3, 6.6), mat('#b98a5a', { roughness: 0.85 })));
  board.position.set(0.5, -0.15, 0);
  scene.add(board);

  // ---------- water tank ----------
  const tank = new Group();
  const tankShell = new Mesh(new CylinderGeometry(0.95, 0.95, 2.4, 40, 1, true),
    mat('#cfe8ff', { transparent: true, opacity: 0.35, roughness: 0.1, depthWrite: false }));
  tankShell.position.y = 1.2;
  const water = new Mesh(new CylinderGeometry(0.9, 0.9, 1.6, 40), mat('#3d8fd6', { transparent: true, opacity: 0.8, roughness: 0.15 }));
  water.position.y = 0.82;
  const lid = new Mesh(new CylinderGeometry(1.0, 1.0, 0.12, 40), mat('#2f5f8a'));
  lid.position.y = 2.45;
  const base = new Mesh(new CylinderGeometry(1.0, 1.0, 0.08, 40), mat('#2f5f8a'));
  base.position.y = 0.04;
  tank.add(tankShell, water, lid, base);
  tank.position.set(-4.6, 0, 0);
  shadow(tank); tankShell.castShadow = false;
  scene.add(tank);

  // ---------- 12V pump ----------
  const pump = new Group();
  const pumpBody = new Mesh(new CylinderGeometry(0.32, 0.32, 0.8, 24), mat('#30363b', { metalness: 0.4, roughness: 0.4 }));
  pumpBody.rotation.z = Math.PI / 2;
  const pumpCap = new Mesh(new CylinderGeometry(0.36, 0.36, 0.14, 24), mat('#d64545'));
  pumpCap.rotation.z = Math.PI / 2; pumpCap.position.x = 0.45;
  const pumpTag = new Mesh(new PlaneGeometry(0.62, 0.24), new MeshBasicMaterial({ map: textTexture('12V', '#30363b', '#ffffff') }));
  pumpTag.position.set(0, 0.33, 0); pumpTag.rotation.x = -Math.PI / 2;
  pump.add(pumpBody, pumpCap, pumpTag);
  pump.position.set(-2.9, PIPE_Y + 0.02, PIPE_Z);
  shadow(pump);
  scene.add(pump);

  // ---------- pipes ----------
  const pipeMat = mat('#e9eef0', { roughness: 0.45 });
  const pathFor = i => {
    const p = new CurvePath();
    const pts = [
      [-3.65, PIPE_Y, 0], [-3.65, PIPE_Y, PIPE_Z], [POT_X[i], PIPE_Y, PIPE_Z],
      [POT_X[i], RISE_Y, PIPE_Z], [POT_X[i], RISE_Y, SPOUT_Z], [POT_X[i], RISE_Y - 0.25, SPOUT_Z],
    ].map(a => new Vector3(...a));
    for (let k = 0; k < pts.length - 1; k++) p.add(new LineCurve3(pts[k], pts[k + 1]));
    return p;
  };
  const paths = POT_X.map((_, i) => pathFor(i));
  const tube = (a, b, r = 0.07) => {
    const g = new TubeGeometry(new LineCurve3(new Vector3(...a), new Vector3(...b)), 2, r, 12, false);
    return shadow(new Mesh(g, pipeMat));
  };
  scene.add(tube([-3.65, PIPE_Y, 0], [-3.65, PIPE_Y, PIPE_Z]), tube([-3.65, PIPE_Y, PIPE_Z], [POT_X[2], PIPE_Y, PIPE_Z]));
  POT_X.forEach(x => {
    scene.add(tube([x, PIPE_Y, PIPE_Z], [x, RISE_Y, PIPE_Z]), tube([x, RISE_Y, PIPE_Z], [x, RISE_Y, SPOUT_Z]),
      tube([x, RISE_Y, SPOUT_Z], [x, RISE_Y - 0.25, SPOUT_Z], 0.05));
  });
  [[-3.65, PIPE_Y, PIPE_Z], ...POT_X.map(x => [x, RISE_Y, PIPE_Z]), ...POT_X.map(x => [x, RISE_Y, SPOUT_Z])].forEach(p => {
    const j = new Mesh(new SphereGeometry(0.085, 12, 10), pipeMat);
    j.position.set(...p); scene.add(j);
  });

  // ---------- solenoid valves ----------
  const valves = POT_X.map(x => {
    const v = new Group();
    const body = new Mesh(new BoxGeometry(0.42, 0.34, 0.34), mat('#454c52', { metalness: 0.3 }));
    const coil = new Mesh(new CylinderGeometry(0.15, 0.15, 0.3, 20), mat('#202428'));
    coil.position.y = 0.3;
    const ring = new Mesh(new CylinderGeometry(0.16, 0.16, 0.06, 20), new MeshStandardMaterial({ color: '#777', emissive: '#000' }));
    ring.position.y = 0.48;
    v.add(body, coil, ring);
    v.position.set(x - 0.55, PIPE_Y, PIPE_Z);
    shadow(v); scene.add(v);
    return { group: v, ring };
  });

  // ---------- ESP32 + relay + DHT11 ----------
  const elec = new Group();
  const pcb = new Mesh(new BoxGeometry(1.1, 0.08, 0.6), mat('#1d4f3a'));
  const chip = new Mesh(new BoxGeometry(0.5, 0.08, 0.42), mat('#b8bec4', { metalness: 0.7, roughness: 0.3 }));
  chip.position.set(-0.18, 0.08, 0);
  const espTag = new Mesh(new PlaneGeometry(0.38, 0.14), new MeshBasicMaterial({ map: textTexture('ESP32', '#b8bec4', '#1b1b1b') }));
  espTag.rotation.x = -Math.PI / 2; espTag.position.set(-0.18, 0.125, 0);
  const wifiLed = new Mesh(new SphereGeometry(0.04, 10, 8), new MeshStandardMaterial({ color: '#333', emissive: '#000' }));
  wifiLed.position.set(0.38, 0.08, 0.18);
  elec.add(pcb, chip, espTag, wifiLed);
  const relay = new Group();
  const relayPcb = new Mesh(new BoxGeometry(1.5, 0.08, 0.75), mat('#1f4f9a'));
  relay.add(relayPcb);
  const relayLeds = [];
  for (let k = 0; k < 4; k++) {
    const box = new Mesh(new BoxGeometry(0.28, 0.26, 0.4), mat('#2a64c4'));
    box.position.set(-0.54 + k * 0.36, 0.17, -0.05);
    const led = new Mesh(new SphereGeometry(0.035, 10, 8), new MeshStandardMaterial({ color: '#400', emissive: '#000' }));
    led.position.set(-0.54 + k * 0.36, 0.06, 0.3);
    relay.add(box, led);
    relayLeds.push(led);
  }
  relay.position.set(1.6, 0, 0);
  elec.add(relay);
  const dht = new Group();
  const dhtBody = new Mesh(new BoxGeometry(0.3, 0.38, 0.12), mat('#3f8fd8'));
  dhtBody.position.y = 0.25;
  const dhtGrill = new Mesh(new PlaneGeometry(0.22, 0.26), mat('#e8f2fb'));
  dhtGrill.position.set(0, 0.25, -0.065); dhtGrill.rotation.y = Math.PI;
  dht.add(dhtBody, dhtGrill);
  dht.position.set(-1.1, 0, 0);
  elec.add(dht);
  elec.position.set(-2.4, 0.04, -2.2);
  shadow(elec);
  scene.add(elec);

  // ---------- pots, soil, sensors, plants ----------
  const pots = POT_X.map((x, i) => {
    const g = new Group();
    const pot = new Mesh(new CylinderGeometry(0.95, 0.7, 1.25, 36), mat('#c0623e', { roughness: 0.9 }));
    pot.position.y = 0.625;
    const rim = new Mesh(new CylinderGeometry(1.0, 1.0, 0.16, 36), mat('#a9532f', { roughness: 0.9 }));
    rim.position.y = 1.2;
    const soilMat = mat(NO_SOIL.clone(), { roughness: 1 });
    const soil = new Mesh(new CylinderGeometry(0.9, 0.9, 0.06, 36), soilMat);
    soil.position.y = 1.15;
    const sensor = new Group();
    const sBoard = new Mesh(new BoxGeometry(0.34, 0.24, 0.03), mat('#1f3f8f'));
    sBoard.position.y = 1.42;
    sensor.add(sBoard);
    [-0.08, 0.08].forEach(dx => {
      const prong = new Mesh(new BoxGeometry(0.05, 0.55, 0.015), mat('#d9c37a', { metalness: 0.6, roughness: 0.3 }));
      prong.position.set(dx, 1.1, 0);
      sensor.add(prong);
    });
    sensor.position.set(-0.45, 0, -0.35);
    sensor.rotation.y = 0.5;
    const plant = new Group();
    plant.position.y = 1.18;
    g.add(pot, rim, soil, sensor, plant);
    g.position.set(x, 0, 0);
    shadow(g);
    pot.userData.zoneIndex = i; rim.userData.zoneIndex = i; soil.userData.zoneIndex = i;
    scene.add(g);
    const leafMat = mat(WET_LEAF.clone(), { roughness: 0.6 });
    return { group: g, soilMat, plant, leafMat, crop: null, hit: [pot, rim, soil], health: 1 };
  });

  function blade(leafMat, h, r, tilt, yaw) {
    const m = new Mesh(new ConeGeometry(r, h, 5), leafMat);
    m.geometry.translate(0, h / 2, 0);
    m.rotation.set(tilt, yaw, 0, 'YXZ');
    m.castShadow = true;
    return m;
  }

  function buildPlant(p, crop) {
    p.plant.clear();
    const c = String(crop || '').toLowerCase();
    const leaf = p.leafMat;
    if (c.includes('maize') || c.includes('corn')) {
      const stalk = new Mesh(new CylinderGeometry(0.06, 0.08, 2.4, 10), leaf);
      stalk.position.y = 1.2; p.plant.add(stalk);
      for (let k = 0; k < 7; k++) {
        const l = new Mesh(new SphereGeometry(0.5, 12, 8), leaf);
        l.scale.set(0.16, 0.025, 1);
        l.geometry.translate(0, 0, 0.5);
        l.position.y = 0.35 + k * 0.28;
        l.rotation.set(0.35, k * 2.4, 0, 'YXZ');
        p.plant.add(l);
      }
      const cob = new Mesh(new CylinderGeometry(0.09, 0.07, 0.42, 10), mat('#f0c43a'));
      cob.position.set(0.12, 1.3, 0); cob.rotation.z = -0.35;
      const tassel = new Mesh(new ConeGeometry(0.12, 0.35, 6), mat('#d8b766'));
      tassel.position.y = 2.55;
      p.plant.add(cob, tassel);
    } else if (c.includes('rice') || c.includes('paddy')) {
      for (let k = 0; k < 16; k++) {
        const yaw = (k / 16) * Math.PI * 2;
        p.plant.add(blade(leaf, 1.3 + (k % 3) * 0.2, 0.035, 0.18 + (k % 4) * 0.07, yaw));
        if (k % 3 === 0) {
          const grain = new Mesh(new SphereGeometry(0.06, 8, 6), mat('#d9c06a'));
          grain.scale.set(1, 2.6, 1);
          const r = 0.3 + (k % 2) * 0.1;
          grain.position.set(Math.sin(yaw) * r, 1.25, Math.cos(yaw) * r);
          grain.rotation.set(Math.cos(yaw) * 0.7, 0, -Math.sin(yaw) * 0.7);
          p.plant.add(grain);
        }
      }
    } else {
      // wheat (also the default for any other crop name)
      for (let k = 0; k < 12; k++) {
        const yaw = (k / 12) * Math.PI * 2 + (k % 2) * 0.2;
        const tilt = 0.08 + (k % 3) * 0.06;
        const h = 1.4 + (k % 4) * 0.12;
        p.plant.add(blade(leaf, h, 0.03, tilt, yaw));
        if (c.includes('wheat') || !c) {
          const ear = new Mesh(new SphereGeometry(0.06, 8, 6), mat('#e2b84e'));
          ear.scale.set(1, 3, 1);
          ear.position.set(Math.sin(yaw) * Math.sin(tilt) * h, Math.cos(tilt) * h + 0.12, Math.cos(yaw) * Math.sin(tilt) * h);
          ear.rotation.set(Math.cos(yaw) * tilt, 0, -Math.sin(yaw) * tilt);
          p.plant.add(ear);
        }
      }
    }
    shadow(p.plant);
    p.crop = crop;
  }

  // ---------- water drops along the pipes ----------
  const DROPS = 18;
  const dropGeo = new SphereGeometry(0.075, 8, 6);
  const dropMat = new MeshStandardMaterial({ color: '#4aa8ff', emissive: '#1a5fa8', emissiveIntensity: 0.6, roughness: 0.2 });
  const flows = paths.map(() => {
    const m = new InstancedMesh(dropGeo, dropMat, DROPS + 8);
    m.visible = false;
    scene.add(m);
    return { mesh: m, t: 0, on: false };
  });
  const tmp = new Object3D();

  // ---------- weather: cloud + rain ----------
  const cloud = new Group();
  const cloudMat = mat('#f4f7f9', { roughness: 1 });
  [[0, 0, 0, 1], [0.9, -0.1, 0.2, 0.75], [-0.9, -0.15, 0, 0.7], [0.3, 0.35, -0.2, 0.7], [-0.4, 0.3, 0.3, 0.6]].forEach(([x, y, z, r]) => {
    const s = new Mesh(new SphereGeometry(r, 16, 12), cloudMat);
    s.position.set(x, y, z); cloud.add(s);
  });
  cloud.position.set(2.2, 6.2, -0.5);
  cloud.visible = false;
  scene.add(cloud);
  const RAIN = 260;
  const rainPos = new Float32Array(RAIN * 3);
  for (let k = 0; k < RAIN; k++) {
    rainPos[k * 3] = 2.2 + (Math.random() - 0.5) * 9;
    rainPos[k * 3 + 1] = Math.random() * 6;
    rainPos[k * 3 + 2] = -0.5 + (Math.random() - 0.5) * 5;
  }
  const rainGeo = new BufferGeometry();
  rainGeo.setAttribute('position', new Float32BufferAttribute(rainPos, 3));
  const rain = new Points(rainGeo, new PointsMaterial({ color: '#5b9bd5', size: 0.07, transparent: true, opacity: 0.8 }));
  rain.visible = false;
  scene.add(rain);

  // ---------- HTML labels ----------
  const plantLabels = pots.map((_, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'f3-label';
    el.dataset.zone = String(i);
    el.innerHTML = '<span class="f3-dot"></span><span class="f3-txt"><b></b><span class="f3-val"></span></span>';
    labelBox.appendChild(el);
    return el;
  });
  const PARTS = [
    ['Water tank', new Vector3(-4.6, 2.8, 0)], ['12V pump', new Vector3(-2.9, 0.95, PIPE_Z)],
    ['Solenoid valves', new Vector3(POT_X[1] - 0.55, 1.05, PIPE_Z)], ['ESP32 + relay', new Vector3(-1.6, 0.7, -2.2)],
    ['DHT11', new Vector3(-3.5, 0.85, -2.2)], ['Soil sensor', new Vector3(POT_X[2] - 0.45, 1.75, -0.35)],
  ].map(([text, pos]) => {
    const el = document.createElement('div');
    el.className = 'f3-part';
    el.textContent = text;
    labelBox.appendChild(el);
    return { el, pos };
  });
  let showParts = matchMedia('(min-width: 700px)').matches;
  const syncPartsBtn = () => { partsBtn.setAttribute('aria-pressed', String(showParts)); partsBtn.textContent = showParts ? 'Hide part names' : 'Show part names'; };
  syncPartsBtn();
  partsBtn.addEventListener('click', () => { showParts = !showParts; syncPartsBtn(); });

  // ---------- live data -> scene ----------
  let zones = [], demoFlow = -1, demoUntil = 0, rainOn = false;
  const view = new Vector3();

  function apply(s) {
    zones = (s && s.zones) || [];
    pots.forEach((p, i) => {
      const z = zones[i];
      if (z && z.crop !== p.crop) buildPlant(p, z.crop);
      if (!z && p.crop === null) buildPlant(p, ['Wheat', 'Maize', 'Rice'][i]);
      const soil = z && !z.noData && z.soil != null && z.status !== 'check_sensor' ? Math.max(0, Math.min(100, Number(z.soil))) : null;
      if (soil === null) p.soilMat.color.copy(NO_SOIL);
      else p.soilMat.color.copy(DRY_SOIL).lerp(WET_SOIL, Math.min(1, soil / 60));
      p.health = soil === null ? 0.8 : MathUtils.clamp((soil - 5) / 30, 0, 1);
      p.leafMat.color.copy(DRY_LEAF).lerp(WET_LEAF, p.health);
      const lab = plantLabels[i];
      const st = statusOf(z);
      lab.querySelector('.f3-dot').style.background = STATUS_COLOR[st];
      lab.querySelector('b').textContent = z ? z.name : `Plant ${i + 1}`;
      lab.querySelector('.f3-val').textContent = !z || z.noData ? 'no data' : st === 'check_sensor' ? 'check sensor'
        : `${soil === null ? '--' : Math.round(soil)}%${z.water ? ' · watering' : ''}`;
      lab.title = z && z.reason ? z.reason : '';
    });
    const w = s && s.weather;
    const chance = w ? Number(w.rainChanceNext6h) || 0 : 0;
    cloud.visible = chance >= 30;
    rainOn = chance >= 60;
    rain.visible = rainOn && !reduceMotion;
    const online = s && (s.demo || (s.device && s.device.online));
    wifiLed.material.emissive.set(online ? '#2bd46b' : '#000');
    wifiLed.material.color.set(online ? '#2bd46b' : '#333');
  }

  function flowing(i) {
    if (demoFlow >= 0) return demoFlow === i;
    const z = zones[i];
    return !!(z && z.water);
  }

  // ---------- demo animation (visual only) ----------
  playBtn.addEventListener('click', () => {
    demoFlow = 0; demoUntil = performance.now() + 3500;
    note.textContent = 'Animation only: shows how water would flow to each plant. Nothing is sent to the ESP32.';
  });
  resetBtn.addEventListener('click', () => {
    camera.position.copy(homePos()); controls.target.copy(HOME.target); controls.update();
  });

  // ---------- tap a pot -> jump to its card ----------
  const ray = new Raycaster(), ndc = new Vector2();
  let downAt = null;
  renderer.domElement.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', e => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pots.flatMap(p => p.hit), false)[0];
    if (hit) goToCard(hit.object.userData.zoneIndex);
  });
  labelBox.addEventListener('click', e => {
    const b = e.target.closest('.f3-label');
    if (b) goToCard(Number(b.dataset.zone));
  });
  function goToCard(i) {
    const card = document.querySelectorAll('#plants > article')[i];
    if (!card) return;
    card.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
  }

  // ---------- size ----------
  function resize() {
    const w = canvasBox.clientWidth, h = canvasBox.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!touched) { camera.position.copy(homePos()); controls.update(); }
  }
  new ResizeObserver(resize).observe(canvasBox);
  resize();

  // ---------- loop (runs only while visible) ----------
  let last = performance.now();
  let visible = false, raf = 0;
  function frame() {
    raf = 0;
    if (!visible || document.hidden) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (demoFlow >= 0 && now > demoUntil) {
      demoFlow += 1; demoUntil = now + 3500;
      if (demoFlow > 2) { demoFlow = -1; note.textContent = ''; }
    }
    controls.update();

    let anyFlow = false;
    flows.forEach((f, i) => {
      const on = flowing(i);
      anyFlow = anyFlow || on;
      valves[i].ring.material.emissive.set(on ? '#22c36b' : '#000');
      valves[i].ring.material.color.set(on ? '#22c36b' : '#777');
      relayLeds[i].material.emissive.set(on ? '#ff3030' : '#000');
      f.mesh.visible = on;
      if (!on) return;
      f.t = (f.t + dt * (reduceMotion ? 0.05 : 0.35)) % 1;
      for (let k = 0; k < DROPS; k++) {
        const u = (f.t + k / DROPS) % 1;
        tmp.position.copy(paths[i].getPointAt(u));
        tmp.scale.setScalar(1);
        tmp.updateMatrix();
        f.mesh.setMatrixAt(k, tmp.matrix);
      }
      for (let k = 0; k < 8; k++) {
        const u = (f.t * 3 + k / 8) % 1;
        tmp.position.set(POT_X[i] + Math.sin(k * 2.1) * 0.08 * u, RISE_Y - 0.25 - u * 0.45, SPOUT_Z + Math.cos(k * 2.1) * 0.08 * u);
        tmp.scale.setScalar(0.8 - u * 0.4);
        tmp.updateMatrix();
        f.mesh.setMatrixAt(DROPS + k, tmp.matrix);
      }
      f.mesh.instanceMatrix.needsUpdate = true;
    });
    relayLeds[3].material.emissive.set(anyFlow ? '#ff3030' : '#000');
    pump.position.y = PIPE_Y + 0.02 + (anyFlow && !reduceMotion ? Math.sin(now / 25) * 0.012 : 0);
    pumpCap.material.emissive.set(anyFlow ? '#5a0d0d' : '#000');

    pots.forEach(p => {
      const target = 0.72 + 0.28 * p.health;
      p.plant.scale.y += (target - p.plant.scale.y) * 0.05;
      if (!reduceMotion) p.plant.rotation.z = Math.sin(now / 900 + p.group.position.x) * 0.025;
    });

    if (rain.visible) {
      const a = rain.geometry.attributes.position;
      for (let k = 0; k < RAIN; k++) {
        let y = a.getY(k) - dt * 6;
        if (y < 0) y = 6;
        a.setY(k, y);
      }
      a.needsUpdate = true;
    }

    renderer.render(scene, camera);

    const w = canvasBox.clientWidth, h = canvasBox.clientHeight;
    const place = (el, pos, show) => {
      view.copy(pos).project(camera);
      const ok = show && view.z < 1 && Math.abs(view.x) < 1.1 && Math.abs(view.y) < 1.1;
      el.style.display = ok ? '' : 'none';
      if (ok) el.style.transform = `translate(-50%,-100%) translate(${(view.x * 0.5 + 0.5) * w}px,${(-view.y * 0.5 + 0.5) * h}px)`;
    };
    pots.forEach((p, i) => place(plantLabels[i], new Vector3(POT_X[i], 1.25 + 2.5 * p.plant.scale.y, 0), true));
    PARTS.forEach(pt => place(pt.el, pt.pos, showParts));

    raf = requestAnimationFrame(frame);
  }
  const wake = () => { if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  new IntersectionObserver(es => { visible = es[0].isIntersecting; wake(); }, { threshold: 0.05 }).observe(root);
  document.addEventListener('visibilitychange', wake);

  window.addEventListener('aquapulse:state', e => apply(e.detail));
  apply(window.AquaPulse && window.AquaPulse.state);
  root.classList.add('f3-ready');
  return { apply };
}
