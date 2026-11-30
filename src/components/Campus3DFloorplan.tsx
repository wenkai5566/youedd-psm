import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Crosshair, ParkingSquare, RotateCcw, Tag, Trees, X } from 'lucide-react';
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

type ParkingSpotId = 'parking-lower' | 'parking-main' | 'parking-rear';

interface ParkingSpotMeta {
  id: ParkingSpotId;
  title: string;
  capacity: number;
  detail: string;
  anchor: [number, number, number];
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
}

const PARKING_SPOTS: ParkingSpotMeta[] = [
  {
    id: 'parking-lower',
    title: '景觀木屋前停車場',
    capacity: 2,
    detail: '景觀四人兩房木屋階梯下來正前方至道路之間（前後停放 2 台車）',
    anchor: [-8.6, 0.9, 7.6],
    cameraPos: [-12.0, 11.0, 19.5],
    cameraTarget: [-8.2, 0.8, 7.4],
  },
  {
    id: 'parking-main',
    title: '上層大停車場',
    capacity: 10,
    detail: '園區上層左側主停車場（獨棟別墅旁，空間寬敞）',
    anchor: [-15.2, 3.65, -0.2],
    cameraPos: [-22.5, 14.5, 16.5],
    cameraTarget: [-15.0, 3.2, -0.4],
  },
  {
    id: 'parking-rear',
    title: '後方高處小平台停車場',
    capacity: 2,
    detail: '後方斜坡車道最上方小平台（約 3F 高度）',
    anchor: [16.8, 8.95, -9.8],
    cameraPos: [10.0, 18.5, 9.5],
    cameraTarget: [16.5, 8.2, -9.6],
  },
];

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
    opacity: 0.78,
    isOccupied: true,
  },
  'bar-blue': {
    hex: 0x3898ec,
    cssFill: '#3898EC',
    cssText: '#FFFFFF',
    opacity: 0.78,
    isOccupied: true,
  },
  'bar-amber': {
    hex: 0xf39c12,
    cssFill: '#F39C12',
    cssText: '#FFFFFF',
    opacity: 0.8,
    isOccupied: true,
  },
  'bar-red': {
    hex: 0xe74c3c,
    cssFill: '#E74C3C',
    cssText: '#FFFFFF',
    opacity: 0.82,
    isOccupied: true,
  },
  'bar-teal': {
    hex: 0x00b8a9,
    cssFill: '#00B8A9',
    cssText: '#FFFFFF',
    opacity: 0.78,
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
    opacity: 0.78,
    isOccupied: true,
  },
  'bar-group-1': {
    hex: 0x3898ec,
    cssFill: '#3898EC',
    cssText: '#FFFFFF',
    opacity: 0.78,
    isOccupied: true,
  },
  'bar-group-2': {
    hex: 0x8b5cf6,
    cssFill: '#8B5CF6',
    cssText: '#FFFFFF',
    opacity: 0.78,
    isOccupied: true,
  },
  'bar-group-3': {
    hex: 0xec4899,
    cssFill: '#EC4899',
    cssText: '#FFFFFF',
    opacity: 0.78,
    isOccupied: true,
  },
};

const VACANT_STYLE: PaletteStyle = {
  hex: 0xffffff,
  cssFill: '#FFFFFF',
  cssText: '#25313E',
  opacity: 0.45,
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
  all: { pos: [-13.5, 28, 37], target: [2.0, 3.8, -0.5] },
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
 * or a high-key bright opaque matte architectural block (retaining bases/bridges/slabs).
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
    opacity = 0.42,
    edgeColor = 0x334155,
    edgeOpacity = 0.72,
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
 * Creates a bright SOLID white architectural contour slab (Option C pure white campus)
 * with depthWrite enabled to block hidden underground lines, plus a single crisp top contour line.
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
    fill = 0xffffff,
    edgeColor = 0xcbd5e1,
    edgeOpacity = 0.85,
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
 * Computes left/right edges of a 3D road spine curve (level across width while sloping along path).
 */
function sampleRoadEdges(
  curve: THREE.CatmullRomCurve3,
  width: number,
  segs: number
) {
  const up = new THREE.Vector3(0, 1, 0);
  const leftTop: THREE.Vector3[] = [];
  const rightTop: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const horizTan = new THREE.Vector3(tan.x, 0, tan.z).normalize();
    const side = new THREE.Vector3().crossVectors(horizTan, up).normalize();
    leftTop.push(p.clone().addScaledVector(side, -width / 2));
    rightTop.push(p.clone().addScaledVector(side, width / 2));
  }
  return { leftTop, rightTop };
}

/**
 * Builds a continuous bright SOLID sloped road & retaining embankment along a 3D spine curve.
 */
