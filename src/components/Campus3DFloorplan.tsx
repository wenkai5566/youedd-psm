import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Crosshair, RotateCcw, Tag } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BOOKING_STATUS_LABELS, HOUSEKEEPING_LABELS } from '../constants/labels';
import { getBalanceDue, getDepositTrackingState } from '../domain/bookingLogic';
import type {
  Booking,
  HousekeepingStatus,
  Room,
  RoomBlock,
} from '../types/domain';

interface Campus3DFloorplanProps {
  rooms: Room[];
  stayMap: Map<string, Booking>;
  departMap: Map<string, Booking>;
  blockMap: Map<string, RoomBlock>;
  todayISO: string;
  resolveBarColorClass: (booking: Booking) => string;
  onSelectVacant: (room: Room) => void;
  onInspectBooking: (booking: Booking) => void;
  onInspectRoomBlock: (block: RoomBlock) => void;
  onToggleHousekeeping: (
    roomId: string,
    status: HousekeepingStatus
  ) => Promise<void> | void;
  renderExtraRoom?: (room: Room) => ReactNode;
}

type HighlightZoneId =
  | 'all'
  | 'lodge-3F'
  | 'lodge-2F'
  | 'lodge-1F'
  | 'upper-cabins'
  | 'lower-cabins'
  | 'dining-cook';

interface PaletteStyle {
  hex: number;
  cssFill: string;
  cssText: string;
  opacity: number;
  isOccupied: boolean;
}

const BAR_PALETTE: Record<string, PaletteStyle> = {
  'bar-green': {
    hex: 0x2ecc71,
    cssFill: '#2ECC71',
    cssText: '#FFFFFF',
    opacity: 0.76,
    isOccupied: true,
  },
  'bar-blue': {
    hex: 0x3898ec,
    cssFill: '#3898EC',
    cssText: '#FFFFFF',
    opacity: 0.76,
    isOccupied: true,
  },
  'bar-amber': {
    hex: 0xf39c12,
    cssFill: '#F39C12',
    cssText: '#FFFFFF',
    opacity: 0.78,
    isOccupied: true,
  },
  'bar-red': {
    hex: 0xe74c3c,
    cssFill: '#E74C3C',
    cssText: '#FFFFFF',
    opacity: 0.8,
    isOccupied: true,
  },
  'bar-teal': {
    hex: 0x00b8a9,
    cssFill: '#00B8A9',
    cssText: '#FFFFFF',
    opacity: 0.76,
    isOccupied: true,
  },
  'bar-gray': {
    hex: 0xcbd5e1,
    cssFill: '#CBD5E1',
    cssText: '#334155',
    opacity: 0.74,
    isOccupied: true,
  },
  'bar-muted': {
    hex: 0xe2e8f0,
    cssFill: '#E2E8F0',
    cssText: '#475569',
    opacity: 0.74,
    isOccupied: true,
  },
  'bar-group-0': {
    hex: 0x00b8a9,
    cssFill: '#00B8A9',
    cssText: '#FFFFFF',
    opacity: 0.76,
    isOccupied: true,
  },
  'bar-group-1': {
    hex: 0x3898ec,
    cssFill: '#3898EC',
    cssText: '#FFFFFF',
    opacity: 0.76,
    isOccupied: true,
  },
  'bar-group-2': {
    hex: 0x8b5cf6,
    cssFill: '#8B5CF6',
    cssText: '#FFFFFF',
    opacity: 0.76,
    isOccupied: true,
  },
  'bar-group-3': {
    hex: 0xec4899,
    cssFill: '#EC4899',
    cssText: '#FFFFFF',
    opacity: 0.76,
    isOccupied: true,
  },
};

const VACANT_STYLE: PaletteStyle = {
  hex: 0xffffff,
  cssFill: '#FFFFFF',
  cssText: '#25313E',
  opacity: 0.44,
  isOccupied: false,
};

const BLOCKED_STYLE: PaletteStyle = {
  hex: 0x94a3b8,
  cssFill: '#94A3B8',
  cssText: '#FFFFFF',
  opacity: 0.64,
  isOccupied: true,
};

const STANDARD_CODES = new Set([
  'E1',
  'E',
  'F',
  'C1',
  'D1',
  'C',
  'D',
  'A1',
  'B1',
  'A',
  'B',
  '獨棟別墅',
  '獨棟木屋',
  '景觀四人兩房木屋',
  '景觀4人木屋',
]);

interface Room3DEntry {
  code: string;
  zoneTag: HighlightZoneId;
  floorMat: THREE.MeshBasicMaterial;
  volumeMat: THREE.MeshBasicMaterial;
  wireMat: THREE.LineBasicMaterial;
  hitMesh: THREE.Mesh;
  anchorObj: THREE.Object3D;
}

interface LandmarkEntry {
  id: string;
  label: string;
  zoneTag?: HighlightZoneId;
  anchorObj: THREE.Object3D;
}

const ZONE_CAMERA_PRESETS: Record<
  HighlightZoneId,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  all: { pos: [-13, 27, 36], target: [2.0, 4.0, 0.5] },
  'lodge-3F': { pos: [-2.0, 17.5, 14.5], target: [5.0, 9.5, -1.0] },
  'lodge-2F': { pos: [-2.5, 14.2, 15.0], target: [5.0, 6.8, -1.0] },
  'lodge-1F': { pos: [-2.5, 11.5, 15.8], target: [5.0, 4.3, -0.8] },
  'upper-cabins': { pos: [-14.0, 13.5, 16.0], target: [-5.5, 3.8, 0.2] },
  'lower-cabins': { pos: [-8.0, 11.5, 20.5], target: [0.5, 2.0, 6.0] },
  'dining-cook': { pos: [14.0, 14.5, 17.5], target: [20.5, 3.6, -1.5] },
};

function shortText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

/**
 * Helper to create either a translucent architectural cutaway box (buildings/rooms)
 * or an opaque matte architectural block (retaining bases/bridges/slabs).
 */
function addArchBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  opts: {
    fill?: number;
    opacity?: number;
    edgeColor?: number;
    edgeOpacity?: number;
    renderOrder?: number;
    solid?: boolean;
    noEdges?: boolean;
  } = {}
): THREE.Mesh {
  const {
    fill = 0xffffff,
    opacity = 0.45,
    edgeColor = 0x334155,
    edgeOpacity = 0.78,
    renderOrder = 2,
    solid = false,
    noEdges = false,
  } = opts;

  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = solid
    ? new THREE.MeshLambertMaterial({
        color: fill,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      })
    : new THREE.MeshBasicMaterial({
        color: fill,
        transparent: true,
        opacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.renderOrder = solid ? 0 : renderOrder;

  if (!noEdges) {
    const edges = new THREE.EdgesGeometry(geo);
    const lineMat = new THREE.LineBasicMaterial({
      color: edgeColor,
      transparent: edgeOpacity < 1,
      opacity: edgeOpacity,
    });
    mesh.add(new THREE.LineSegments(edges, lineMat));
  }
  parent.add(mesh);
  return mesh;
}

/**
 * Creates a SOLID matte architectural contour-model slab (不透明霧白實體等高線層板)
 * with depthWrite enabled to block all hidden/underground lines, plus a single crisp top rim contour line.
 * Note: THREE.Shape (sx, sy) maps to world (x = sx, z = -sy) after rotateX(-Math.PI / 2).
 */
function addContourSlab(
  parent: THREE.Object3D,
  shape: THREE.Shape,
  height: number,
  baseY: number,
  opts: {
    fill?: number;
    edgeColor?: number;
    edgeOpacity?: number;
  } = {}
) {
  const {
    fill = 0xf8fafc,
    edgeColor = 0x94a3b8,
    edgeOpacity = 0.78,
  } = opts;

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 32,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, baseY, 0);
  geo.computeVertexNormals();

  const mat = new THREE.MeshLambertMaterial({
    color: fill,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 0;
  parent.add(mesh);

  // Single crisp top-perimeter contour line ONLY (no noisy bottom or hidden vertical lines)
  const rim2D = shape.getPoints(32);
  if (rim2D.length > 2) {
    const rim3D = rim2D.map(
      (p) => new THREE.Vector3(p.x, baseY + height + 0.02, -p.y)
    );
    rim3D.push(rim3D[0].clone());
    parent.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(rim3D),
        new THREE.LineBasicMaterial({
          color: edgeColor,
          transparent: true,
          opacity: edgeOpacity,
        })
      )
    );
  }
}

/**
 * Builds a continuous SOLID sloped road & hillside retaining embankment along a 3D spine curve.
 * Eliminates blocky terrace steps and blocks all hidden lines underneath.
 */
function addSlopedRoadEmbankment(
  parent: THREE.Object3D,
  points: THREE.Vector3[],
  width: number,
  baseY: number,
  opts: {
    roadColor?: number;
    wallColor?: number;
    edgeColor?: number;
    edgeOpacity?: number;
    segs?: number;
  } = {}
) {
  const {
    roadColor = 0xeff3f7,
    wallColor = 0xf5f8fb,
    edgeColor = 0x64748b,
    edgeOpacity = 0.65,
    segs = 64,
  } = opts;

  const curve = new THREE.CatmullRomCurve3(points);
  const up = new THREE.Vector3(0, 1, 0);

  const leftTop: THREE.Vector3[] = [];
  const rightTop: THREE.Vector3[] = [];
  const roadPos: number[] = [];
  const roadIdx: number[] = [];
  const wallPos: number[] = [];
  const wallIdx: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    // Horizontal cross vector so the road deck stays level across its width while sloping along its path
    const horizTan = new THREE.Vector3(tan.x, 0, tan.z).normalize();
    const side = new THREE.Vector3().crossVectors(horizTan, up).normalize();

    const lt = p.clone().addScaledVector(side, -width / 2);
    const rt = p.clone().addScaledVector(side, width / 2);
    leftTop.push(lt);
    rightTop.push(rt);

    roadPos.push(lt.x, lt.y + 0.02, lt.z, rt.x, rt.y + 0.02, rt.z);

    // Embankment vertices per slice: 0=lt, 1=rt, 2=lb, 3=rb
    const lbY = Math.min(baseY, lt.y - 0.15);
    const rbY = Math.min(baseY, rt.y - 0.15);
    wallPos.push(
      lt.x, lt.y, lt.z,
      rt.x, rt.y, rt.z,
      lt.x, lbY, lt.z,
      rt.x, rbY, rt.z
    );

    if (i < segs) {
      const ra = i * 2;
      roadIdx.push(ra, ra + 1, ra + 2, ra + 1, ra + 3, ra + 2);

      const wa = i * 4;
      const wb = (i + 1) * 4;
      // Left retaining side (lt -> lb)
      wallIdx.push(wa + 0, wa + 2, wb + 0, wb + 0, wa + 2, wb + 2);
      // Right retaining side (rt -> rb)
      wallIdx.push(wa + 1, wb + 1, wa + 3, wb + 1, wb + 3, wa + 3);
    }
  }

  // Solid retaining walls under the sloping road
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
  wallGeo.setIndex(wallIdx);
  wallGeo.computeVertexNormals();
  const wallMesh = new THREE.Mesh(
    wallGeo,
    new THREE.MeshLambertMaterial({
      color: wallColor,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
  );
  wallMesh.renderOrder = 0;
  parent.add(wallMesh);

  // Solid matte road surface deck
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();
  const roadMesh = new THREE.Mesh(
    roadGeo,
    new THREE.MeshLambertMaterial({
      color: roadColor,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  roadMesh.renderOrder = 0;
  parent.add(roadMesh);

  // Crisp twin road edge lines (slightly lifted above deck)
  const lift = (pts: THREE.Vector3[]) =>
    pts.map((pt) => new THREE.Vector3(pt.x, pt.y + 0.035, pt.z));
  const edgeMat = new THREE.LineBasicMaterial({
    color: edgeColor,
    transparent: true,
    opacity: edgeOpacity,
  });
  parent.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(lift(leftTop)), edgeMat));
  parent.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(lift(rightTop)), edgeMat));
}

/**
 * Draws a clean opaque architectural road ribbon flush on a flat/sloped ground surface.
 */
function addCurvedRoadRibbon(
  parent: THREE.Object3D,
  points: THREE.Vector3[],
  width: number,
  edgeColor = 0x94a3b8,
  fillColor = 0xeff3f7
) {
  const curve = new THREE.CatmullRomCurve3(points);
  const segs = 40;
  const leftPts: THREE.Vector3[] = [];
  const rightPts: THREE.Vector3[] = [];
  const positions: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const horizTan = new THREE.Vector3(tan.x, 0, tan.z).normalize();
    const side = new THREE.Vector3().crossVectors(horizTan, up).normalize();
    const l = p.clone().addScaledVector(side, -width / 2);
    const r = p.clone().addScaledVector(side, width / 2);
    leftPts.push(new THREE.Vector3(l.x, l.y + 0.03, l.z));
    rightPts.push(new THREE.Vector3(r.x, r.y + 0.03, r.z));
    positions.push(l.x, l.y + 0.015, l.z, r.x, r.y + 0.015, r.z);
    if (i < segs) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({
      color: fillColor,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  mesh.renderOrder = 0;
  parent.add(mesh);

  const edgeMat = new THREE.LineBasicMaterial({
    color: edgeColor,
    transparent: true,
    opacity: 0.65,
  });
  parent.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(leftPts), edgeMat));
  parent.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rightPts), edgeMat));
}

