// The scene in 3D: table, wall, sphere and box, the camera and the projector, the light planes of the current frame
// as sheets of light that end where they hit a surface, and the reconstructed points.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Vec3 } from '../../src/shared/linalg';
import { type Rig, type Surface, cameraToWorld, projectorHit, projectorPoint, rayPoint } from '../../src/shared/structuredLight';
import { cssColor, onThemeChange } from '../../src/shared/theme';

/** The image planes are drawn at this depth in front of camera and projector, in m. */
const FRUSTUM_DEPTH = 0.1;
/** Samples along each light plane, from the top to the bottom row of the projector. */
const SHEET_SAMPLES = 64;
/** How far a projector ray is drawn when it hits nothing, in m. */
const SHEET_FAR = 2;
const TABLE = { x: [-0.7, 0.7], y: [0.55, 1.45] } as const;
const WALL_HEIGHT = 0.6;

export interface WorldPoint {
  X: Vec3;
  wrong: boolean;
}

export interface WorldState {
  rig: Rig;
  scene: readonly Surface[];
  /** Projector columns lit in this frame. */
  lit: readonly number[];
  points: readonly WorldPoint[];
  selected: Vec3 | null;
}

function setPositions(object: THREE.LineSegments | THREE.Mesh | THREE.Points, points: readonly Vec3[]): void {
  object.geometry.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  object.geometry = geometry;
}

function label(text: string): CSS2DObject {
  const div = document.createElement('div');
  div.className = 'scene-label';
  div.textContent = text;
  return new CSS2DObject(div);
}

/** Center to image corners and the image rectangle. */
function frustum(center: Vec3, corners: Vec3[]): Vec3[] {
  return [...corners.flatMap((p) => [center, p]), ...corners.flatMap((p, i) => [p, corners[(i + 1) % 4]])];
}

