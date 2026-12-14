import * as THREE from './three.module.js';
import { OrbitControls } from './OrbitControls.js';
import { GLTFLoader } from './GLTFLoader.js';

const viewport = document.querySelector('#viewport');
const loading = document.querySelector('#loading');
const hint = document.querySelector('#hint');
const buttons = Object.fromEntries(
  ['orbit', 'pan', 'focus', 'fit', 'in', 'out', 'ceiling'].map(id => [id, document.getElementById(id)])
);
const test = new URLSearchParams(location.search).has('test');

async function openModel() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.setAttribute('aria-label', 'Rotate or pan the basement model');
  renderer.domElement.tabIndex = 0;
  viewport.prepend(renderer.domElement);
  const canvas = renderer.domElement;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf3f3ec);
  scene.add(new THREE.HemisphereLight(0xfff9ef, 0xb7bcb1, 1.75));
  const light = new THREE.DirectionalLight(0xffffff, 1.85);
  light.position.set(5, 8, -2);
  scene.add(light);

  const camera = new THREE.PerspectiveCamera(43, 1, .018, 200);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.minDistance = .11;
  controls.maxDistance = 105;
  controls.maxPolarAngle = Math.PI - .016;
  controls.zoomToCursor = false;
  controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
  controls.listenToKeyEvents(canvas);
  controls.addEventListener('change', render);

  function render() { renderer.render(scene, camera); }

  const model = (await new GLTFLoader().loadAsync('./basement.glb')).scene;
  const ceilings = [];
  const scanObstructions = [];
  model.traverse(node => {
    const ceilingField = /^Finished.ceiling.field/i.test(node.name) && !/Main.beam.enclosure/i.test(node.name);
    if (ceilingField || /flush.ceiling.light/i.test(node.name)) {
      ceilings.push(node);
      node.visible = false;
    }
    if (/^Raw.scan.obstruction/i.test(node.name)) scanObstructions.push(node);
  });
  for (const node of scanObstructions) node.removeFromParent();
  scene.add(model);

  const bounds = new THREE.Box3().setFromObject(model);
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  let mode = 'orbit';
  let focusing = false;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function setMode(next) {
    mode = next;
    focusing = false;
    controls.enableRotate = next === 'orbit';
    controls.mouseButtons.LEFT = next === 'pan' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = next === 'pan' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    for (const id of ['orbit', 'pan', 'focus']) buttons[id].setAttribute('aria-pressed', id === next);
    hint.textContent = next === 'pan' ? 'Drag to move the view · Pinch to zoom'
      : 'Drag to orbit · Two fingers to pan · Pinch to zoom';
    canvas.style.cursor = next === 'pan' ? 'move' : 'grab';
  }

  function fit() {
    const v = THREE.MathUtils.degToRad(camera.fov / 2);
    const h = Math.atan(Math.tan(v) * camera.aspect);
    const distance = sphere.radius * 1.03 / Math.sin(Math.min(v, h));
    controls.target.copy(sphere.center);
    camera.position.copy(sphere.center).addScaledVector(
      new THREE.Vector3(.76, .96, -.89).normalize(), distance
    );
    controls.update();
    render();
  }

  function resize() {
    const { width, height } = viewport.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    render();
  }

  function zoom(factor) {
    const offset = camera.position.clone().sub(controls.target);
    offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance));
    camera.position.copy(controls.target).add(offset);
    controls.update();
    render();
  }

  function pointAt(event) {
    const rect = canvas.getBoundingClientRect();
    ndc.set((event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(model, true).find(({ object }) => {
      if (!object.isMesh) return false;
      for (let node = object; node; node = node.parent) {
        if (!node.visible) return false;
      }
      return true;
    });
    if (!hit) {
      hint.textContent = 'Tap a wall, floor, or fixture to focus there.';
      return;
    }
    const direction = camera.position.clone().sub(controls.target).normalize();
    const distance = Math.min(controls.getDistance(), 3.1);
    controls.target.copy(hit.point);
    camera.position.copy(hit.point).addScaledVector(direction, distance);
    setMode(mode);
    controls.update();
    render();
  }

  buttons.orbit.addEventListener('click', () => setMode('orbit'));
  buttons.pan.addEventListener('click', () => setMode('pan'));
  buttons.focus.addEventListener('click', () => {
    if (focusing) { setMode(mode); return; }
    focusing = true;
    controls.enableRotate = false;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
    controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    buttons[mode].setAttribute('aria-pressed', 'false');
    buttons.focus.setAttribute('aria-pressed', 'true');
    hint.textContent = 'Tap a wall, floor, or fixture to focus there.';
    canvas.style.cursor = 'crosshair';
  });
  buttons.ceiling.addEventListener('click', () => {
    const show = buttons.ceiling.getAttribute('aria-pressed') === 'false';
    for (const part of ceilings) part.visible = show;
    buttons.ceiling.setAttribute('aria-pressed', show);
    buttons.ceiling.textContent = show ? 'Hide ceiling' : 'Show ceiling';
    render();
  });
  buttons.fit.addEventListener('click', () => { setMode(mode); fit(); });
  buttons.in.addEventListener('click', () => zoom(.75));
  buttons.out.addEventListener('click', () => zoom(1 / .75));
  canvas.addEventListener('click', event => { if (focusing) pointAt(event); });
  canvas.addEventListener('dblclick', event => { if (!focusing) pointAt(event); });
  canvas.addEventListener('keydown', event => {
    if (event.key === 'Escape') setMode(mode);
  });

  resize();
  fit();
  setMode('orbit');
  new ResizeObserver(resize).observe(viewport);
  for (const button of Object.values(buttons)) button.disabled = false;
  loading.hidden = true;
  document.body.dataset.status = 'ready';
  if (test) {
    window.viewerSnapshot = () => ({
      position: camera.position.toArray(), target: controls.target.toArray(),
      zoom: controls.getDistance(), yaw: controls.getAzimuthalAngle(), tilt: controls.getPolarAngle(),
      visibleCeilingParts: ceilings.filter(part => part.visible).length, mode
    });
  }
}

openModel().catch(error => {
  console.error(error);
  loading.textContent = 'The model could not load. Reload this page to try again.';
  document.body.dataset.status = 'error';
});