/**
 * Adds a clean architectural steel-beam skybridge with slim side handrails.
 */
function addSkybridge(
  parent: THREE.Object3D,
  x: number,
  y: number,
  zFrom: number,
  zTo: number,
  width = 1.25
) {
  const len = Math.abs(zTo - zFrom);
  const cz = (zFrom + zTo) / 2;
  addArchBox(parent, width, 0.16, len, x, y, cz, {
    fill: 0xe2e8f0,
    edgeColor: 0x475569,
    edgeOpacity: 0.72,
    solid: true,
  });
  // Slim minimalist top handrails on both sides of the skybridge
  const railY = y + 0.78;
  const railMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.65,
  });
  for (const dx of [-width / 2 + 0.04, width / 2 - 0.04]) {
    parent.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x + dx, y + 0.08, zFrom),
          new THREE.Vector3(x + dx, railY, zFrom),
          new THREE.Vector3(x + dx, railY, zTo),
          new THREE.Vector3(x + dx, y + 0.08, zTo),
        ]),
        railMat
      )
    );
  }
}

/**
 * Adds the authentic rear outdoor steel staircase climbing 1 story from the rear hillside landing
 * up onto the 3F skybridge landing (matching user photos 20170430_114447 / 114830 / 125659).
 */
function addRear3FSteelStairs(
  parent: THREE.Object3D,
  x: number,
  bottomZ: number,
  topZ: number,
  bottomY: number,
  topY: number,
  width = 1.15,
  steps = 9
) {
  // Concrete abutment / landing pad at the base of the 3F stairs beside the rear road
  addArchBox(parent, width + 0.5, 0.6, 1.0, x, bottomY - 0.25, bottomZ - 0.35, {
    fill: 0xf1f5f9,
    edgeColor: 0x94a3b8,
    edgeOpacity: 0.65,
    solid: true,
  });

  // Two vertical steel support columns under the 3F skybridge end
  const colMat = new THREE.LineBasicMaterial({
    color: 0x475569,
    transparent: true,
    opacity: 0.78,
  });
  for (const dx of [-width / 2, width / 2]) {
    parent.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x + dx, bottomY - 0.2, topZ),
          new THREE.Vector3(x + dx, topY, topZ),
        ]),
        colMat
      )
    );
  }

  // Twin sloped steel stringer lines + handrail lines
  const railMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.62,
  });
  for (const dx of [-width / 2, width / 2]) {
    parent.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x + dx, bottomY, bottomZ),
          new THREE.Vector3(x + dx, topY, topZ),
        ]),
        colMat
      )
    );
    parent.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x + dx, bottomY + 0.78, bottomZ),
          new THREE.Vector3(x + dx, topY + 0.78, topZ),
        ]),
        railMat
      )
    );
  }

  // Clean lightweight steel stair treads
  const dz = (topZ - bottomZ) / steps;
  const dy = (topY - bottomY) / steps;
  for (let i = 0; i < steps; i++) {
    const sy = bottomY + dy * (i + 0.5);
    const sz = bottomZ + dz * (i + 0.5);
    addArchBox(parent, width - 0.08, 0.06, Math.abs(dz) * 0.82, x, sy, sz, {
      fill: 0xe2e8f0,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.5,
      solid: true,
      noEdges: true,
    });
  }
}

/**
 * Adds a light architectural window outline on a building facade.
 */
function addWindowOutline(
  parent: THREE.Object3D,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  rotY = 0
) {
  const geo = new THREE.PlaneGeometry(w, h);
  const edges = new THREE.EdgesGeometry(geo);
  const line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.48,
    })
  );
  line.position.set(x, y, z);
  line.rotation.y = rotY;
  geo.dispose();
  parent.add(line);
}

/**
 * Adds a minimalist pitched gable roof with ridge & eaves wireframe.
 */
function addPitchedRoof(
  parent: THREE.Object3D,
  w: number,
  d: number,
  ridgeH: number,
  x: number,
  baseY: number,
  z: number,
  roofColor = 0xeef2f6,
  edgeColor = 0x334155
) {
  const hw = w / 2;
  const hd = d / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hd, 0);
  shape.lineTo(hd, 0);
  shape.lineTo(0, ridgeH);
  shape.closePath();

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: w,
    bevelEnabled: false,
  });
  extrudeGeo.rotateY(Math.PI / 2);
  extrudeGeo.translate(-hw, 0, 0);

  const mat = new THREE.MeshBasicMaterial({
    color: roofColor,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(extrudeGeo, mat);
  mesh.position.set(x, baseY, z);
  mesh.renderOrder = 4;

  const edges = new THREE.EdgesGeometry(extrudeGeo, 15);
  mesh.add(
    new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({
        color: edgeColor,
        transparent: true,
        opacity: 0.78,
      })
    )
  );
  parent.add(mesh);
}

/**
 * Outdoor retaining-wall staircase descending cleanly along X from (topX, topY) down to (botX, botY).
 */
function addDescendingRetainingStairs(
  parent: THREE.Object3D,
  topX: number,
  botX: number,
  topY: number,
  botY: number,
  z: number,
  depth: number,
  steps: number
) {
  const dx = (botX - topX) / steps;
  const dy = (topY - botY) / steps;
  const stepW = Math.abs(dx);
  for (let i = 0; i < steps; i++) {
    const sx = topX + dx * (i + 0.5);
    const sy = topY - dy * (i + 0.5);
    addArchBox(parent, stepW, dy, depth, sx, sy, z, {
      fill: 0xf1f5f9,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.42,
      solid: true,
    });
  }
  const railZ = z + depth / 2;
  parent.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(topX, topY + 0.7, railZ),
        new THREE.Vector3(botX, botY + 0.7, railZ),
      ]),
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.65 })
    )
  );
}

/**
 * Terrain-hugging natural hillside stepped path (clean sloped earthen ramp + lightweight treads,
 * matching the real hillside steps on the right side of the main lodge).
 */