function addSlopedRoadEmbankment(
  parent: THREE.Object3D,
  curve: THREE.CatmullRomCurve3,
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
    roadColor = 0xf7f7f4,
    wallColor = 0xfcfcfd,
    edgeColor = 0x94a3b8,
    edgeOpacity = 0.65,
    segs = 64,
  } = opts;

  const { leftTop, rightTop } = sampleRoadEdges(curve, width, segs);
  const roadPos: number[] = [];
  const roadIdx: number[] = [];
  const wallPos: number[] = [];
  const wallIdx: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const lt = leftTop[i];
    const rt = rightTop[i];
    roadPos.push(lt.x, lt.y + 0.02, lt.z, rt.x, rt.y + 0.02, rt.z);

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
      wallIdx.push(wa + 0, wa + 2, wb + 0, wb + 0, wa + 2, wb + 2);
      wallIdx.push(wa + 1, wb + 1, wa + 3, wb + 1, wb + 3, wa + 3);
    }
  }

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
 * Option C: Builds a smooth surrounding outer hillside mesh in pale sage-mist (#EBF3EE)
 * with soft architectural elevation contour lines so the campus sits naturally in Lalashan mountain terrain.
 */
function addSurroundingMountainSlope(
  parent: THREE.Object3D,
  xMin: number,
  xMax: number,
  zMin: number,
  zMax: number,
  heightFn: (x: number, z: number) => number,
  opts: {
    color?: number;
    contourColor?: number;
    contourStep?: number;
    nx?: number;
    nz?: number;
  } = {}
) {
  const {
    color = 0xebf3ee,
    contourColor = 0xc5d8cc,
    contourStep = 2.0,
    nx = 32,
    nz = 24,
  } = opts;

  const positions: number[] = [];
  const indices: number[] = [];
  for (let iz = 0; iz <= nz; iz++) {
    const tz = iz / nz;
    const z = zMin + (zMax - zMin) * tz;
    for (let ix = 0; ix <= nx; ix++) {
      const tx = ix / nx;
      const x = xMin + (xMax - xMin) * tx;
      positions.push(x, heightFn(x, z), z);
    }
  }
  const stride = nx + 1;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({
      color,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    })
  );
  mesh.renderOrder = -1;
  parent.add(mesh);

  // Subtle horizontal contour rib lines marching across the surrounding hillside
  const contourMat = new THREE.LineBasicMaterial({
    color: contourColor,
    transparent: true,
    opacity: 0.55,
  });
  const rows = Math.max(3, Math.floor((zMax - zMin) / contourStep));
  for (let r = 1; r < rows; r++) {
    const z = zMin + ((zMax - zMin) * r) / rows;
    const pts: THREE.Vector3[] = [];
    for (let ix = 0; ix <= nx; ix++) {
      const x = xMin + ((xMax - xMin) * ix) / nx;
      pts.push(new THREE.Vector3(x, heightFn(x, z) + 0.03, z));
    }
    parent.add(
      new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), contourMat)
    );
  }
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
  width = 1.22
) {
  const len = Math.abs(zTo - zFrom);
  const cz = (zFrom + zTo) / 2;
  addArchBox(parent, width, 0.15, len, x, y, cz, {
    fill: 0xf1f5f9,
    edgeColor: 0x64748b,
    edgeOpacity: 0.72,
    solid: true,
  });
  const railY = y + 0.76;
  const railMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.62,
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
 * Adds the authentic rear-right 3F outdoor steel staircase rising from the pedestrian-side concrete abutment
 * up 1 story onto the 3F skybridge landing — strictly IN FRONT OF (never crossing) the rear vehicle road!
 */
function addRear3FSteelStairs(
  parent: THREE.Object3D,
  x: number,
  bottomZ: number,
  topZ: number,
  bottomY: number,
  topY: number,
  width = 1.12,
  steps = 9
) {
  // Concrete abutment beside the pedestrian walkway (strictly in front of rear vehicle road!)
  addArchBox(parent, width + 0.45, 0.55, 0.72, x, bottomY - 0.22, bottomZ - 0.22, {
    fill: 0xf8fafc,
    edgeColor: 0x94a3b8,
    edgeOpacity: 0.6,
    solid: true,
  });

  const colMat = new THREE.LineBasicMaterial({
    color: 0x475569,
    transparent: true,
    opacity: 0.76,
  });
  for (const dx of [-width / 2, width / 2]) {
    parent.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x + dx, bottomY - 0.1, topZ),
          new THREE.Vector3(x + dx, topY, topZ),
        ]),
        colMat
      )
    );
  }

  const railMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.6,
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
          new THREE.Vector3(x + dx, bottomY + 0.76, bottomZ),
          new THREE.Vector3(x + dx, topY + 0.76, topZ),
        ]),
        railMat
      )
    );
  }

  const dz = (topZ - bottomZ) / steps;
  const dy = (topY - bottomY) / steps;
  for (let i = 0; i < steps; i++) {
    const sy = bottomY + dy * (i + 0.5);
    const sz = bottomZ + dz * (i + 0.5);
    addArchBox(parent, width - 0.08, 0.06, Math.abs(dz) * 0.82, x, sy, sz, {
      fill: 0xe2e8f0,
      solid: true,
      noEdges: true,
    });
  }
}

/**
 * Adds a crisp architectural window outline on a building facade.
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
 * Adds a full-height floor-to-ceiling sliding glass door or panoramic picture window
 * (used for Main Lodge rear sliding doors and lower right-front panoramic glass wall).
 */
function addSlidingGlassDoor(
  parent: THREE.Object3D,
  w: number,
  h: number,
  x: number,
  baseY: number,
  z: number,
  panels = 2
) {
  const cy = baseY + h / 2;
  const glassMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  glassMesh.position.set(x, cy, z);
  glassMesh.renderOrder = 3;
  parent.add(glassMesh);

  // Outer perimeter frame + vertical panel division lines
  const hw = w / 2;
  const hh = h / 2;
  const framePts: number[] = [
    x - hw, cy - hh, z, x + hw, cy - hh, z,
    x + hw, cy - hh, z, x + hw, cy + hh, z,
    x + hw, cy + hh, z, x - hw, cy + hh, z,
    x - hw, cy + hh, z, x - hw, cy - hh, z,
  ];
  for (let i = 1; i < panels; i++) {
    const px = x - hw + (w * i) / panels;
    framePts.push(px, cy - hh, z, px, cy + hh, z);
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(framePts, 3));
  parent.add(
    new THREE.LineSegments(
      lineGeo,
      new THREE.LineBasicMaterial({
        color: 0x475569,
        transparent: true,
        opacity: 0.62,
      })
    )
  );
}

/**
 * Adds a minimalist architectural entrance signboard at the bottom retaining wall road entry.
 */
function addEntranceSignboard(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  rotY = 0
) {
  const g = new THREE.Group();
  g.position.set(x, baseY, z);
  g.rotation.y = rotY;
  parent.add(g);

  // Two slim posts
  const postMat = new THREE.LineBasicMaterial({ color: 0x5c4a3b, transparent: true, opacity: 0.85 });
  for (const px of [-1.05, 1.05]) {
    g.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(px, 0, 0),
          new THREE.Vector3(px, 1.35, 0),
        ]),
        postMat
      )
    );
  }
  // Horizontal warm-wood-framed signboard panel
  addArchBox(g, 2.45, 0.95, 0.14, 0, 0.92, 0, {
    fill: 0x8b6b4f,
    edgeColor: 0x5c4a3b,
    edgeOpacity: 0.9,
    solid: true,
  });
  // Crisp pale cream inner sign plaque
  addArchBox(g, 2.2, 0.72, 0.04, 0, 0.92, 0.08, {
    fill: 0xfdfcf8,
    edgeColor: 0xd6c7b5,
    edgeOpacity: 0.8,
    solid: true,
  });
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
  roofColor = 0xf4f7fa,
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
    opacity: 0.45,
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
        opacity: 0.75,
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
      fill: 0xf8fafc,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.42,
      solid: true,
    });
  }
  const railZ = z + depth / 2;
  parent.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(topX, topY + 0.68, railZ),
        new THREE.Vector3(botX, botY + 0.68, railZ),
      ]),
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.6 })
    )
  );
}

