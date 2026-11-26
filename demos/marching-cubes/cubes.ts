/**
 * Marching cubes for a single cube: the triangulation of each of the 2⁸ = 256 inside/outside configurations, built
 * from the faces instead of typed in, and the symmetry classes of the configurations.
 *
 * Conventions:
 *  - Corner k of the unit cube sits at CORNERS[k] (x right, y back, z up): 0–3 go around the bottom face, 4–7 around
 *    the top face above them.
 *  - A corner is inside when f < 0. The case index (code) has bit k set when corner k is inside.
 *  - Edge e joins corners EDGES[e][0] and EDGES[e][1]; a vertex on it is placed at t = f_a / (f_a − f_b) from corner a.
 *  - Triangles are lists of three edge ids, ordered counter-clockwise when seen from outside (f > 0), so their normal
 *    (b − a) × (c − a) points out of the shape.
 */

export type V3 = [number, number, number];

export const CORNERS: readonly V3[] = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
];

export const EDGES: readonly [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

/** The six faces, each as its four corners in cyclic order. */
export const FACES: readonly [number, number, number, number][] = [
  [0, 3, 2, 1],
  [4, 5, 6, 7],
  [0, 1, 5, 4],
  [3, 7, 6, 2],
  [0, 4, 7, 3],
  [1, 2, 6, 5],
];

const edgeId = (a: number, b: number) => EDGES.findIndex(([p, q]) => (p === a && q === b) || (p === b && q === a));
const inside = (code: number, k: number) => ((code >> k) & 1) === 1;

export function caseIndex(f: readonly number[]): number {
  return f.reduce((code, v, k) => code | (v < 0 ? 1 << k : 0), 0);
}

/**
 * The surface pieces on the faces: on each face the crossed edges are paired as in marching squares. A face with two
 * diagonal inside corners is ambiguous; it is always resolved by cutting the inside corners off separately. Since the
 * neighboring cube sees the same face with the same corners, it makes the same choice and the pieces meet.
 */
export function faceSegments(code: number): [number, number][] {
  const segments: [number, number][] = [];
  for (const face of FACES) {
    const crossed: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [a, b] = [face[i], face[(i + 1) % 4]];
      if (inside(code, a) !== inside(code, b)) crossed.push(i);
    }
    if (crossed.length === 2) {
      segments.push(crossed.map((i) => edgeId(face[i], face[(i + 1) % 4])) as [number, number]);
    } else if (crossed.length === 4) {
      // Cut off each inside corner: the corner face[i] lies between face edges i − 1 and i.
      for (let i = 0; i < 4; i++)
        if (inside(code, face[i])) segments.push([edgeId(face[(i + 3) % 4], face[i]), edgeId(face[i], face[(i + 1) % 4])]);
    }
  }
  return segments;
}