function addHillsideSlopeSteps(
  parent: THREE.Object3D,
  x: number,
  width: number,
  startZ: number,
  endZ: number,
  startY: number,
  endY: number,
  steps: number
) {
  const run = Math.abs(endZ - startZ);
  const rise = endY - startY;
  const slopeLen = Math.hypot(run, rise);
  const angle = Math.atan2(rise, run);
  const slopePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 0.4, slopeLen),
    new THREE.MeshLambertMaterial({
      color: 0xeff3f7,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  slopePlane.position.set(x, (startY + endY) / 2 - 0.04, (startZ + endZ) / 2);
  slopePlane.rotation.x = -Math.PI / 2 + angle;
  slopePlane.renderOrder = 0;
  parent.add(slopePlane);

  // Clean horizontal tread tick lines along the slope (zero noisy stacked boxes)
  const dz = (endZ - startZ) / steps;
  const dy = rise / steps;
  const treadPts: number[] = [];
  for (let i = 1; i <= steps; i++) {
    const sz = startZ + dz * i;
    const sy = startY + dy * i + 0.02;
    treadPts.push(x - width / 2, sy, sz, x + width / 2, sy, sz);
  }
  const treadGeo = new THREE.BufferGeometry();
  treadGeo.setAttribute('position', new THREE.Float32BufferAttribute(treadPts, 3));
  parent.add(
    new THREE.LineSegments(
      treadGeo,
      new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.65 })
    )
  );

  // Minimalist hillside handrail line
  parent.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x + width / 2 + 0.06, startY + 0.62, startZ),
        new THREE.Vector3(x + width / 2 + 0.06, endY + 0.62, endZ),
      ]),
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.58 })
    )
  );
}

/**
 * Adds a minimalist architectural patio pad with subtle outline & picnic table silhouette.
 */
function addFencedPatio(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  w: number,
  d: number,
  withFrontRail = true
) {
  addArchBox(parent, w, 0.08, d, x, baseY + 0.04, z, {
    fill: 0xf4f7fa,
    edgeColor: 0xcbd5e1,
    edgeOpacity: 0.72,
    solid: true,
  });
  addArchBox(parent, Math.min(1.15, w * 0.42), 0.4, Math.min(0.66, d * 0.42), x, baseY + 0.28, z, {
    fill: 0xffffff,
    opacity: 0.6,
    edgeColor: 0x94a3b8,
    edgeOpacity: 0.58,
    renderOrder: 3,
  });
  if (withFrontRail) {
    const ry = baseY + 0.54;
    const hw = w / 2 - 0.06;
    const hd = d / 2 - 0.06;
    parent.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x - hw, ry, z - hd),
          new THREE.Vector3(x - hw, ry, z + hd),
          new THREE.Vector3(x + hw, ry, z + hd),
          new THREE.Vector3(x + hw, ry, z - hd),
        ]),
        new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.62 })
      )
    );
  }
}

/**
 * Adds a standalone pyramid-canopy outdoor cooking pavilion (4 posts + pyramid roof + picnic table).
 */
function addPyramidTent(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  size = 2.1
) {
  const half = size / 2;
  const postMat = new THREE.LineBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.65,
  });
  for (const px of [-half, half]) {
    for (const pz of [-half, half]) {
      parent.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(x + px, baseY, z + pz),
            new THREE.Vector3(x + px, baseY + 1.55, z + pz),
          ]),
          postMat
        )
      );
    }
  }
  const canopyGeo = new THREE.ConeGeometry(size * 0.76, 0.78, 4);
  canopyGeo.rotateY(Math.PI / 4);
  const canopyMesh = new THREE.Mesh(
    canopyGeo,
    new THREE.MeshBasicMaterial({
      color: 0xeef2f6,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    })
  );
  canopyMesh.position.set(x, baseY + 1.94, z);
  canopyMesh.renderOrder = 4;
  canopyMesh.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(canopyGeo),
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.72 })
    )
  );
  parent.add(canopyMesh);
}

/**
 * Ultra-light architectural wireframe cedar tree silhouette (subtle spatial landmark between lodge & dining hall).
 */
function addMinimalTree(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  height = 4.5,
  radius = 1.25
) {
  const coneGeo = new THREE.ConeGeometry(radius, height * 0.78, 5);
  const edges = new THREE.EdgesGeometry(coneGeo, 24);
  const wire = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.42,
    })
  );
  wire.position.set(x, baseY + height * 0.6, z);
  coneGeo.dispose();
  parent.add(wire);

  parent.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x, baseY, z),
        new THREE.Vector3(x, baseY + height * 0.25, z),
      ]),
      new THREE.LineBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.48 })
    )
  );
}

/**
 * Authentic U-shaped switchback interior staircase for each story of the main lodge (right -> back -> left),
 * drawn with clean low-clutter line weight.
 */
function addSwitchbackStaircase(
  parent: THREE.Object3D,
  centerX: number,
  totalW: number,
  baseY: number,
  floorH: number,
  frontZ: number,
  backZ: number
) {
  const flightW = totalW * 0.45;
  const leftX = centerX - totalW * 0.25;
  const rightX = centerX + totalW * 0.25;
  const midY = baseY + floorH * 0.5;
  const landingD = 0.65;
  const runStartZ = frontZ - 0.15;
  const runEndZ = backZ + landingD;
  const halfSteps = 5;
  const stepH = (floorH * 0.5) / halfSteps;
  const stepD = Math.abs(runStartZ - runEndZ) / halfSteps;

  // Lower flight (RIGHT side): rises going back (+Z -> -Z)
  for (let i = 0; i < halfSteps; i++) {
    const sy = baseY + stepH * (i + 0.5);
    const sz = runStartZ - stepD * (i + 0.5);
    addArchBox(parent, flightW, stepH * 0.45, stepD, rightX, sy, sz, {
      fill: 0xe2e8f0,
      opacity: 0.58,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.55,
      renderOrder: 3,
    });
  }

  // Mid-floor switchback landing
  addArchBox(parent, totalW, 0.08, landingD, centerX, midY, backZ + landingD / 2, {
    fill: 0xe2e8f0,
    opacity: 0.65,
    edgeColor: 0x64748b,
    edgeOpacity: 0.6,
    renderOrder: 3,
  });

  // Upper flight (LEFT side): turns 180° and rises coming forward (-Z -> +Z)
  for (let i = 0; i < halfSteps; i++) {
    const sy = midY + stepH * (i + 0.5);
    const sz = runEndZ + stepD * (i + 0.5);
    addArchBox(parent, flightW, stepH * 0.45, stepD, leftX, sy, sz, {
      fill: 0xe2e8f0,
      opacity: 0.58,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.55,
      renderOrder: 3,
    });
  }
}

/**
 * Interactive WebGL 3D Architectural Contour-Model Campus Site Map (Three.js):
 * - Smooth curved architectural contour slabs modeled directly from aerial photos:
 *   Outer curving mountain road -> Lower crescent terrace (joined cabins with L/R doorway patios + right small deck)
 *   -> Upper crescent terrace (Parking -> Villa -> Cabin -> 3-story Main Lodge)
 *   -> Rear sloping driveway climbing behind Villa/Lodge with 2F/3F skybridges
 *   -> Wooded hillside gap -> Far-right angled Dining Hall & immediately cantilevered pergola Cooking Zone (left stairs)
 * - Direct zone/room spotlight highlight + smooth camera focus + 360° mouse orbit rotation.
 */