export class WorldView {
  private renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private labelRenderer = new CSS2DRenderer();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.01, 20);

  // Surfaces are pushed back a little in depth, so that points and lines lying on them stay visible.
  private surfaceMaterial = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
  private objectMaterial = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
  private edgeMaterial = new THREE.LineBasicMaterial();
  private cameraMaterial = new THREE.LineBasicMaterial();
  private projectorMaterial = new THREE.LineBasicMaterial();
  private sheetMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
  private stripeMaterial = new THREE.LineBasicMaterial();
  private pointMaterial = new THREE.PointsMaterial({ size: 3, sizeAttenuation: false });
  private wrongMaterial = new THREE.PointsMaterial({ size: 3.5, sizeAttenuation: false });
  private selectedMaterial = new THREE.MeshBasicMaterial();
  private rayMaterial = new THREE.LineBasicMaterial();
  private ambient = new THREE.AmbientLight(0xffffff, 1.6);
  private sun = new THREE.DirectionalLight(0xffffff, 1.6);

  private cameraFrustum = new THREE.LineSegments(new THREE.BufferGeometry(), this.cameraMaterial);
  private projectorFrustum = new THREE.LineSegments(new THREE.BufferGeometry(), this.projectorMaterial);
  private sheets = new THREE.Mesh(new THREE.BufferGeometry(), this.sheetMaterial);
  private stripes = new THREE.LineSegments(new THREE.BufferGeometry(), this.stripeMaterial);
  private points = new THREE.Points(new THREE.BufferGeometry(), this.pointMaterial);
  private wrong = new THREE.Points(new THREE.BufferGeometry(), this.wrongMaterial);
  private selected = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 8), this.selectedMaterial);
  private ray = new THREE.LineSegments(new THREE.BufferGeometry(), this.rayMaterial);
  private cameraLabel = label('camera');
  private projectorLabel = label('projector');
  private last: WorldState | null = null;

  constructor(private container: HTMLElement, scene: readonly Surface[]) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.append(this.renderer.domElement);
    this.labelRenderer.domElement.className = 'label-layer';
    container.append(this.labelRenderer.domElement);

    this.camera.up.set(0, 0, 1);
    this.camera.position.set(-1.25, -0.75, 1.25);
    const controls = new OrbitControls(this.camera, this.renderer.domElement);
    controls.target.set(0.05, 0.85, 0.2);
    controls.update();
    controls.addEventListener('change', () => this.draw());

    this.sun.position.set(-1, -2, 3);
    this.scene.add(this.ambient, this.sun);
    for (const s of scene) this.scene.add(...this.surfaceObjects(s));
    this.scene.add(this.cameraFrustum, this.projectorFrustum, this.sheets, this.stripes, this.points, this.wrong, this.ray, this.selected, this.cameraLabel, this.projectorLabel);

    this.applyTheme();
    onThemeChange(() => {
      this.applyTheme();
      this.draw();
    });
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  /** A mesh for each surface; the two infinite planes are cut to the table and the wall behind it. */
  private surfaceObjects(s: Surface): THREE.Object3D[] {
    let geometry: THREE.BufferGeometry;
    const mesh = (g: THREE.BufferGeometry, material: THREE.Material, at: Vec3) => {
      const m = new THREE.Mesh(g, material);
      m.position.set(...at);
      return m;
    };
    if (s.kind === 'sphere') return [mesh(new THREE.SphereGeometry(s.r, 48, 32), this.objectMaterial, s.c)];
    if (s.kind === 'box') {
      const size = s.max.map((v, i) => v - s.min[i]) as Vec3;
      const center = s.max.map((v, i) => (v + s.min[i]) / 2) as Vec3;
      geometry = new THREE.BoxGeometry(...size);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), this.edgeMaterial);
      edges.position.set(...center);
      return [mesh(geometry, this.objectMaterial, center), edges];
    }
    const w = TABLE.x[1] - TABLE.x[0];
    if (s.n[2] === 1) {
      geometry = new THREE.PlaneGeometry(w, TABLE.y[1] - TABLE.y[0]);
      return [mesh(geometry, this.surfaceMaterial, [0, (TABLE.y[0] + TABLE.y[1]) / 2, s.d])];
    }
    geometry = new THREE.PlaneGeometry(w, WALL_HEIGHT);
    geometry.rotateX(Math.PI / 2);
    return [mesh(geometry, this.surfaceMaterial, [0, -s.d, WALL_HEIGHT / 2])];
  }

  private applyTheme(): void {
    this.surfaceMaterial.color.setStyle(cssColor('--viz-grid'));
    this.objectMaterial.color.setStyle(cssColor('--fg-faint'));
    this.edgeMaterial.color.setStyle(cssColor('--fg-muted'));
    this.cameraMaterial.color.setStyle(cssColor('--viz-frustum'));
    this.projectorMaterial.color.setStyle(cssColor('--viz-ray'));
    this.sheetMaterial.color.setStyle(cssColor('--viz-ray'));
    this.stripeMaterial.color.setStyle(cssColor('--viz-ray'));
    this.pointMaterial.color.setStyle(cssColor('--accent'));
    this.wrongMaterial.color.setStyle(cssColor('--viz-highlight'));
    this.selectedMaterial.color.setStyle(cssColor('--fg'));
    this.rayMaterial.color.setStyle(cssColor('--fg'));
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.labelRenderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  render(s: WorldState): void {
    const { rig } = s;
    const geometryChanged = !this.last || this.last.rig !== rig || this.last.lit !== s.lit;
    this.last = s;
    if (geometryChanged) this.updateRig(s);
    setPositions(this.points, s.points.filter((p) => !p.wrong).map((p) => p.X));
    setPositions(this.wrong, s.points.filter((p) => p.wrong).map((p) => p.X));
    this.selected.visible = this.ray.visible = s.selected !== null;
    if (s.selected) {
      this.selected.position.set(...s.selected);
      setPositions(this.ray, [rig.pose.C, s.selected]);
    }
    this.draw();
  }

  private updateRig({ rig, scene, lit }: WorldState): void {
    const { camera: cam, projector: pr } = rig;
    const imageCorners = (w: number, h: number): [number, number][] => [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ];
    const C = rig.pose.C;
    const P = projectorPoint(rig, pr.width / 2, pr.height / 2, 0);
    setPositions(
      this.cameraFrustum,
      frustum(C, imageCorners(cam.width, cam.height).map(([u, v]) => cameraToWorld(rig, rayPoint(cam.f, u - cam.width / 2, v - cam.height / 2, FRUSTUM_DEPTH)))),
    );
    setPositions(this.projectorFrustum, frustum(P, imageCorners(pr.width, pr.height).map(([u, v]) => projectorPoint(rig, u, v, FRUSTUM_DEPTH))));
    this.cameraLabel.position.set(C[0], C[1], C[2] + 0.04);
    this.projectorLabel.position.set(P[0], P[1], P[2] + 0.04);

    const triangles: Vec3[] = [];
    const curves: Vec3[] = [];
    for (const up of lit) {
      const hits = Array.from({ length: SHEET_SAMPLES + 1 }, (_, i) => {
        const vp = (i / SHEET_SAMPLES) * pr.height;
        return projectorHit(rig, scene, up, vp) ?? projectorPoint(rig, up, vp, SHEET_FAR);
      });
      for (let i = 0; i < SHEET_SAMPLES; i++) {
        const [a, b] = [hits[i], hits[i + 1]];
        triangles.push(P, a, b);
        // Where neighboring rays hit surfaces at different depths, the line on the surfaces is interrupted.
        if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.05) curves.push(a, b);
      }
    }
    setPositions(this.sheets, triangles);
    setPositions(this.stripes, curves);
  }

  private draw(): void {
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  }
}
