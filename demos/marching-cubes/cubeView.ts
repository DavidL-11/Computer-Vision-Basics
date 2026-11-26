// One cube in 3D: corners colored inside/outside, the triangles of its case and the vertices on the crossed edges.
// The outer side of the triangles (towards f > 0) and the inner side get different colors. A click on a corner
// (without dragging) flips it.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { cssColor, onThemeChange } from '../../src/shared/theme';
import { CORNERS, EDGES, TABLE, type V3, caseIndex, edgeVertex } from './cubes';

export interface CubeState {
  f: readonly number[];
  interpolate: boolean;
  selected: number;
}

function label(text: string, className = ''): CSS2DObject {
  const div = document.createElement('div');
  div.className = `scene-label ${className}`;
  div.textContent = text;
  return new CSS2DObject(div);
}

export class CubeView {
  private renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private labelRenderer = new CSS2DRenderer();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.05, 50);

  private edgeMaterial = new THREE.LineBasicMaterial();
  private insideMaterial = new THREE.MeshLambertMaterial();
  private outsideMaterial = new THREE.MeshLambertMaterial();
  private selectedMaterial = new THREE.LineBasicMaterial();
  private surfaceMaterial = new THREE.MeshLambertMaterial({ side: THREE.FrontSide, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private backMaterial = new THREE.MeshLambertMaterial({ side: THREE.BackSide, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private wireMaterial = new THREE.LineBasicMaterial();
  private vertexMaterial = new THREE.MeshBasicMaterial();

  private corners: THREE.Mesh[] = [];
  private ring = new THREE.LineLoop(new THREE.BufferGeometry(), this.selectedMaterial);
  private surface = new THREE.Mesh(new THREE.BufferGeometry(), this.surfaceMaterial);
  private back = new THREE.Mesh(new THREE.BufferGeometry(), this.backMaterial);
  private wire = new THREE.LineSegments(new THREE.BufferGeometry(), this.wireMaterial);
  private vertices = new THREE.Group();
  private vertexGeometry = new THREE.SphereGeometry(0.025, 12, 8);
  private valueLabels: CSS2DObject[] = [];

  constructor(
    private container: HTMLElement,
    onClick: (corner: number) => void,
  ) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.append(this.renderer.domElement);
    this.labelRenderer.domElement.className = 'label-layer';
    container.append(this.labelRenderer.domElement);

    // The cube is drawn centered at the origin; z is up.
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(2.2, -3.1, 1.9);
    const controls = new OrbitControls(this.camera, this.renderer.domElement);
    controls.enablePan = false;
    controls.minDistance = 2;
    controls.maxDistance = 8;
    controls.update();
    controls.addEventListener('change', () => this.draw());

    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(1, -2, 3);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.5), sun);

    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), this.edgeMaterial);
    this.scene.add(box);
    const sphere = new THREE.SphereGeometry(0.055, 20, 14);
    CORNERS.forEach((c, k) => {
      const mesh = new THREE.Mesh(sphere, this.outsideMaterial);
      mesh.position.set(...this.at(c));
      mesh.userData.index = k;
      const name = label(String(k), 'axis-label');
      name.position.set(...this.away(c, 0.13));
      const value = label('');
      value.position.set(...this.away(c, 0.13));
      value.center.set(0.5, -0.4);
      this.valueLabels.push(value);
      this.corners.push(mesh);
      this.scene.add(mesh, name, value);
    });
    this.ring.geometry.setFromPoints(
      Array.from({ length: 32 }, (_, i) => new THREE.Vector3(Math.cos((i / 16) * Math.PI) * 0.11, Math.sin((i / 16) * Math.PI) * 0.11, 0)),
    );
    this.scene.add(this.surface, this.back, this.wire, this.vertices, this.ring);

    this.setupPicking(onClick);
    this.applyTheme();
    onThemeChange(() => {
      this.applyTheme();
      this.draw();
    });
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  /** Unit-cube coordinates to scene coordinates (centered). */
  private at(p: readonly number[]): V3 {
    return [p[0] - 0.5, p[1] - 0.5, p[2] - 0.5];
  }

  private away(p: readonly number[], d: number): V3 {
    const q = this.at(p);
    const n = Math.hypot(...q);
    return q.map((v) => v + (v / n) * d) as V3;
  }

  private setupPicking(onClick: (corner: number) => void): void {
    const raycaster = new THREE.Raycaster();
    const el = this.renderer.domElement;
    let down: { x: number; y: number } | null = null;
    el.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    el.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const rect = el.getBoundingClientRect();
      raycaster.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), this.camera);
      // The corner nearest to the ray, within a generous radius, and the nearer one if two are close.
      const hit = this.corners
        .map((m) => ({ k: m.userData.index as number, d: raycaster.ray.distanceToPoint(m.position), z: raycaster.ray.origin.distanceTo(m.position) }))
        .filter(({ d }) => d < 0.1)
        .sort((a, b) => a.z - b.z)[0];
      if (hit) onClick(hit.k);
    });
  }

  private applyTheme(): void {
    this.edgeMaterial.color.setStyle(cssColor('--fg-faint'));
    this.insideMaterial.color.setStyle(cssColor('--inside'));
    this.outsideMaterial.color.setStyle(cssColor('--outside'));
    this.selectedMaterial.color.setStyle(cssColor('--fg'));
    this.surfaceMaterial.color.setStyle(cssColor('--surface'));
    this.backMaterial.color.setStyle(cssColor('--surface-back'));
    this.wireMaterial.color.setStyle(cssColor('--surface-edge'));
    this.vertexMaterial.color.setStyle(cssColor('--surface-edge'));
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

  render(s: CubeState): void {
    const code = caseIndex(s.f);
    this.corners.forEach((m, k) => {
      m.material = s.f[k] < 0 ? this.insideMaterial : this.outsideMaterial;
      m.scale.setScalar(s.f[k] < 0 ? 1.25 : 1);
      this.valueLabels[k].element.textContent = s.f[k].toFixed(1).replace('-', '−');
    });

    const tris = TABLE[code];
    const vertex = (e: number) => this.at(edgeVertex(s.f, e, s.interpolate).p);
    const positions = tris.flatMap((t) => t.flatMap(vertex));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    this.surface.geometry.dispose();
    this.surface.geometry = geometry;
    this.back.geometry = geometry;
    const wire = new THREE.BufferGeometry();
    wire.setAttribute('position', new THREE.Float32BufferAttribute(tris.flatMap((t) => [0, 1, 1, 2, 2, 0].flatMap((i) => vertex(t[i]))), 3));
    this.wire.geometry.dispose();
    this.wire.geometry = wire;

    this.vertices.clear();
    for (let e = 0; e < EDGES.length; e++) {
      const [a, b] = EDGES[e];
      if (s.f[a] < 0 === s.f[b] < 0) continue;
      const m = new THREE.Mesh(this.vertexGeometry, this.vertexMaterial);
      m.position.set(...vertex(e));
      this.vertices.add(m);
    }

    this.ring.position.copy(this.corners[s.selected].position);
    this.draw();
  }

  private draw(): void {
    // The selection ring faces the viewer.
    this.ring.quaternion.copy(this.camera.quaternion);
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  }
}