export function Campus3DFloorplan({
  rooms,
  stayMap,
  departMap,
  blockMap,
  todayISO,
  resolveBarColorClass,
  onSelectVacant,
  onInspectBooking,
  onInspectRoomBlock,
  onToggleHousekeeping,
  renderExtraRoom,
}: Campus3DFloorplanProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const landmarkRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const [activeZone, setActiveZone] = useState<HighlightZoneId>('all');
  const [showLabels, setShowLabels] = useState(true);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);

  const activeZoneRef = useRef<HighlightZoneId>(activeZone);
  const hoveredRoomIdRef = useRef<string | null>(hoveredRoomId);

  const byCode = useMemo(
    () => new Map(rooms.map((room) => [room.code, room])),
    [rooms]
  );
  const extraRooms = useMemo(
    () => rooms.filter((room) => !STANDARD_CODES.has(room.code)),
    [rooms]
  );

  const callbacksRef = useRef({
    rooms,
    byCode,
    stayMap,
    departMap,
    blockMap,
    resolveBarColorClass,
    onSelectVacant,
    onInspectBooking,
    onInspectRoomBlock,
  });

  useEffect(() => {
    activeZoneRef.current = activeZone;
    hoveredRoomIdRef.current = hoveredRoomId;
    callbacksRef.current = {
      rooms,
      byCode,
      stayMap,
      departMap,
      blockMap,
      resolveBarColorClass,
      onSelectVacant,
      onInspectBooking,
      onInspectRoomBlock,
    };
  }, [
    activeZone,
    hoveredRoomId,
    rooms,
    byCode,
    stayMap,
    departMap,
    blockMap,
    resolveBarColorClass,
    onSelectVacant,
    onInspectBooking,
    onInspectRoomBlock,
  ]);

  const sceneApiRef = useRef<{
    roomEntries: Map<string, Room3DEntry>;
    focusZone: (zone: HighlightZoneId) => void;
    updateRoomColors: () => void;
  } | null>(null);

  const getRoomVisual = (room: Room) => {
    const staying = stayMap.get(room.id);
    const departing = departMap.get(room.id);
    const activeBlock = blockMap.get(room.id);
    const isDirty = room.housekeepingStatus === 'dirty';

    if (!staying && activeBlock) {
      return {
        style: BLOCKED_STYLE,
        subtitle: shortText(activeBlock.reason, 4),
        kind: 'blocked' as const,
        staying: undefined,
        departing,
        activeBlock,
        isDirty,
      };
    }
    if (staying) {
      const barCls = resolveBarColorClass(staying);
      return {
        style: BAR_PALETTE[barCls] ?? BAR_PALETTE['bar-blue'],
        subtitle: shortText(staying.guestName, 4),
        kind: 'occupied' as const,
        staying,
        departing,
        activeBlock: undefined,
        isDirty,
      };
    }
    return {
      style: VACANT_STYLE,
      subtitle: departing ? `退:${shortText(departing.guestName, 3)}` : '空房',
      kind: 'vacant' as const,
      staying: undefined,
      departing,
      activeBlock: undefined,
      isDirty,
    };
  };

  const handleRoomTrigger = (room: Room) => {
    const { stayMap: sm, blockMap: bm } = callbacksRef.current;
    const staying = sm.get(room.id);
    const activeBlock = bm.get(room.id);
    if (staying) {
      callbacksRef.current.onInspectBooking(staying);
    } else if (activeBlock) {
      callbacksRef.current.onInspectRoomBlock(activeBlock);
    } else {
      callbacksRef.current.onSelectVacant(room);
    }
  };

  /* Build & run Three.js WebGL scene once on mount */
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xffffff);

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 580;

    const camera = new THREE.PerspectiveCamera(32, width / height, 0.5, 240);
    camera.position.set(...ZONE_CAMERA_PRESETS.all.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(...ZONE_CAMERA_PRESETS.all.target);
    controls.minDistance = 11;
    controls.maxDistance = 72;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minPolarAngle = 0.16;
    controls.update();

    /* ==================== 0. SOFT STUDIO ARCHITECTURAL LIGHTING ==================== */
    scene.add(new THREE.AmbientLight(0xffffff, 0.84));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.36);
    keyLight.position.set(18, 42, 26);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xeef6ff, 0.18);
    fillLight.position.set(-24, 22, -18);
    scene.add(fillLight);

    /* ==================== 1. SOLID MATTE CONTOUR-MODEL TERRAIN & CONTINUOUS ROADS ==================== */
    const terrainGroup = new THREE.Group();
    scene.add(terrainGroup);

    // 1A. Lower Crescent Terrace Slab (SOLID matte white contour model; Y = -1.6 .. 0.0)
    // Shape space: (sx = worldX, sy = -worldZ)
    const lowerShape = new THREE.Shape();
    lowerShape.moveTo(-21.5, 4.2); // world (-21.5, -4.2)
    lowerShape.quadraticCurveTo(-18.5, -5.2, -10.5, -8.8); // sweeping lower-left retaining wall arc
    lowerShape.quadraticCurveTo(0.5, -10.8, 11.5, -9.6); // front valley retaining wall arc
    lowerShape.quadraticCurveTo(18.0, -8.2, 26.8, 1.5); // sweeping up right side along mountain road
    lowerShape.lineTo(25.2, 11.8); // rear right hillside
    lowerShape.lineTo(-21.5, 11.8); // rear left hillside
    lowerShape.closePath();
    addContourSlab(terrainGroup, lowerShape, 1.6, -1.6, {
      fill: 0xf7f9fc,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.72,
    });

    // 1B. Upper Crescent Terrace Slab (SOLID matte white: Left Main Parking Lot -> Villa -> Cabin -> Main Lodge; Y = 0.0 .. 3.0)
    const upperShape = new THREE.Shape();
    upperShape.moveTo(-20.8, 4.2); // left parking outer edge (tucked neatly inside left hairpin road)
    upperShape.quadraticCurveTo(-18.2, -3.4, -8.2, -3.5); // front arc below parking & villa
    upperShape.lineTo(11.0, -3.5); // straight retaining wall behind viewing deck & main lodge front
    upperShape.quadraticCurveTo(15.2, -3.2, 24.4, 2.8); // curves naturally into right hillside toward dining hall
    upperShape.lineTo(23.8, 11.2); // back hillside boundary
    upperShape.lineTo(-20.8, 11.2);
    upperShape.closePath();
    addContourSlab(terrainGroup, upperShape, 3.0, 0.0, {
      fill: 0xffffff,
      edgeColor: 0x64748b,
      edgeOpacity: 0.68,
    });

    // 1C. Continuous Access Road: starts in front of 景觀木屋 -> climbs left hairpin -> passes BEHIND Left Parking Lot
    addSlopedRoadEmbankment(
      terrainGroup,
      [
        new THREE.Vector3(11.2, -1.42, 10.9),
        new THREE.Vector3(0.5, -1.42, 11.95),
        new THREE.Vector3(-11.5, -0.95, 10.35),
        new THREE.Vector3(-19.5, 0.45, 5.6),
        new THREE.Vector3(-23.2, 1.85, 0.2),
        new THREE.Vector3(-22.2, 3.02, -4.0),
        new THREE.Vector3(-17.0, 3.05, -5.2),
        new THREE.Vector3(-11.8, 3.45, -6.0),
      ],
      2.3,
      -1.6,
      {
        roadColor: 0xeef2f6,
        wallColor: 0xf4f7fa,
        edgeColor: 0x64748b,
        edgeOpacity: 0.62,
        segs: 68,
      }
    );

    // 1D. Continuous Rear Sloping Driveway (smoothly rising from behind Left Parking Lot -> Villa -> Cabin -> 2F behind Lodge -> 3F top!)
    addSlopedRoadEmbankment(
      terrainGroup,
      [
        new THREE.Vector3(-12.2, 3.42, -5.95),
        new THREE.Vector3(-7.6, 4.1, -6.7),
        new THREE.Vector3(-2.4, 4.88, -7.2),
        new THREE.Vector3(3.2, 5.65, -7.45), // middle section behind Main Lodge = 2F height (5.65)
        new THREE.Vector3(7.1, 6.2, -7.55),
        new THREE.Vector3(10.6, 7.05, -7.75),
        new THREE.Vector3(14.8, 8.25, -8.0), // arrives smoothly at ~3F height (8.25)
      ],
      2.15,
      3.0,
      {
        roadColor: 0xeef2f6,
        wallColor: 0xf5f8fb,
        edgeColor: 0x64748b,
        edgeOpacity: 0.66,
        segs: 56,
      }
    );

    // 1E. Top-End Small Parking Platform at ~3F height (fits 2~3 cars, seamlessly joined to top of rear sloping road!)
    const topPadShape = new THREE.Shape();
    topPadShape.moveTo(14.4, 6.1); // world (14.4, -6.1)
    topPadShape.lineTo(19.6, 6.1);
    topPadShape.quadraticCurveTo(20.6, 6.3, 20.6, 7.6);
    topPadShape.lineTo(20.6, 9.8);
    topPadShape.quadraticCurveTo(20.4, 10.6, 19.2, 10.6);
    topPadShape.lineTo(14.4, 10.6);
    topPadShape.closePath();
    addContourSlab(terrainGroup, topPadShape, 5.25, 3.0, {
      fill: 0xf1f5f9,
      edgeColor: 0x64748b,
      edgeOpacity: 0.68,
    });
    // Subtle 3-car parking bay markings on the top ~3F platform
    for (const px of [15.8, 17.4, 19.0]) {
      terrainGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(px, 8.28, -9.8),
            new THREE.Vector3(px, 8.28, -7.7),
          ]),
          new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.65 })
        )
      );
    }

    // 1F. Right-Side Outer Mountain Road Continuation (sweeping past lower cabins up along the right flank below Dining Hall)
    addCurvedRoadRibbon(
      terrainGroup,
      [
        new THREE.Vector3(10.8, -1.42, 10.95),
        new THREE.Vector3(19.5, -0.5, 6.0),
        new THREE.Vector3(27.0, 1.8, -1.8),
        new THREE.Vector3(31.2, 3.6, -7.2),
      ],
      2.4,
      0x94a3b8,
      0xeef2f6
    );

    // 1G. Main Lodge Rear Access (100% faithful to user photos 20170430_114447 / 114830 / 125659):
    // - 2F Skybridges directly from middle section of rear sloping road (2F height) into Main Lodge 2F
    addSkybridge(terrainGroup, 3.2, 5.65, -6.42, -4.4, 1.22);
    addSkybridge(terrainGroup, 7.1, 5.65, -6.52, -4.4, 1.22);
    // - 3F Outdoor Steel Staircase climbing 1 story from rear hillside landing -> 3F Skybridge into Main Lodge 3F
    addRear3FSteelStairs(terrainGroup, 7.1, -8.9, -6.52, 6.24, 8.3, 1.18, 9);
    addSkybridge(terrainGroup, 7.1, 8.3, -6.52, -4.4, 1.22);

    // Minimalist parking bay markings on the wide open Left Main Parking Lot (unobstructed in front of the rear road!)
    for (let i = 0; i < 4; i++) {
      const px = -18.2 + i * 1.85;
      terrainGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(px, 3.04, -1.0),
            new THREE.Vector3(px + 0.25, 3.04, 1.3),
          ]),
          new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.68 })
        )
      );
    }

    // Minimalist valley-rim walkway railing along the curved front edge of the lower lawn
    const valleyCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-11.2, 0.65, 8.2),
      new THREE.Vector3(-4.5, 0.65, 9.7),
      new THREE.Vector3(3.5, 0.65, 9.9),
      new THREE.Vector3(10.8, 0.65, 9.1),
    ]);
    const valleyRailPts = valleyCurve.getPoints(24);
    terrainGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(valleyRailPts),
        new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55 })
      )
    );
    for (let i = 0; i <= 6; i++) {
      const p = valleyCurve.getPoint(i / 6);
      terrainGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(p.x, 0.02, p.z),
            new THREE.Vector3(p.x, 0.65, p.z),
          ]),
          new THREE.LineBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.55 })
        )
      );
    }

    // Subtle wireframe cedar trees in the wooded grove separating Main Lodge from Dining Hall (matching aerial photo!)
    addMinimalTree(terrainGroup, 13.8, 3.0, -3.4, 5.4, 1.45);
    addMinimalTree(terrainGroup, 15.6, 3.0, -1.6, 5.8, 1.55);
    addMinimalTree(terrainGroup, 14.8, 1.5, 2.2, 5.2, 1.4);
    addMinimalTree(terrainGroup, 16.5, 1.2, 4.2, 4.8, 1.35);

    /* ==================== 2. ROOM REGISTRY HELPER ==================== */
    const roomEntries = new Map<string, Room3DEntry>();
    const hitMeshes: THREE.Mesh[] = [];

    const registerInteractiveRoom = (
      parent: THREE.Object3D,
      code: string,
      zoneTag: HighlightZoneId,
      w: number,
      h: number,
      d: number,
      cx: number,
      baseY: number,
      cz: number,
      labelOffsetY = 0.55
    ) => {
      const floorGeo = new THREE.BoxGeometry(w - 0.14, 0.14, d - 0.14);
      const floorMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.5,
      });
      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      floorMesh.position.set(cx, baseY + 0.08, cz);
      floorMesh.renderOrder = 1;
      parent.add(floorMesh);

      const volGeo = new THREE.BoxGeometry(w - 0.12, h - 0.12, d - 0.12);
      const volumeMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.05,
        depthWrite: false,
      });
      const hitMesh = new THREE.Mesh(volGeo, volumeMat);
      hitMesh.position.set(cx, baseY + h / 2, cz);
      hitMesh.userData = { roomCode: code, zoneTag };
      hitMesh.renderOrder = 2;

      // Subtle dedicated highlight wireframe around this room volume
      const wireMat = new THREE.LineBasicMaterial({
        color: 0x00b8a9,
        transparent: true,
        opacity: 0,
      });
      hitMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(volGeo), wireMat));
      parent.add(hitMesh);
      hitMeshes.push(hitMesh);

      const anchorObj = new THREE.Object3D();
      anchorObj.position.set(cx, baseY + h * labelOffsetY, cz);
      parent.add(anchorObj);

      roomEntries.set(code, {
        code,
        zoneTag,
        floorMat,
        volumeMat,
        wireMat,
        hitMesh,
        anchorObj,
      });
    };

    /* ==================== 3. 獨棟別墅 (8~10人) + 前庭烹煮區 ==================== */
    const villaGroup = new THREE.Group();
    scene.add(villaGroup);
    const vx = -7.8;
    const vz = -1.1;
    const vw = 5.4;
    const vd = 4.4;
    const vh = 2.45;
    addArchBox(villaGroup, vw, vh, vd, vx, 3.0 + vh / 2, vz, {
      fill: 0xffffff,
      opacity: 0.45,
      edgeColor: 0x334155,
    });
    addArchBox(villaGroup, 0.08, vh - 0.1, vd - 0.2, vx + 0.3, 3.0 + vh / 2, vz, {
      fill: 0xf8fafc,
      opacity: 0.4,
      edgeColor: 0x64748b,
      edgeOpacity: 0.55,
    });
    addPitchedRoof(villaGroup, vw + 0.5, vd + 0.5, 1.35, vx, 3.0 + vh, vz, 0xe2ebf4, 0x3b6ea5);
    addWindowOutline(villaGroup, 1.4, 1.0, vx - 1.3, 3.0 + 1.3, vz + vd / 2 + 0.01);
    addWindowOutline(villaGroup, 1.4, 1.0, vx + 1.4, 3.0 + 1.3, vz + vd / 2 + 0.01);
    addFencedPatio(villaGroup, vx, 3.0, 2.2, vw - 0.2, 2.0, true);
    registerInteractiveRoom(villaGroup, '獨棟別墅', 'upper-cabins', vw, vh, vd, vx, 3.0, vz, 0.65);

    /* ==================== 4. 獨棟木屋 (2~4人) + 前庭烹煮區 ==================== */
    const cabinGroup = new THREE.Group();
    scene.add(cabinGroup);
    const cx = -2.5;
    const cz = -1.0;
    const cw = 3.4;
    const cd = 3.7;
    const ch = 2.3;
    addArchBox(cabinGroup, cw, ch, cd, cx, 3.0 + ch / 2, cz, {
      fill: 0xffffff,
      opacity: 0.45,
      edgeColor: 0x334155,
    });
    addPitchedRoof(cabinGroup, cw + 0.45, cd + 0.9, 1.45, cx, 3.0 + ch, cz + 0.2, 0xeef2f6, 0x334155);
    addWindowOutline(cabinGroup, 1.2, 0.95, cx - 0.6, 3.0 + 1.25, cz + cd / 2 + 0.01);
    addFencedPatio(cabinGroup, cx, 3.0, 2.1, cw, 2.0, true);
    registerInteractiveRoom(cabinGroup, '獨棟木屋', 'upper-cabins', cw, ch, cd, cx, 3.0, cz, 0.68);

    /* ==================== 5. 大觀景平台 + 下層兩棟連體景觀木屋（烹煮區在自家門口朝左、朝右） ==================== */
    const deckGroup = new THREE.Group();
    scene.add(deckGroup);

    // Large viewing deck (Y = 3.0, X: -5.4..6.2, Z: 3.5..8.0)
    addArchBox(deckGroup, 11.6, 0.22, 4.5, 0.4, 2.94, 5.75, {
      fill: 0xf8fafc,
      opacity: 0.65,
      edgeColor: 0x334155,
      renderOrder: 3,
    });
    const railY = 3.72;
    deckGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-5.35, railY, 3.6),
          new THREE.Vector3(-5.35, railY, 7.95),
          new THREE.Vector3(6.15, railY, 7.95),
          new THREE.Vector3(6.15, railY, 3.6),
        ]),
        new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.8 })
      )
    );
    for (const px of [-5.35, -2.45, 0.4, 3.3, 6.15]) {
      deckGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(px, 3.05, 7.95),
            new THREE.Vector3(px, railY, 7.95),
          ]),
          new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.65 })
        )
      );
    }
    for (const tx of [-3.1, 0.4, 3.8]) {
      addArchBox(deckGroup, 1.15, 0.48, 0.72, tx, 3.29, 5.95, {
        fill: 0xffffff,
        opacity: 0.55,
        edgeColor: 0x94a3b8,
        edgeOpacity: 0.75,
        renderOrder: 4,
      });
    }

    // Outdoor Staircase running parallel along retaining wall descending to lower left courtyard
    addDescendingRetainingStairs(deckGroup, -5.4, -9.5, 3.0, 0.0, 4.1, 1.15, 11);

    // Lower Terrace Joined Under-Deck Structure (X: -5.1..5.9, Z: 3.7..7.8, Y: 0.0..2.82)
    addArchBox(deckGroup, 11.0, 2.82, 4.1, 0.4, 1.41, 5.75, {
      fill: 0xffffff,
      opacity: 0.44,
      edgeColor: 0x334155,
      renderOrder: 2,
    });
    addArchBox(deckGroup, 0.1, 2.78, 4.05, 1.0, 1.41, 5.75, {
      fill: 0xf1f5f9,
      opacity: 0.65,
      edgeColor: 0x334155,
      renderOrder: 2,
    });
    addArchBox(deckGroup, 0.08, 2.7, 3.85, -2.05, 1.38, 5.75, {
      fill: 0xf8fafc,
      opacity: 0.4,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.65,
      renderOrder: 2,
    });
    addWindowOutline(deckGroup, 1.5, 1.1, -3.5, 1.5, 7.81);
    addWindowOutline(deckGroup, 1.5, 1.1, -0.5, 1.5, 7.81);
    registerInteractiveRoom(
      deckGroup,
      '景觀四人兩房木屋',
      'lower-cabins',
      6.1,
      2.8,
      4.0,
      -2.05,
      0.0,
      5.75,
      0.52
    );

    addWindowOutline(deckGroup, 2.1, 1.1, 3.45, 1.5, 7.81);
    registerInteractiveRoom(
      deckGroup,
      '景觀4人木屋',
      'lower-cabins',
      4.9,
      2.8,
      4.0,
      3.45,
      0.0,
      5.75,
      0.52
    );

    // Doorway cooking patios facing LEFT (景觀四人兩房木屋) and facing RIGHT (景觀4人木屋), matching aerial photo!
    addFencedPatio(deckGroup, -6.8, 0.0, 6.4, 2.6, 2.4, false);
    addFencedPatio(deckGroup, 7.35, 0.0, 6.4, 2.2, 2.2, false);

    /* ==================== 5B. 本館正前方 1F 休憩前庭 ==================== */
    addFencedPatio(terrainGroup, 2.6, 3.0, 2.9, 3.4, 0.95, true);
    addFencedPatio(terrainGroup, 7.4, 3.0, 2.9, 3.4, 0.95, true);

    /* ==================== 5C. 本館右前方小觀景台＋下方未標註結構（貼合右側彎曲擋土牆） ==================== */
    const sideDeckGroup = new THREE.Group();
    sideDeckGroup.position.set(11.3, 0, 5.7);
    sideDeckGroup.rotation.y = 0.36; // ~21° hugging the right retaining wall bend in aerial photo
    scene.add(sideDeckGroup);
    const sdw = 4.6;
    const sdd = 3.6;
    addArchBox(sideDeckGroup, sdw, 0.2, sdd, 0, 2.75, 0, {
      fill: 0xf8fafc,
      opacity: 0.62,
      edgeColor: 0x475569,
      renderOrder: 3,
    });
    const sdRailY = 3.48;
    sideDeckGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-sdw / 2 + 0.05, sdRailY, -sdd / 2 + 0.05),
          new THREE.Vector3(-sdw / 2 + 0.05, sdRailY, sdd / 2 - 0.05),
          new THREE.Vector3(sdw / 2 - 0.05, sdRailY, sdd / 2 - 0.05),
          new THREE.Vector3(sdw / 2 - 0.05, sdRailY, -sdd / 2 + 0.05),
        ]),
        new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.78 })
      )
    );
    // Unlabeled silent private building volume underneath
    addArchBox(sideDeckGroup, sdw - 0.3, 2.62, sdd - 0.35, 0, 1.31, 0, {
      fill: 0xf8fafc,
      opacity: 0.36,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.72,
      renderOrder: 2,
    });
    addWindowOutline(sideDeckGroup, 1.5, 1.0, 0, 1.4, (sdd - 0.35) / 2 + 0.01);

    /* ==================== 5D. 本館右側依山坡自然階梯＋旁獨立尖頂帳棚烹煮區 ==================== */
    addHillsideSlopeSteps(terrainGroup, 10.35, 0.95, 1.6, -6.6, 3.0, 6.95, 13);
    addPyramidTent(terrainGroup, 12.15, 3.0, -0.4, 2.15);

    /* ==================== 6. 侑德心悅（本館 1F / 2F / 3F + ROOF）==================== */
    const lx0 = 0.6;
    const lx1 = 9.4;
    const lxCenter = (lx0 + lx1) / 2;
    const lw = lx1 - lx0;
    const lz0 = -4.4;
    const lz1 = 2.4;
    const lzCenter = (lz0 + lz1) / 2;
    const ld = lz1 - lz0;
    const floorH = 2.65;

    const floor1Group = new THREE.Group();
    const floor2Group = new THREE.Group();
    const floor3Group = new THREE.Group();
    const roofGroup = new THREE.Group();
    const baseY1 = 3.0;
    const baseY2 = baseY1 + floorH;
    const baseY3 = baseY2 + floorH;
    const baseYRoof = baseY3 + floorH;

    floor1Group.position.y = baseY1;
    floor2Group.position.y = baseY2;
    floor3Group.position.y = baseY3;
    roofGroup.position.y = baseYRoof;

    scene.add(floor1Group, floor2Group, floor3Group, roofGroup);

    const buildMainLodgeFloor = (
      group: THREE.Group,
      zoneTag: HighlightZoneId,
      floorKey: '1F' | '2F' | '3F',
      roomsSpec: {
        backFullCode?: string;
        backLeftCode?: string;
        backRightCode?: string;
        frontLeftCode: string;
        frontRightCode: string;
        hasStairsUp: boolean;
        has2FFrame?: boolean;
      }
    ) => {
      addArchBox(group, lw + 0.16, 0.14, ld + 0.16, lxCenter, 0.07, lzCenter, {
        fill: 0xf8fafc,
        opacity: 0.72,
        edgeColor: 0x334155,
        renderOrder: 1,
      });
      addArchBox(group, lw, floorH - 0.14, ld, lxCenter, floorH / 2 + 0.05, lzCenter, {
        fill: 0xffffff,
        opacity: 0.36,
        edgeColor: 0x25313e,
        renderOrder: 2,
      });
      addArchBox(group, lw - 0.1, floorH - 0.2, 0.08, lxCenter, floorH / 2, -1.1, {
        fill: 0xf8fafc,
        opacity: 0.42,
        edgeColor: 0x64748b,
        edgeOpacity: 0.65,
        renderOrder: 2,
      });
      addArchBox(group, 0.08, floorH - 0.2, 3.4, 4.55, floorH / 2, 0.65, {
        fill: 0xf8fafc,
        opacity: 0.45,
        edgeColor: 0x64748b,
        edgeOpacity: 0.65,
        renderOrder: 2,
      });
      addArchBox(group, 0.08, floorH - 0.2, 3.4, 5.45, floorH / 2, 0.65, {
        fill: 0xf8fafc,
        opacity: 0.45,
        edgeColor: 0x64748b,
        edgeOpacity: 0.65,
        renderOrder: 2,
      });

      if (roomsSpec.hasStairsUp) {
        addSwitchbackStaircase(group, 5.0, 0.82, 0.14, floorH - 0.14, 2.25, -0.95);
      }

      if (roomsSpec.backFullCode) {
        addWindowOutline(group, 2.4, 1.15, 3.0, 1.45, lz0 - 0.01);
        addWindowOutline(group, 2.4, 1.15, 7.0, 1.45, lz0 - 0.01);
        registerInteractiveRoom(
          group,
          roomsSpec.backFullCode,
          zoneTag,
          lw - 0.16,
          floorH - 0.2,
          3.2,
          lxCenter,
          0.12,
          -2.75,
          0.55
        );
      } else {
        addArchBox(group, 0.08, floorH - 0.2, 3.2, 5.0, floorH / 2, -2.75, {
          fill: 0xf8fafc,
          opacity: 0.45,
          edgeColor: 0x64748b,
          edgeOpacity: 0.65,
          renderOrder: 2,
        });
        if (roomsSpec.backLeftCode) {
          addWindowOutline(group, 1.7, 1.1, 2.6, 1.45, lz0 - 0.01);
          registerInteractiveRoom(
            group,
            roomsSpec.backLeftCode,
            zoneTag,
            4.25,
            floorH - 0.2,
            3.2,
            2.78,
            0.12,
            -2.75,
            0.55
          );
        }
        if (roomsSpec.backRightCode) {
          addWindowOutline(group, 1.7, 1.1, 7.2, 1.45, lz0 - 0.01);
          registerInteractiveRoom(
            group,
            roomsSpec.backRightCode,
            zoneTag,
            4.25,
            floorH - 0.2,
            3.2,
            7.22,
            0.12,
            -2.75,
            0.55
          );
        }
      }

      addWindowOutline(group, 2.8, 1.35, 2.55, 1.45, lz1 + 0.01);
      registerInteractiveRoom(
        group,
        roomsSpec.frontLeftCode,
        zoneTag,
        3.85,
        floorH - 0.2,
        3.4,
        2.58,
        0.12,
        0.65,
        0.55
      );

      addWindowOutline(group, 2.8, 1.35, 7.45, 1.45, lz1 + 0.01);
      registerInteractiveRoom(
        group,
        roomsSpec.frontRightCode,
        zoneTag,
        3.85,
        floorH - 0.2,
        3.4,
        7.42,
        0.12,
        0.65,
        0.55
      );

      if (roomsSpec.has2FFrame) {
        const frameDepth = 0.55;
        addArchBox(group, 4.35, 0.22, frameDepth, 2.65, floorH - 0.05, lz1 + frameDepth / 2, {
          fill: 0xe2e8f0,
          opacity: 0.78,
          edgeColor: 0x25313e,
          renderOrder: 4,
        });
        addArchBox(group, 4.35, 0.22, frameDepth, 2.65, 0.12, lz1 + frameDepth / 2, {
          fill: 0xe2e8f0,
          opacity: 0.78,
          edgeColor: 0x25313e,
          renderOrder: 4,
        });
        addArchBox(group, 0.22, floorH, frameDepth, 0.58, floorH / 2, lz1 + frameDepth / 2, {
          fill: 0xe2e8f0,
          opacity: 0.78,
          edgeColor: 0x25313e,
          renderOrder: 4,
        });
        addArchBox(group, 0.22, floorH, frameDepth, 4.72, floorH / 2, lz1 + frameDepth / 2, {
          fill: 0xe2e8f0,
          opacity: 0.78,
          edgeColor: 0x25313e,
          renderOrder: 4,
        });
      }

      if (floorKey === '2F' || floorKey === '3F') {
        const bRailY = 0.92;
        const bRailZ = lz1 + 0.08;
        group.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(lx0 + 0.25, bRailY, bRailZ),
              new THREE.Vector3(4.45, bRailY, bRailZ),
            ]),
            new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.78 })
          )
        );
        group.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(5.55, bRailY, bRailZ),
              new THREE.Vector3(lx1 - 0.25, bRailY, bRailZ),
            ]),
            new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.78 })
          )
        );
      }

      for (let s = 0; s < 4; s++) {
        const sz = lz1 - 0.2 - s * 0.24;
        group.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(lx1 + 0.16, 0, sz),
              new THREE.Vector3(lx1 + 0.16, floorH, sz),
            ]),
            new THREE.LineBasicMaterial({ color: 0x9c7a5b, transparent: true, opacity: 0.78 })
          )
        );
      }
    };

    buildMainLodgeFloor(floor1Group, 'lodge-1F', '1F', {
      backLeftCode: 'A1',
      backRightCode: 'B1',
      frontLeftCode: 'A',
      frontRightCode: 'B',
      hasStairsUp: true,
    });
    buildMainLodgeFloor(floor2Group, 'lodge-2F', '2F', {
      backLeftCode: 'C1',
      backRightCode: 'D1',
      frontLeftCode: 'C',
      frontRightCode: 'D',
      hasStairsUp: true,
      has2FFrame: true,
    });
    buildMainLodgeFloor(floor3Group, 'lodge-3F', '3F', {
      backFullCode: 'E1',
      frontLeftCode: 'E',
      frontRightCode: 'F',
      hasStairsUp: true,
    });

    // Roof + Parapet Wood Slats + Central Stairwell Tower (屋突)
    addArchBox(roofGroup, lw + 0.28, 0.22, ld + 0.28, lxCenter, 0.11, lzCenter, {
      fill: 0xf8fafc,
      opacity: 0.65,
      edgeColor: 0x25313e,
      renderOrder: 3,
    });
    for (let i = 0; i <= 11; i++) {
      const sx = lx0 + (lw * i) / 11;
      roofGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(sx, 0.22, lz1 + 0.12),
            new THREE.Vector3(sx, 0.65, lz1 + 0.12),
          ]),
          new THREE.LineBasicMaterial({ color: 0x9c7a5b, transparent: true, opacity: 0.45 })
        )
      );
    }
    roofGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(lx0, 0.65, lz1 + 0.12),
          new THREE.Vector3(lx1, 0.65, lz1 + 0.12),
        ]),
        new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.68 })
      )
    );
    addArchBox(roofGroup, 2.2, 1.75, 2.4, lxCenter, 0.22 + 0.875, lzCenter - 0.3, {
      fill: 0xf1f5f9,
      opacity: 0.58,
      edgeColor: 0x334155,
      renderOrder: 4,
    });

    /* ==================== 7. 遠右側山坡：餐廳（早餐區）＋ 緊貼正下方烹煮區（左側階梯） ==================== */
    // Positioned further right & parallel to the curving right-side mountain road (~38° angle, matching aerial photo!)
    const rightRidgeGroup = new THREE.Group();
    rightRidgeGroup.position.set(21.4, 0, -2.0);
    rightRidgeGroup.rotation.y = 0.66; // ~38° parallel to the right-side mountain road in aerial photo!
    scene.add(rightRidgeGroup);

    // Solid opaque retaining wall base under dining hall (blocks hidden rear lines!)
    addArchBox(rightRidgeGroup, 8.6, 3.6, 3.8, 0.1, 1.8, -1.2, {
      fill: 0xf8fafc,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.55,
      solid: true,
    });
    // 餐廳（早餐區）
    addArchBox(rightRidgeGroup, 7.2, 2.35, 3.4, 0.2, 3.6 + 1.175, -1.0, {
      fill: 0xffffff,
      opacity: 0.44,
      edgeColor: 0x475569,
      renderOrder: 2,
    });
    addPitchedRoof(rightRidgeGroup, 7.6, 3.9, 0.9, 0.2, 3.6 + 2.35, -1.0, 0xf1f5f9, 0x475569);
    for (const wx of [-2.0, -0.5, 1.0, 2.5]) {
      addWindowOutline(rightRidgeGroup, 1.25, 1.1, wx, 3.6 + 1.25, 0.71);
    }

    // 烹煮區（餐廳正下方長條遮雨棚 — 無尾端主人帳棚、階梯在左側！）
    addArchBox(rightRidgeGroup, 7.6, 0.8, 3.0, 0.2, 0.4, 2.3, {
      fill: 0xf4f7fa,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.52,
      solid: true,
    });
    const pergolaRoof = addArchBox(rightRidgeGroup, 7.4, 0.1, 2.65, 0.2, 3.25, 2.15, {
      fill: 0xeef2f6,
      opacity: 0.52,
      edgeColor: 0x64748b,
      edgeOpacity: 0.68,
      renderOrder: 4,
    });
    pergolaRoof.rotation.x = 0.08;
    for (const px of [-3.2, -0.9, 1.4, 3.6]) {
      rightRidgeGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(px, 0.8, 3.35),
            new THREE.Vector3(px, 3.12, 3.35),
          ]),
          new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.62 })
        )
      );
    }
    for (const tx of [-2.2, -0.6, 1.0, 2.6]) {
      addArchBox(rightRidgeGroup, 1.1, 0.44, 0.68, tx, 1.02, 2.1, {
        fill: 0xffffff,
        opacity: 0.6,
        edgeColor: 0x94a3b8,
        edgeOpacity: 0.55,
        renderOrder: 3,
      });
    }
    // Stairs on the LEFT side of the cooking pergola climbing up to the dining hall level!
    addDescendingRetainingStairs(rightRidgeGroup, -3.5, -4.6, 3.6, 0.8, 1.45, 0.95, 8);

    /* ==================== 8. LANDMARK CALLOUT ANCHORS ==================== */
    const landmarks: LandmarkEntry[] = [];
    const addLandmarkAnchor = (
      id: string,
      label: string,
      x: number,
      y: number,
      z: number,
      parent: THREE.Object3D = scene,
      zoneTag?: HighlightZoneId
    ) => {
      const a = new THREE.Object3D();
      a.position.set(x, y, z);
      parent.add(a);
      landmarks.push({ id, label, zoneTag, anchorObj: a });
    };
    addLandmarkAnchor('parking', '停車場 P', -15.4, 3.6, 0.3);
    addLandmarkAnchor('rear-road', '後方斜坡車道', -4.2, 5.4, -7.0);
    addLandmarkAnchor('rear-parking', '後方小平台 P', 17.4, 8.95, -8.3);
    addLandmarkAnchor('deck', '大觀景平台', 0.4, 4.15, 6.0);
    addLandmarkAnchor('lodge', '侑德心悅（本館）', lxCenter, 13.4, lzCenter);
    addLandmarkAnchor('dining', '餐廳（早餐區）', 0.2, 7.15, -1.0, rightRidgeGroup, 'dining-cook');
    // All Outdoor Cooking Zones (doorway L/R for lower cabins + side tent + villa/cabin patios + dining pergola)
    addLandmarkAnchor('cook-main', '烹煮區', 0.2, 3.75, 2.35, rightRidgeGroup, 'dining-cook');
    addLandmarkAnchor('cook-tent', '烹煮區', 12.15, 5.45, -0.4, scene, 'dining-cook');
    addLandmarkAnchor('cook-villa', '烹煮區', vx, 3.85, 2.25, scene, 'upper-cabins');
    addLandmarkAnchor('cook-cabin', '烹煮區', cx, 3.85, 2.15, scene, 'upper-cabins');
    addLandmarkAnchor('cook-lower-l', '烹煮區', -6.8, 1.1, 6.4, scene, 'lower-cabins');
    addLandmarkAnchor('cook-lower-r', '烹煮區', 7.35, 1.1, 6.4, scene, 'lower-cabins');

    /* ==================== 9. ZONE & ROOM SPOTLIGHT HIGHLIGHTING ==================== */
    const updateRoomColors = () => {
      const { byCode: codeMap, stayMap: sm, blockMap: bm, resolveBarColorClass: resolveCls } =
        callbacksRef.current;
      const hoveredId = hoveredRoomIdRef.current;
      const zone = activeZoneRef.current;

      roomEntries.forEach((entry, code) => {
        const room = codeMap.get(code);
        if (!room) return;
        const staying = sm.get(room.id);
        const activeBlock = bm.get(room.id);
        const isHovered = hoveredId === room.id;
        const isInActiveZone = zone === 'all' || entry.zoneTag === zone;

        let style = VACANT_STYLE;
        if (!staying && activeBlock) {
          style = BLOCKED_STYLE;
        } else if (staying) {
          const cls = resolveCls(staying);
          style = BAR_PALETTE[cls] ?? BAR_PALETTE['bar-blue'];
        }

        if (isHovered) {
          entry.floorMat.color.setHex(style.isOccupied ? style.hex : 0x00b8a9);
          entry.floorMat.opacity = style.isOccupied ? 0.95 : 0.48;
          entry.volumeMat.color.setHex(0x00b8a9);
          entry.volumeMat.opacity = 0.24;
          entry.wireMat.opacity = 0.95;
        } else if (!isInActiveZone) {
          // Softly dim rooms outside the highlighted zone so target rooms pop immediately
          entry.floorMat.color.setHex(style.hex);
          entry.floorMat.opacity = style.isOccupied ? 0.2 : 0.12;
          entry.volumeMat.color.setHex(0xffffff);
          entry.volumeMat.opacity = 0.01;
          entry.wireMat.opacity = 0;
        } else {
          // Highlighted zone (or All)
          entry.floorMat.color.setHex(style.hex);
          entry.floorMat.opacity = zone !== 'all' ? Math.min(0.92, style.opacity + 0.14) : style.opacity;
          entry.volumeMat.color.setHex(style.isOccupied ? style.hex : 0x00b8a9);
          entry.volumeMat.opacity =
            zone !== 'all' ? (style.isOccupied ? 0.22 : 0.14) : style.isOccupied ? 0.13 : 0.03;
          entry.wireMat.opacity = zone !== 'all' ? 0.72 : 0;
        }
      });
    };

    let camAnim: {
      startPos: THREE.Vector3;
      endPos: THREE.Vector3;
      startTarget: THREE.Vector3;
      endTarget: THREE.Vector3;
      progress: number;
    } | null = null;

    const focusZone = (zone: HighlightZoneId) => {
      const p = ZONE_CAMERA_PRESETS[zone];
      camAnim = {
        startPos: camera.position.clone(),
        endPos: new THREE.Vector3(...p.pos),
        startTarget: controls.target.clone(),
        endTarget: new THREE.Vector3(...p.target),
        progress: 0,
      };
    };

    const cancelCamAnim = () => {
      camAnim = null;
    };
    controls.addEventListener('start', cancelCamAnim);

    sceneApiRef.current = {
      roomEntries,
      focusZone,
      updateRoomColors,
    };
    updateRoomColors();

    /* ==================== 10. POINTER RAYCASTING ==================== */
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos: { x: number; y: number } | null = null;

    const getRaycastHitRoom = (clientX: number, clientY: number): Room | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(hitMeshes, false);
      if (hits.length === 0) return null;
      const code = hits[0].object.userData.roomCode as string;
      return callbacksRef.current.byCode.get(code) ?? null;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      const hitRoom = getRaycastHitRoom(e.clientX, e.clientY);
      const nextId = hitRoom ? hitRoom.id : null;
      renderer.domElement.style.cursor = hitRoom ? 'pointer' : 'grab';
      if (nextId !== hoveredRoomIdRef.current) {
        hoveredRoomIdRef.current = nextId;
        setHoveredRoomId(nextId);
        updateRoomColors();
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointerDownPos) return;
      const dist = Math.hypot(
        e.clientX - pointerDownPos.x,
        e.clientY - pointerDownPos.y
      );
      pointerDownPos = null;
      if (dist > 6) return;
      const hitRoom = getRaycastHitRoom(e.clientX, e.clientY);
      if (hitRoom) {
        handleRoomTrigger(hitRoom);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    /* ==================== 11. RESIZE OBSERVER & ANIMATION LOOP ==================== */
    const handleResize = () => {
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 580;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    const projVec = new THREE.Vector3();
    let rafId = 0;

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);

      if (camAnim) {
        camAnim.progress = Math.min(1, camAnim.progress + 0.055);
        const ease = 1 - Math.pow(1 - camAnim.progress, 3);
        camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
        controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, ease);
        if (camAnim.progress >= 1) {
          camAnim = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      const cwPx = container.clientWidth;
      const chPx = container.clientHeight;
      const zone = activeZoneRef.current;

      roomEntries.forEach((entry, code) => {
        const el = labelRefs.current.get(code);
        if (!el) return;

        entry.anchorObj.getWorldPosition(projVec);
        projVec.project(camera);
        if (projVec.z > 1) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }

        const isDimmed = zone !== 'all' && entry.zoneTag !== zone;
        const sx = (projVec.x * 0.5 + 0.5) * cwPx;
        const sy = (-projVec.y * 0.5 + 0.5) * chPx;
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
        el.style.opacity = isDimmed ? '0.28' : '1';
        el.style.pointerEvents = 'auto';
      });

      landmarks.forEach((lm) => {
        const el = landmarkRefs.current.get(lm.id);
        if (!el) return;
        lm.anchorObj.getWorldPosition(projVec);
        projVec.project(camera);
        if (projVec.z > 1) {
          el.style.opacity = '0';
          return;
        }
        const isDimmed =
          zone !== 'all' && lm.zoneTag !== undefined && lm.zoneTag !== zone;
        const sx = (projVec.x * 0.5 + 0.5) * cwPx;
        const sy = (-projVec.y * 0.5 + 0.5) * chPx;
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
        el.style.opacity = isDimmed ? '0.3' : '1';
      });
    };

    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', cancelCamAnim);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneApiRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneApiRef.current?.updateRoomColors();
  }, [rooms, stayMap, blockMap, hoveredRoomId, activeZone, resolveBarColorClass]);

  const handleSelectZone = (zone: HighlightZoneId) => {
    setActiveZone(zone);
    sceneApiRef.current?.focusZone(zone);
  };

  const hoveredRoom = hoveredRoomId
    ? rooms.find((r) => r.id === hoveredRoomId) ?? null
    : null;
  const hoveredStay = hoveredRoom ? stayMap.get(hoveredRoom.id) : undefined;
  const hoveredBlock = hoveredRoom ? blockMap.get(hoveredRoom.id) : undefined;
  const hoveredDepart = hoveredRoom ? departMap.get(hoveredRoom.id) : undefined;

  const standardRoomsList = useMemo(
    () => rooms.filter((r) => STANDARD_CODES.has(r.code)),
    [rooms]
  );

  return (
    <div className="campus3d-shell is-webgl">
      {/* Top 3D Spotlight & Zone Highlight Controls */}
      <div className="campus3d-controls-bar">
        <div className="campus3d-control-group" role="tablist" aria-label="區域高亮聚焦">
          <span className="campus3d-ctrl-label">
            <Crosshair size={13} />
            區域高亮
          </span>
          {(
            [
              { id: 'all', label: '全園區' },
              { id: 'lodge-3F', label: '本館 3F' },
              { id: 'lodge-2F', label: '本館 2F' },
              { id: 'lodge-1F', label: '本館 1F' },
              { id: 'upper-cabins', label: '上層別墅/木屋' },
              { id: 'lower-cabins', label: '下層景觀木屋' },
              { id: 'dining-cook', label: '餐廳/烹煮區' },
            ] as Array<{ id: HighlightZoneId; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={activeZone === opt.id}
              className={`campus3d-ctrl-btn ${activeZone === opt.id ? 'is-active' : ''}`}
              onClick={() => handleSelectZone(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="campus3d-control-group" aria-label="標籤與重置">
          <button
            type="button"
            className={`campus3d-ctrl-btn ${showLabels ? 'is-active-subtle' : ''}`}
            title="切換顯示房號與地標標籤"
            onClick={() => setShowLabels((v) => !v)}
          >
            <Tag size={12} />
            標籤
          </button>
          <button
            type="button"
            className="campus3d-ctrl-btn"
            title="重置全園區視角"
            onClick={() => handleSelectZone('all')}
          >
            <RotateCcw size={12} />
            重置視角
          </button>
        </div>
      </div>

      {/* Live Room Readout Strip */}
      <div className="campus3d-readout">
        {hoveredRoom ? (
          <>
            <div className="campus3d-readout-main">
              <strong>{hoveredRoom.name}</strong>
              {hoveredStay ? (
                <span>
                  {hoveredStay.guestName}・
                  {getDepositTrackingState(hoveredStay, todayISO) ===
                  'deposit_overdue'
                    ? '逾期未匯'
                    : BOOKING_STATUS_LABELS[hoveredStay.status]}
                  ・
                  {getBalanceDue(hoveredStay) > 0
                    ? `尾款 $${getBalanceDue(hoveredStay).toLocaleString()}`
                    : '已付清'}
                </span>
              ) : hoveredBlock ? (
                <span>維護鎖房：{hoveredBlock.reason}</span>
              ) : (
                <span>
                  空房（${hoveredRoom.standardRate.toLocaleString()} / 晚）
                  {hoveredDepart ? `・上午退房：${hoveredDepart.guestName}` : ''}
                </span>
              )}
            </div>
            <div className="campus3d-readout-actions">
              <span
                className={`campus3d-hk-pill ${
                  hoveredRoom.housekeepingStatus === 'dirty'
                    ? 'is-dirty'
                    : 'is-clean'
                }`}
              >
                {HOUSEKEEPING_LABELS[hoveredRoom.housekeepingStatus]}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  void onToggleHousekeeping(
                    hoveredRoom.id,
                    hoveredRoom.housekeepingStatus === 'dirty'
                      ? 'clean'
                      : 'dirty'
                  )
                }
              >
                切換房務
              </button>
            </div>
          </>
        ) : (
          <div className="campus3d-readout-hint">
            <span>
              點選上方區域即可高亮聚焦，或滑鼠拖曳 360° 旋轉、點擊任一房間立即訂房／檢視明細
            </span>
          </div>
        )}
      </div>

      {/* Full-Width Interactive WebGL 3D Canvas + Projected Architectural Callouts */}
      <div className="campus3d-webgl-stage">
        <div ref={mountRef} className="campus3d-canvas-host" />

        <div
          className={`campus3d-overlay ${showLabels ? '' : 'is-hidden'}`}
          aria-hidden={!showLabels}
        >
          {/* Landmark Labels */}
          {[
            { id: 'parking', label: '停車場 P', kind: 'landmark' },
            { id: 'rear-road', label: '後方斜坡車道', kind: 'cook' },
            { id: 'rear-parking', label: '後方小平台 P', kind: 'landmark' },
            { id: 'deck', label: '大觀景平台', kind: 'landmark' },
            { id: 'dining', label: '餐廳（早餐區）', kind: 'landmark' },
            { id: 'lodge', label: '侑德心悅（本館）', kind: 'hero' },
            { id: 'cook-main', label: '烹煮區', kind: 'cook' },
            { id: 'cook-tent', label: '烹煮區', kind: 'cook' },
            { id: 'cook-villa', label: '烹煮區', kind: 'cook' },
            { id: 'cook-cabin', label: '烹煮區', kind: 'cook' },
            { id: 'cook-lower-l', label: '烹煮區', kind: 'cook' },
            { id: 'cook-lower-r', label: '烹煮區', kind: 'cook' },
          ].map((lm) => (
            <div
              key={lm.id}
              ref={(el) => {
                if (el) landmarkRefs.current.set(lm.id, el);
                else landmarkRefs.current.delete(lm.id);
              }}
              className={`campus3d-landmark-tag ${
                lm.kind === 'hero'
                  ? 'is-hero'
                  : lm.kind === 'cook'
                    ? 'is-cook'
                    : ''
              }`}
            >
              {lm.label}
            </div>
          ))}

          {/* Interactive Room Callout Pills */}
          {standardRoomsList.map((room) => {
            const vis = getRoomVisual(room);
            const isHovered = hoveredRoomId === room.id;
            return (
              <button
                key={room.id}
                type="button"
                ref={(el) => {
                  if (el) labelRefs.current.set(room.code, el);
                  else labelRefs.current.delete(room.code);
                }}
                className={`campus3d-room-pin ${
                  vis.kind === 'occupied'
                    ? 'is-occupied'
                    : vis.kind === 'blocked'
                      ? 'is-blocked'
                      : 'is-vacant'
                } ${isHovered ? 'is-hovered' : ''}`}
                style={{
                  backgroundColor: vis.style.cssFill,
                  color: vis.style.cssText,
                }}
                onMouseEnter={() => setHoveredRoomId(room.id)}
                onMouseLeave={() =>
                  setHoveredRoomId((prev) => (prev === room.id ? null : prev))
                }
                onClick={() => handleRoomTrigger(room)}
              >
                <span className="campus3d-pin-code">{room.code}</span>
                {vis.kind !== 'vacant' && (
                  <span className="campus3d-pin-guest">{vis.subtitle}</span>
                )}
                {vis.isDirty && (
                  <span className="campus3d-pin-dirty" title="待打掃" />
                )}
              </button>
            );
          })}
        </div>

        <div className="campus3d-compass-hint" aria-hidden="true">
          ▼ 拉拉山 180° 山谷雲海方向
        </div>
      </div>

      {/* Extra Custom Rooms */}
      {extraRooms.length > 0 && renderExtraRoom && (
        <div className="campus3d-extra-wrap">
          <div className="campus3d-extra-title">新增自訂房型</div>
          <div className="arch-extra-grid">
            {extraRooms.map((room) => (
              <div key={room.id} className="arch-room-slot">
                {renderExtraRoom(room)}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