/** Chains the face segments into closed loops of edge ids. Every crossed edge lies on two faces, so on two segments. */
export function loops(segments: readonly [number, number][]): number[][] {
  const unused = segments.map((s) => [...s]);
  const out: number[][] = [];
  while (unused.length) {
    const [start, next] = unused.pop()!;
    const loop = [start];
    let current = next;
    while (current !== start) {
      loop.push(current);
      const i = unused.findIndex((s) => s.includes(current));
      const [s] = unused.splice(i, 1);
      current = s[0] === current ? s[1] : s[0];
    }
    out.push(loop);
  }
  return out;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const midpoint = (e: number): V3 => {
  const [a, b] = EDGES[e].map((k) => CORNERS[k]);
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
};

/**
 * Orients a loop so that it turns counter-clockwise seen from outside: its normal (Newell's method, robust for loops
 * that are not planar) must point the same way as the crossed edges from their inside to their outside corner.
 */
function orient(loop: number[], code: number): number[] {
  const normal: V3 = [0, 0, 0];
  loop.forEach((e, i) => {
    const c = cross(midpoint(e), midpoint(loop[(i + 1) % loop.length]));
    for (let k = 0; k < 3; k++) normal[k] += c[k];
  });
  const outward = loop.reduce<V3>(
    (s, e) => {
      const [a, b] = EDGES[e];
      const d = inside(code, a) ? sub(CORNERS[b], CORNERS[a]) : sub(CORNERS[a], CORNERS[b]);
      return [s[0] + d[0], s[1] + d[1], s[2] + d[2]];
    },
    [0, 0, 0],
  );
  return dot(normal, outward) >= 0 ? loop : [...loop].reverse();
}

/** The triangles of one configuration: each oriented loop as a fan from its first vertex. */
export function triangulate(code: number): [number, number, number][] {
  const tris: [number, number, number][] = [];
  for (const loop of loops(faceSegments(code)).map((l) => orient(l, code)))
    for (let i = 1; i + 1 < loop.length; i++) tris.push([loop[0], loop[i], loop[i + 1]]);
  return tris;
}

/** The lookup table, triangles by case index. */
export const TABLE: readonly [number, number, number][][] = Array.from({ length: 256 }, (_, code) => triangulate(code));

/** Where the surface crosses edge e: by linear interpolation of the corner values, or at the edge midpoint. */
export function edgeVertex(f: readonly number[], e: number, interpolate = true): { t: number; p: V3 } {
  const [a, b] = EDGES[e];
  const t = interpolate ? f[a] / (f[a] - f[b]) : 0.5;
  const [pa, pb] = [CORNERS[a], CORNERS[b]];
  return { t, p: [pa[0] + t * (pb[0] - pa[0]), pa[1] + t * (pb[1] - pa[1]), pa[2] + t * (pb[2] - pa[2])] };
}

/* Symmetry */

/** A symmetry of the cube as a permutation of its corners: corner k moves to corner perm[k]. */
export type Permutation = number[];

function permutationOf(map: (p: V3) => V3): Permutation {
  return CORNERS.map((c) => {
    const q = map(c);
    return CORNERS.findIndex((d) => d[0] === q[0] && d[1] === q[1] && d[2] === q[2]);
  });
}

const compose = (p: Permutation, q: Permutation): Permutation => q.map((k) => p[k]);

function closure(generators: Permutation[]): Permutation[] {
  const group: Permutation[] = [CORNERS.map((_, k) => k)];
  const seen = new Set(group.map(String));
  for (let i = 0; i < group.length; i++)
    for (const g of generators) {
      const h = compose(g, group[i]);
      if (!seen.has(String(h))) {
        seen.add(String(h));
        group.push(h);
      }
    }
  return group;
}

/** Quarter turns about the z and x axes through the cube center generate all 24 rotations. */
export const ROTATIONS = closure([permutationOf(([x, y, z]) => [1 - y, x, z]), permutationOf(([x, y, z]) => [x, 1 - z, y])]);
/** Rotations and the mirror image x → 1 − x: all 48 symmetries. */
export const SYMMETRIES = closure([...ROTATIONS.slice(1), permutationOf(([x, y, z]) => [1 - x, y, z])]);

export function applyPermutation(code: number, perm: Permutation): number {
  let out = 0;
  for (let k = 0; k < 8; k++) if (inside(code, k)) out |= 1 << perm[k];
  return out;
}

export const popcount = (code: number) => [...code.toString(2)].filter((b) => b === '1').length;
export const complement = (code: number) => ~code & 0xff;

/** All codes that a group (and optionally swapping inside and outside) maps the code to. */
export function orbit(code: number, group: Permutation[], withComplement: boolean): Set<number> {
  const out = new Set<number>();
  for (const g of group) {
    const c = applyPermutation(code, g);
    out.add(c);
    if (withComplement) out.add(complement(c));
  }
  return out;
}

/** Equivalence classes of the 256 codes, each with its representative: fewest inside corners, then lowest code. */
export function classes(group: Permutation[], withComplement: boolean): { representative: number; members: number[] }[] {
  const seen = new Set<number>();
  const out: { representative: number; members: number[] }[] = [];
  for (let code = 0; code < 256; code++) {
    if (seen.has(code)) continue;
    const members = [...orbit(code, group, withComplement)].sort((a, b) => a - b);
    members.forEach((m) => seen.add(m));
    const representative = members.reduce((best, m) => (popcount(m) < popcount(best) || (popcount(m) === popcount(best) && m < best) ? m : best));
    out.push({ representative, members });
  }
  return out.sort((a, b) => popcount(a.representative) - popcount(b.representative) || a.representative - b.representative);
}

/** The 15 classes under rotations and complement. */
export const CLASSES = classes(ROTATIONS, true);

/** How a code relates to its class representative: the class number and whether inside and outside are swapped. */
export function classify(code: number): { index: number; representative: number; complemented: boolean } {
  const index = CLASSES.findIndex((c) => c.members.includes(code));
  const representative = CLASSES[index].representative;
  const complemented = !orbit(representative, ROTATIONS, false).has(code);
  return { index, representative, complemented };
}