/**
 * Terrain-hugging natural hillside stepped path (clean sloped ramp + tread tick lines).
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
      color: 0xf6f7f4,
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

  const dz = (endZ - startZ) / steps;
  const dy = rise / steps;
  const treadPts: number[] = [];
  for (let i = 1; i <= steps; i++) {
    const sz = startZ + dz * i;
    const sy = startY + dy * i + 0.025;
    treadPts.push(x - width / 2, sy, sz, x + width / 2, sy, sz);
  }
  const treadGeo = new THREE.BufferGeometry();
  treadGeo.setAttribute('position', new THREE.Float32BufferAttribute(treadPts, 3));
  parent.add(
    new THREE.LineSegments(
      treadGeo,
      new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.62 })
    )
  );

  parent.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x + width / 2 + 0.06, startY + 0.62, startZ),
        new THREE.Vector3(x + width / 2 + 0.06, endY + 0.62, endZ),
      ]),
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.55 })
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
    fill: 0xf8fafc,
    edgeColor: 0xcbd5e1,
    edgeOpacity: 0.72,
    solid: true,
  });
  addArchBox(parent, Math.min(1.15, w * 0.42), 0.4, Math.min(0.66, d * 0.42), x, baseY + 0.28, z, {
    fill: 0xffffff,
    opacity: 0.6,
    edgeColor: 0x94a3b8,
    edgeOpacity: 0.55,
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
        new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.58 })
      )
    );
  }
}

/**
 * Adds a standalone pyramid-canopy outdoor cooking pavilion.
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
    opacity: 0.62,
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
      color: 0xf1f5f9,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  canopyMesh.position.set(x, baseY + 1.94, z);
  canopyMesh.renderOrder = 4;
  canopyMesh.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(canopyGeo),
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.7 })
    )
  );
  parent.add(canopyMesh);
}

/**
 * Tree Option 2: Frosted translucent architectural scale-model cedar tree
 * (smooth tiered frosted-acrylic sage silhouette on slender stem — zero jagged wireframes).
 */
function addFrostedCedarTree(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  height = 5.2,
  radius = 1.35
) {
  const stemH = height * 0.28;
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.11, stemH, 8),
    new THREE.MeshLambertMaterial({ color: 0xc2cfc6 })
  );
  stem.position.set(x, baseY + stemH / 2, z);
  parent.add(stem);

  const canopyMat = new THREE.MeshLambertMaterial({
    color: 0xd4e5da,
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
  });

  // Two softly stacked rounded frosted cones for an architectural Lalashan cedar silhouette
  const lowerCone = new THREE.Mesh(
    new THREE.ConeGeometry(radius, height * 0.52, 16),
    canopyMat
  );
  lowerCone.position.set(x, baseY + stemH + height * 0.22, z);
  lowerCone.renderOrder = 5;
  parent.add(lowerCone);

  const upperCone = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.72, height * 0.44, 16),
    canopyMat
  );
  upperCone.position.set(x, baseY + stemH + height * 0.48, z);
  upperCone.renderOrder = 5;
  parent.add(upperCone);
}

/**
 * Tree Option 2: Frosted translucent architectural scale-model round broadleaf tree
 * (smooth frosted pale-sage sphere on slender stem).
 */
function addFrostedRoundTree(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  height = 4.2,
  radius = 1.35
) {
  const stemH = height * 0.48;
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.1, stemH, 8),
    new THREE.MeshLambertMaterial({ color: 0xc2cfc6 })
  );
  stem.position.set(x, baseY + stemH / 2, z);
  parent.add(stem);

  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 18, 14),
    new THREE.MeshLambertMaterial({
      color: 0xdbeae0,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    })
  );
  sphere.scale.set(1, 0.92, 1);
  sphere.position.set(x, baseY + stemH + radius * 0.7, z);
  sphere.renderOrder = 5;
  parent.add(sphere);
}

/**
 * Authentic U-shaped switchback interior staircase for each story of the main lodge (right -> back -> left).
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

  for (let i = 0; i < halfSteps; i++) {
    const sy = baseY + stepH * (i + 0.5);
    const sz = runStartZ - stepD * (i + 0.5);
    addArchBox(parent, flightW, stepH * 0.45, stepD, rightX, sy, sz, {
      fill: 0xe2e8f0,
      opacity: 0.56,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.5,
      renderOrder: 3,
    });
  }

  addArchBox(parent, totalW, 0.08, landingD, centerX, midY, backZ + landingD / 2, {
    fill: 0xe2e8f0,
    opacity: 0.62,
    edgeColor: 0x64748b,
    edgeOpacity: 0.56,
    renderOrder: 3,
  });

  for (let i = 0; i < halfSteps; i++) {
    const sy = midY + stepH * (i + 0.5);
    const sz = runEndZ + stepD * (i + 0.5);
    addArchBox(parent, flightW, stepH * 0.45, stepD, leftX, sy, sz, {
      fill: 0xe2e8f0,
      opacity: 0.56,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.5,
      renderOrder: 3,
    });
  }
}

/**
 * Interactive WebGL 3D Architectural Site Model (Option C + Frosted Model Trees):
 * - Bright pure-white campus embedded in pale sage-mist Lalashan outer mountain slopes
 * - Entrance signboard -> road hugging retaining wall seamlessly -> left hairpin -> behind 10-car parking -> rear sloping road -> 3F 2-car parking
 * - Dual rear layers behind Main Lodge: 2F pedestrian walkway (with 2F skybridges & right-side 3F steel stairs + skybridge) in front of the rear sloping vehicle road
 * - 3 clickable Parking P pins (2-car tandem lower, 10-car upper main, 2-car upper rear)
 * - Full-height rear sliding glass doors, wide panoramic lower-deck glass wall, long gentle L->R dining stairs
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
  const parkingRefs = useRef<Map<ParkingSpotId, HTMLButtonElement>>(new Map());

  const [activeZone, setActiveZone] = useState<HighlightZoneId>('all');
  const [selectedParkingId, setSelectedParkingId] =
    useState<ParkingSpotId | null>(null);
  const [showLabels, setShowLabels] = useState(true);
  const [showTrees, setShowTrees] = useState(true);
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
    focusCamera: (
      pos: [number, number, number],
      target: [number, number, number]
    ) => void;
    updateRoomColors: () => void;
    setTreesVisible: (visible: boolean) => void;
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

    const camera = new THREE.PerspectiveCamera(32, width / height, 0.5, 260);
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
    controls.maxDistance = 78;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minPolarAngle = 0.16;
    controls.update();

    /* ==================== 0. HIGH-KEY LUMINOUS STUDIO LIGHTING (OPTION C — ZERO HEAVY GRAY) ==================== */
    scene.add(new THREE.HemisphereLight(0xffffff, 0xf8fafc, 0.94));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.22);
    keyLight.position.set(16, 44, 28);
    scene.add(keyLight);

    /* ==================== 1. OUTER SURROUNDING LALASHAN MOUNTAIN TERRAIN (OPTION C PALE SAGE-MIST) ==================== */
    const outerTerrainGroup = new THREE.Group();
    scene.add(outerTerrainGroup);

    // 1.1 Rear mountain slope rising naturally behind the rear sloping road & upper retaining wall (Z: -10.5 .. -24.5)
    addSurroundingMountainSlope(
      outerTerrainGroup,
      -34,
      36,
      -24.5,
      -10.4,
      (x, z) => {
        const backDist = Math.max(0, -10.4 - z);
        // Matches the climbing rear road elevation along X + rises smoothly into the mountain behind!
        const roadElev =
          x < -12
            ? 3.2
            : x < 14.5
              ? 3.2 + ((x + 12) / 26.5) * 5.1
              : 8.3;
        return roadElev + 1.35 + backDist * 0.44 + Math.sin(x * 0.11) * 0.35;
      },
      { color: 0xebf3ee, contourColor: 0xc5d8cc, contourStep: 2.2 }
    );

    // 1.2 Upper rear retaining wall right along the back edge of the rear sloping vehicle road (Z ≈ -10.8)
    const rearOuterWallPts = [
      new THREE.Vector3(-23.0, 4.4, -5.8),
      new THREE.Vector3(-17.0, 4.5, -7.2),
      new THREE.Vector3(-11.5, 5.0, -8.5),
      new THREE.Vector3(-6.0, 5.8, -9.6),
      new THREE.Vector3(2.0, 7.1, -10.7),
      new THREE.Vector3(10.0, 8.4, -10.9),
      new THREE.Vector3(15.0, 9.6, -11.9),
      new THREE.Vector3(22.0, 9.8, -11.9),
    ];
    const rearWallCurve = new THREE.CatmullRomCurve3(rearOuterWallPts);
    const rwSegs = 40;
    const rwPos: number[] = [];
    const rwIdx: number[] = [];
    const rwTopLine: THREE.Vector3[] = [];
    for (let i = 0; i <= rwSegs; i++) {
      const p = rearWallCurve.getPoint(i / rwSegs);
      rwTopLine.push(new THREE.Vector3(p.x, p.y + 0.02, p.z));
      rwPos.push(p.x, p.y, p.z, p.x, p.y - 2.0, p.z);
      if (i < rwSegs) {
        const a = i * 2;
        rwIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const rwGeo = new THREE.BufferGeometry();
    rwGeo.setAttribute('position', new THREE.Float32BufferAttribute(rwPos, 3));
    rwGeo.setIndex(rwIdx);
    rwGeo.computeVertexNormals();
    outerTerrainGroup.add(
      new THREE.Mesh(
        rwGeo,
        new THREE.MeshLambertMaterial({ color: 0xf6f8f7, side: THREE.DoubleSide })
      )
    );
    outerTerrainGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(rwTopLine),
        new THREE.LineBasicMaterial({ color: 0xb8ccc0, transparent: true, opacity: 0.72 })
      )
    );

    // 1.3 Front & flank descending Lalashan valley slope below the entrance road & campus (Z: +6 .. +24)
    addSurroundingMountainSlope(
      outerTerrainGroup,
      -34,
      36,
      -10.5,
      23.5,
      (x, z) => {
        // Slopes down gently toward the valley (+Z) and smoothly frames left/right outer hillsides
        if (z < 10.5) {
          // Outer left and right flanks flanking the pure-white campus
          const rightRise = x > 18 ? (x - 18) * 0.14 : 0;
          const leftSlope = x < -22 ? -0.8 - (-22 - x) * 0.16 : 0;
          return -1.68 + rightRise + leftSlope + Math.max(0, -z) * 0.12;
        }
        const valleyDrop = (z - 10.5) * 0.34;
        return -1.62 - valleyDrop + Math.cos(x * 0.08) * 0.25;
      },
      { color: 0xeef5f0, contourColor: 0xcbe0d3, contourStep: 2.4 }
    );

    /* ==================== 2. PURE WHITE CAMPUS CONTOUR TERRAIN & ZERO-GAP ROADS ==================== */
    const terrainGroup = new THREE.Group();
    scene.add(terrainGroup);

    // 2A. Continuous Access Road: starts STRICTLY at Entrance Signboard (X=9.0) -> hugs retaining wall -> left hairpin -> BEHIND 10-car parking lot
    const accessRoadWidth = 2.3;
    const accessRoadCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(9.0, -1.42, 10.85), // starts right at Entrance Signboard (nothing drawn further right!)
      new THREE.Vector3(1.2, -1.42, 11.4),
      new THREE.Vector3(-8.4, -1.08, 10.15), // front of lower 2-car tandem parking
      new THREE.Vector3(-16.6, -0.05, 6.8),
      new THREE.Vector3(-21.6, 1.45, 2.0), // left hairpin climb hugging retaining wall
      new THREE.Vector3(-21.4, 2.98, -3.5), // crests cleanly onto upper-left back rim
      new THREE.Vector3(-16.5, 3.04, -5.8), // passes BEHIND 10-car Main Parking Lot (0 overlap!)
      new THREE.Vector3(-11.5, 3.45, -7.2), // joins seamlessly into rear sloping driveway
    ]);

    addSlopedRoadEmbankment(terrainGroup, accessRoadCurve, accessRoadWidth, -1.65, {
      roadColor: 0xf7f7f4,
      wallColor: 0xfcfcfd,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.65,
      segs: 72,
    });

    // Derive the Lower Terrace retaining wall curve DIRECTLY from the road's inner edge so gap = 0.00!
    // Road travels from right (+X) to left (-X), so `rightTop` is the INNER (campus) side of the road!
    const roadEdgeSamples = sampleRoadEdges(accessRoadCurve, accessRoadWidth - 0.14, 48);
    const lowerShape = new THREE.Shape();
    // Start at rear-left behind the road curve
    lowerShape.moveTo(-21.5, 10.5);
    // Trace the EXACT inner road edge from upper-left crest down around the hairpin to the Signboard!
    for (let i = 34; i >= 0; i--) {
      const p = roadEdgeSamples.rightTop[i];
      lowerShape.lineTo(p.x, -p.z);
    }
    // Continue seamlessly around the right side below the small viewing deck & dining hall
    lowerShape.quadraticCurveTo(16.5, -8.5, 26.2, 1.5);
    lowerShape.lineTo(25.0, 10.5);
    lowerShape.closePath();
    addContourSlab(terrainGroup, lowerShape, 1.62, -1.62, {
      fill: 0xffffff,
      edgeColor: 0xb8c5d4,
      edgeOpacity: 0.78,
    });

    // Entrance Signboard right at the road starting point on the lower retaining wall!
    addEntranceSignboard(terrainGroup, 8.9, -1.42, 9.72, -0.14);

    // 2B. Upper Crescent Terrace Slab (Pure White: 10-car Main Parking Lot -> Villa -> Cabin -> Main Lodge; Y = 0.0 .. 3.0)
    // Tucked seamlessly inside the hairpin road's inner edge!
    const upperShape = new THREE.Shape();
    upperShape.moveTo(-20.4, 4.2); // seamlessly flush with upper-left road crest
    upperShape.quadraticCurveTo(-18.8, -3.5, -8.4, -3.5);
    upperShape.lineTo(11.0, -3.5);
    upperShape.quadraticCurveTo(15.2, -3.2, 24.4, 2.8);
    upperShape.lineTo(23.8, 10.4);
    upperShape.lineTo(-20.4, 10.4);
    upperShape.closePath();
    addContourSlab(terrainGroup, upperShape, 3.0, 0.0, {
      fill: 0xffffff,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.72,
    });

    // 2C. Rear 2F Pedestrian Walkway behind Main Lodge (Z: -6.2 .. -7.65, Y = 5.65 — IN FRONT OF rear vehicle road!)
    const rearWalkwayShape = new THREE.Shape();
    rearWalkwayShape.moveTo(0.2, 6.2); // world Z = -6.2
    rearWalkwayShape.lineTo(10.6, 6.2);
    rearWalkwayShape.lineTo(10.6, 8.6); // extends cleanly back to meet second retaining wall
    rearWalkwayShape.lineTo(0.2, 8.6);
    rearWalkwayShape.closePath();
    addContourSlab(terrainGroup, rearWalkwayShape, 2.65, 3.0, {
      fill: 0xffffff,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.72,
    });
    // Slim minimalist handrail along the front edge of the 2F pedestrian walkway (Z = -6.24)
    terrainGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0.3, 6.38, -6.24),
          new THREE.Vector3(10.4, 6.38, -6.24),
        ]),
        new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.62 })
      )
    );

    // 2D. Rear Skybridges & Right-Side 3F Steel Stairs (strictly on the pedestrian walkway side — NEVER crossing the vehicle road!)
    // - Two 2F Skybridges from the 2F pedestrian walkway straight into Main Lodge 2F (C1 & D1)
    addSkybridge(terrainGroup, 3.1, 5.65, -6.24, -4.4, 1.22);
    addSkybridge(terrainGroup, 6.6, 5.65, -6.24, -4.4, 1.22);
    // - Right-side 3F Steel Staircase rising 1 story strictly on the RIGHT (X = 8.2, Z: -8.35 -> -6.24) in front of the vehicle road!
    addRear3FSteelStairs(terrainGroup, 8.2, -8.35, -6.24, 5.65, 8.3, 1.12, 9);
    // - 3F Skybridge spanning horizontally from top of 3F stairs straight into Main Lodge 3F (E1)
    addSkybridge(terrainGroup, 8.2, 8.3, -6.24, -4.4, 1.22);

    // 2E. Continuous Rear Sloping Vehicle Road (BEHIND the pedestrian walkway & 3F stairs, Z ≈ -8.7 .. -10.8!)
    const rearDrivewayCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-11.8, 3.42, -7.12),
      new THREE.Vector3(-7.4, 4.25, -8.35),
      new THREE.Vector3(-2.2, 5.15, -9.25),
      new THREE.Vector3(3.4, 6.08, -9.75),
      new THREE.Vector3(8.8, 7.05, -9.85),
      new THREE.Vector3(14.4, 8.25, -9.8), // arrives smoothly at ~3F height!
    ]);
    addSlopedRoadEmbankment(terrainGroup, rearDrivewayCurve, 2.15, 3.0, {
      roadColor: 0xf7f7f4,
      wallColor: 0xfcfcfd,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.65,
      segs: 56,
    });

    // 2F. Rear Upper Small Parking Platform (at ~3F height, 2 cars — labeled 停車場 P!)
    const topPadShape = new THREE.Shape();
    topPadShape.moveTo(14.0, 7.8); // world Z = -7.8
    topPadShape.lineTo(19.2, 7.8);
    topPadShape.quadraticCurveTo(20.1, 8.0, 20.1, 9.2);
    topPadShape.lineTo(20.1, 11.2);
    topPadShape.quadraticCurveTo(19.9, 11.9, 18.8, 11.9);
    topPadShape.lineTo(14.0, 11.9);
    topPadShape.closePath();
    addContourSlab(terrainGroup, topPadShape, 5.25, 3.0, {
      fill: 0xfafaf8,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.72,
    });
    // 2 clean parking bay lines on rear ~3F platform
    for (const px of [15.8, 17.8]) {
      terrainGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(px, 8.28, -11.3),
            new THREE.Vector3(px, 8.28, -9.1),
          ]),
          new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.68 })
        )
      );
    }

    // 2G. Parking Markings for 10-Car Upper Main Parking Lot (unobstructed in front of rear road!)
    for (let i = 0; i < 5; i++) {
      const px = -18.8 + i * 1.65;
      // Front row
      terrainGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(px, 3.04, 0.3),
            new THREE.Vector3(px + 0.18, 3.04, 2.2),
          ]),
          new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.62 })
        )
      );
      // Back row
      terrainGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(px, 3.04, -3.2),
            new THREE.Vector3(px + 0.18, 3.04, -1.4),
          ]),
          new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.52 })
        )
      );
    }

    // 2H. Parking Markings for Lower 2-Car Tandem Parking (between viewing deck stairs & front road, in front of 景觀四人兩房木屋!)
    addArchBox(terrainGroup, 2.3, 0.05, 3.8, -8.7, 0.025, 7.6, {
      fill: 0xf7f7f4,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.65,
      solid: true,
    });
    // Mid-line dividing tandem front & back 2-car stalls
    terrainGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-9.75, 0.06, 7.6),
          new THREE.Vector3(-7.65, 0.06, 7.6),
        ]),
        new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.72 })
      )
    );

    // Minimalist valley-rim walkway railing along the curved front edge of the lower lawn
    const valleyCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-6.4, 0.65, 9.0),
      new THREE.Vector3(1.2, 0.65, 9.75),
      new THREE.Vector3(9.6, 0.65, 9.1),
    ]);
    terrainGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(valleyCurve.getPoints(20)),
        new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55 })
      )
    );
    for (let i = 0; i <= 5; i++) {
      const p = valleyCurve.getPoint(i / 5);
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

    /* ==================== 3. TREE OPTION 2: FROSTED ARCHITECTURAL MODEL TREES (TOGGLEABLE) ==================== */
    const treesGroup = new THREE.Group();
    scene.add(treesGroup);

    // Key wooded cedar grove separating Main Lodge from Dining Hall (matching aerial photos)
    addFrostedCedarTree(treesGroup, 13.8, 3.0, -3.4, 5.8, 1.45);
    addFrostedCedarTree(treesGroup, 15.6, 3.0, -1.6, 6.2, 1.55);
    addFrostedCedarTree(treesGroup, 14.8, 1.6, 2.2, 5.4, 1.4);
    addFrostedRoundTree(treesGroup, 16.4, 1.2, 4.4, 4.4, 1.45);

    // Soft frosted mountain backdrop trees behind the rear sloping road (framing outer hillside)
    addFrostedCedarTree(treesGroup, -15.0, 5.2, -13.5, 5.6, 1.4);
    addFrostedRoundTree(treesGroup, -9.5, 5.8, -14.0, 4.5, 1.45);
    addFrostedCedarTree(treesGroup, -3.0, 6.8, -14.8, 6.0, 1.5);
    addFrostedCedarTree(treesGroup, 4.5, 8.2, -15.2, 6.2, 1.55);
    addFrostedRoundTree(treesGroup, 11.2, 9.4, -15.4, 4.8, 1.55);
    addFrostedCedarTree(treesGroup, 21.5, 10.2, -14.8, 5.8, 1.5);
    addFrostedRoundTree(treesGroup, -24.5, 3.0, -6.5, 4.2, 1.35);

    /* ==================== 4. ROOM REGISTRY HELPER ==================== */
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

    /* ==================== 5. 獨棟別墅 (8~10人) + 前庭烹煮區 ==================== */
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
      edgeOpacity: 0.5,
    });
    addPitchedRoof(villaGroup, vw + 0.5, vd + 0.5, 1.35, vx, 3.0 + vh, vz, 0xe8eff6, 0x3b6ea5);
    addWindowOutline(villaGroup, 1.4, 1.0, vx - 1.3, 3.0 + 1.3, vz + vd / 2 + 0.01);
    addWindowOutline(villaGroup, 1.4, 1.0, vx + 1.4, 3.0 + 1.3, vz + vd / 2 + 0.01);
    addFencedPatio(villaGroup, vx, 3.0, 2.2, vw - 0.2, 2.0, true);
    registerInteractiveRoom(villaGroup, '獨棟別墅', 'upper-cabins', vw, vh, vd, vx, 3.0, vz, 0.65);

    /* ==================== 6. 獨棟木屋 (2~4人) + 前庭烹煮區 ==================== */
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
    addPitchedRoof(cabinGroup, cw + 0.45, cd + 0.9, 1.45, cx, 3.0 + ch, cz + 0.2, 0xf2f5f8, 0x334155);
    addWindowOutline(cabinGroup, 1.2, 0.95, cx - 0.6, 3.0 + 1.25, cz + cd / 2 + 0.01);
    addFencedPatio(cabinGroup, cx, 3.0, 2.1, cw, 2.0, true);
    registerInteractiveRoom(cabinGroup, '獨棟木屋', 'upper-cabins', cw, ch, cd, cx, 3.0, cz, 0.68);

    /* ==================== 7. 大觀景平台 + 下層兩棟連體景觀木屋（烹煮區在自家門口朝左、朝右） ==================== */
    const deckGroup = new THREE.Group();
    scene.add(deckGroup);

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
        new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.72 })
      )
    );
    for (const px of [-5.35, -2.45, 0.4, 3.3, 6.15]) {
      deckGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(px, 3.05, 7.95),
            new THREE.Vector3(px, railY, 7.95),
          ]),
          new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.58 })
        )
      );
    }
    for (const tx of [-3.1, 0.4, 3.8]) {
      addArchBox(deckGroup, 1.15, 0.46, 0.7, tx, 3.28, 5.95, {
        fill: 0xffffff,
        opacity: 0.55,
        edgeColor: 0x94a3b8,
        edgeOpacity: 0.65,
        renderOrder: 4,
      });
    }

    // Outdoor staircase descending along retaining wall down to lower-left courtyard & 2-car tandem parking
    addDescendingRetainingStairs(deckGroup, -5.4, -9.5, 3.0, 0.0, 4.1, 1.15, 11);

    // Lower joined cabins under large viewing deck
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
      edgeOpacity: 0.58,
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

    // Doorway cooking patios facing LEFT (景觀四人兩房木屋) and facing RIGHT (景觀4人木屋)
    addFencedPatio(deckGroup, -6.55, 0.0, 6.2, 2.2, 2.2, false);
    addFencedPatio(deckGroup, 7.35, 0.0, 6.2, 2.2, 2.2, false);

    /* ==================== 7B. 本館正前方 1F 休憩前庭 ==================== */
    addFencedPatio(terrainGroup, 2.6, 3.0, 2.9, 3.4, 0.95, true);
    addFencedPatio(terrainGroup, 7.4, 3.0, 2.9, 3.4, 0.95, true);

    /* ==================== 7C. 本館右前方小觀景台＋下方大面積落地觀景窗（未標註私密空間） ==================== */
    const sideDeckGroup = new THREE.Group();
    sideDeckGroup.position.set(11.3, 0, 5.7);
    sideDeckGroup.rotation.y = 0.36;
    scene.add(sideDeckGroup);
    const sdw = 4.6;
    const sdd = 3.6;
    addArchBox(sideDeckGroup, sdw, 0.2, sdd, 0, 2.75, 0, {
      fill: 0xf8fafc,
      opacity: 0.65,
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
        new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.72 })
      )
    );
    // Unlabeled silent private building volume underneath with LARGE FLOOR-TO-CEILING PANORAMIC WINDOW!
    addArchBox(sideDeckGroup, sdw - 0.3, 2.62, sdd - 0.35, 0, 1.31, 0, {
      fill: 0xffffff,
      opacity: 0.42,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.72,
      renderOrder: 2,
    });
    addSlidingGlassDoor(
      sideDeckGroup,
      sdw - 0.72,
      2.28,
      0,
      0.16,
      (sdd - 0.35) / 2 + 0.02,
      3
    );

    /* ==================== 7D. 本館右側依山坡自然階梯＋旁獨立尖頂帳棚烹煮區 ==================== */
    addHillsideSlopeSteps(terrainGroup, 10.35, 0.95, 1.6, -6.2, 3.0, 5.65, 12);
    addPyramidTent(terrainGroup, 12.15, 3.0, -0.4, 2.15);

    /* ==================== 8. 侑德心悅（本館 1F / 2F / 3F + ROOF，後方皆為大面積落地拉門！）==================== */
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
        edgeOpacity: 0.58,
        renderOrder: 2,
      });
      addArchBox(group, 0.08, floorH - 0.2, 3.4, 4.55, floorH / 2, 0.65, {
        fill: 0xf8fafc,
        opacity: 0.45,
        edgeColor: 0x64748b,
        edgeOpacity: 0.58,
        renderOrder: 2,
      });
      addArchBox(group, 0.08, floorH - 0.2, 3.4, 5.45, floorH / 2, 0.65, {
        fill: 0xf8fafc,
        opacity: 0.45,
        edgeColor: 0x64748b,
        edgeOpacity: 0.58,
        renderOrder: 2,
      });

      if (roomsSpec.hasStairsUp) {
        addSwitchbackStaircase(group, 5.0, 0.82, 0.14, floorH - 0.14, 2.25, -0.95);
      }

      // Rear wall: ALL Main Lodge rear rooms feature LARGE FLOOR-TO-CEILING SLIDING GLASS DOORS (落地拉門)!
      const slidingDoorH = floorH - 0.34;
      if (roomsSpec.backFullCode) {
        addSlidingGlassDoor(group, 3.4, slidingDoorH, 2.85, 0.16, lz0 - 0.015, 2);
        addSlidingGlassDoor(group, 3.4, slidingDoorH, 7.15, 0.16, lz0 - 0.015, 2);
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
          edgeOpacity: 0.58,
          renderOrder: 2,
        });
        if (roomsSpec.backLeftCode) {
          addSlidingGlassDoor(group, 3.3, slidingDoorH, 2.8, 0.16, lz0 - 0.015, 2);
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
          addSlidingGlassDoor(group, 3.3, slidingDoorH, 7.2, 0.16, lz0 - 0.015, 2);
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
            new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.72 })
          )
        );
        group.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(5.55, bRailY, bRailZ),
              new THREE.Vector3(lx1 - 0.25, bRailY, bRailZ),
            ]),
            new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.72 })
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
            new THREE.LineBasicMaterial({ color: 0x9c7a5b, transparent: true, opacity: 0.65 })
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

    /* ==================== 9. 遠右側山坡：餐廳（早餐區）＋ 緊貼正下方烹煮區（從左往右下樓、長緩階梯！） ==================== */
    const rightRidgeGroup = new THREE.Group();
    rightRidgeGroup.position.set(21.4, 0, -2.0);
    rightRidgeGroup.rotation.y = 0.66;
    scene.add(rightRidgeGroup);

    // Bright solid white retaining base under dining hall
    addArchBox(rightRidgeGroup, 8.6, 3.6, 3.8, 0.1, 1.8, -1.2, {
      fill: 0xffffff,
      edgeColor: 0xb8c5d4,
      edgeOpacity: 0.65,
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

    // 烹煮區（餐廳正下方長條遮雨棚 — 無尾端主人帳棚！）
    addArchBox(rightRidgeGroup, 7.6, 0.8, 3.0, 0.2, 0.4, 2.55, {
      fill: 0xfafaf8,
      edgeColor: 0xb8c5d4,
      edgeOpacity: 0.6,
      solid: true,
    });
    const pergolaRoof = addArchBox(rightRidgeGroup, 7.4, 0.1, 2.65, 0.2, 3.25, 2.4, {
      fill: 0xf1f5f9,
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
            new THREE.Vector3(px, 0.8, 3.6),
            new THREE.Vector3(px, 3.12, 3.6),
          ]),
          new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.6 })
        )
      );
    }
    for (const tx of [-2.2, -0.6, 1.0, 2.6]) {
      addArchBox(rightRidgeGroup, 1.1, 0.44, 0.68, tx, 1.02, 2.35, {
        fill: 0xffffff,
        opacity: 0.6,
        edgeColor: 0x94a3b8,
        edgeOpacity: 0.55,
        renderOrder: 3,
      });
    }
    // Long, gentle staircase descending from LEFT (higher, dining level Y=3.6) toward RIGHT (lower, cooking level Y=0.8)!
    addDescendingRetainingStairs(rightRidgeGroup, -4.3, 1.5, 3.6, 0.8, 1.05, 0.92, 14);

    /* ==================== 10. LANDMARK & CLICKABLE PARKING ANCHORS ==================== */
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
    addLandmarkAnchor('signboard', '入口招牌', 8.9, 0.45, 9.75);
    addLandmarkAnchor('rear-walkway', '人行步道', 4.8, 6.45, -6.9);
    addLandmarkAnchor('rear-road', '後方斜坡車道', -4.2, 5.4, -8.8);
    addLandmarkAnchor('deck', '大觀景平台', 0.4, 4.15, 6.0);
    addLandmarkAnchor('lodge', '侑德心悅（本館）', lxCenter, 13.4, lzCenter);
    addLandmarkAnchor('dining', '餐廳（早餐區）', 0.2, 7.15, -1.0, rightRidgeGroup, 'dining-cook');
    // All Outdoor Cooking Zones
    addLandmarkAnchor('cook-main', '烹煮區', 0.2, 3.75, 2.6, rightRidgeGroup, 'dining-cook');
    addLandmarkAnchor('cook-tent', '烹煮區', 12.15, 5.45, -0.4, scene, 'dining-cook');
    addLandmarkAnchor('cook-villa', '烹煮區', vx, 3.85, 2.25, scene, 'upper-cabins');
    addLandmarkAnchor('cook-cabin', '烹煮區', cx, 3.85, 2.15, scene, 'upper-cabins');
    addLandmarkAnchor('cook-lower-l', '烹煮區', -6.55, 1.1, 6.2, scene, 'lower-cabins');
    addLandmarkAnchor('cook-lower-r', '烹煮區', 7.35, 1.1, 6.2, scene, 'lower-cabins');

    // Interactive Parking P Anchors
    const parkingAnchors = new Map<ParkingSpotId, THREE.Object3D>();
    PARKING_SPOTS.forEach((spot) => {
      const a = new THREE.Object3D();
      a.position.set(...spot.anchor);
      scene.add(a);
      parkingAnchors.set(spot.id, a);
    });

    /* ==================== 11. ZONE & ROOM SPOTLIGHT HIGHLIGHTING ==================== */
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
          entry.floorMat.color.setHex(style.hex);
          entry.floorMat.opacity = style.isOccupied ? 0.2 : 0.12;
          entry.volumeMat.color.setHex(0xffffff);
          entry.volumeMat.opacity = 0.01;
          entry.wireMat.opacity = 0;
        } else {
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

    const focusCamera = (
      pos: [number, number, number],
      target: [number, number, number]
    ) => {
      camAnim = {
        startPos: camera.position.clone(),
        endPos: new THREE.Vector3(...pos),
        startTarget: controls.target.clone(),
        endTarget: new THREE.Vector3(...target),
        progress: 0,
      };
    };

    const setTreesVisible = (visible: boolean) => {
      treesGroup.visible = visible;
    };

    const cancelCamAnim = () => {
      camAnim = null;
    };
    controls.addEventListener('start', cancelCamAnim);

    sceneApiRef.current = {
      roomEntries,
      focusCamera,
      updateRoomColors,
      setTreesVisible,
    };
    updateRoomColors();

    /* ==================== 12. POINTER RAYCASTING ==================== */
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

    /* ==================== 13. RESIZE OBSERVER & ANIMATION LOOP ==================== */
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

      parkingAnchors.forEach((anchor, id) => {
        const el = parkingRefs.current.get(id);
        if (!el) return;
        anchor.getWorldPosition(projVec);
        projVec.project(camera);
        if (projVec.z > 1) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }
        const sx = (projVec.x * 0.5 + 0.5) * cwPx;
        const sy = (-projVec.y * 0.5 + 0.5) * chPx;
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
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

  useEffect(() => {
    sceneApiRef.current?.setTreesVisible(showTrees);
  }, [showTrees]);

  const handleSelectZone = (zone: HighlightZoneId) => {
    setSelectedParkingId(null);
    setActiveZone(zone);
    const p = ZONE_CAMERA_PRESETS[zone];
    sceneApiRef.current?.focusCamera(p.pos, p.target);
  };

  const handleSelectParking = (spot: ParkingSpotMeta) => {
    setSelectedParkingId((prev) => {
      if (prev === spot.id) {
        return null;
      }
      sceneApiRef.current?.focusCamera(spot.cameraPos, spot.cameraTarget);
      return spot.id;
    });
  };

  const hoveredRoom = hoveredRoomId
    ? rooms.find((r) => r.id === hoveredRoomId) ?? null
    : null;
  const hoveredStay = hoveredRoom ? stayMap.get(hoveredRoom.id) : undefined;
  const hoveredBlock = hoveredRoom ? blockMap.get(hoveredRoom.id) : undefined;
  const hoveredDepart = hoveredRoom ? departMap.get(hoveredRoom.id) : undefined;
  const selectedParking = selectedParkingId
    ? PARKING_SPOTS.find((s) => s.id === selectedParkingId) ?? null
    : null;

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

        <div className="campus3d-control-group" aria-label="圖層與重置">
          <button
            type="button"
            className={`campus3d-ctrl-btn ${showTrees ? 'is-active-subtle' : ''}`}
            title="顯示或隱藏山坡霧感樹木"
            onClick={() => setShowTrees((v) => !v)}
          >
            <Trees size={12} />
            樹木
          </button>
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

      {/* Live Room / Parking Readout Strip */}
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
        ) : selectedParking ? (
          <>
            <div className="campus3d-readout-main">
              <ParkingSquare size={15} style={{ color: '#00B8A9', flexShrink: 0 }} />
              <strong>
                停車場 P（{selectedParking.title}）— 可停 {selectedParking.capacity} 台車
              </strong>
              <span>{selectedParking.detail}</span>
            </div>
            <div className="campus3d-readout-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSelectedParkingId(null)}
              >
                <X size={13} />
                關閉
              </button>
            </div>
          </>
        ) : (
          <div className="campus3d-readout-hint">
            <span>
              點選上方區域高亮聚焦，或點擊任一房間立即訂房、點擊「停車場 P」查看各區可停放車輛數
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
          {/* Non-Interactive Landmark Labels */}
          {[
            { id: 'signboard', label: '入口招牌', kind: 'cook' },
            { id: 'rear-walkway', label: '人行步道', kind: 'cook' },
            { id: 'rear-road', label: '後方斜坡車道', kind: 'cook' },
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

          {/* Clickable Parking P Pins (reveal car capacity on click!) */}
          {PARKING_SPOTS.map((spot) => (
            <button
              key={spot.id}
              type="button"
              ref={(el) => {
                if (el) parkingRefs.current.set(spot.id, el);
                else parkingRefs.current.delete(spot.id);
              }}
              className={`campus3d-parking-pin ${
                selectedParkingId === spot.id ? 'is-selected' : ''
              }`}
              title={`${spot.title}（點擊查看可停車位數）`}
              onClick={() => handleSelectParking(spot)}
            >
              停車場 P
            </button>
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
