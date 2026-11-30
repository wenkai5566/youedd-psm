import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  Layers,
  MapPin,
  Maximize2,
  Move,
  Palette,
  ParkingSquare,
  RotateCcw,
  RotateCw,
  Sliders,
  Tag,
  Trees,
  X,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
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
type TransformMode = 'translate' | 'rotate' | 'scale';
type TerrainMode = 'soft' | 'full' | 'hidden';
type EditorTab = 'transform' | 'appearance';

interface SavedTransform {
  x: number;
  y: number;
  z: number;
  rotY: number; // degrees
  scale: number;
}

interface AppearanceConfig {
  grassColor: string;
  roadColor: string;
  wallColor: string;
  buildingEdgeColor: string;
  treeColor: string;
  buildingOpacity: number;
  terrainEdgeOpacity: number;
  treeOpacity: number;
}

interface EditableObjectMeta {
  id: string;
  label: string;
  defaultTransform: SavedTransform;
}

interface ParkingSpotMeta {
  id: ParkingSpotId;
  title: string;
  capacity: number;
  detail: string;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
}

const LAYOUT_STORAGE_KEY = 'youedd-psm-3d-layout-v3';
const APPEARANCE_STORAGE_KEY = 'youedd-psm-3d-appearance-v2';

const DEFAULT_APPEARANCE: AppearanceConfig = {
  grassColor: '#EAF7EC',
  roadColor: '#F4E3CA',
  wallColor: '#F9FBFB',
  buildingEdgeColor: '#25313E',
  treeColor: '#C5D9CC',
  buildingOpacity: 0.45,
  terrainEdgeOpacity: 0.72,
  treeOpacity: 0.62,
};

const PARKING_SPOTS: ParkingSpotMeta[] = [
  {
    id: 'parking-lower',
    title: '景觀木屋前停車場',
    capacity: 2,
    detail: '景觀四人兩房木屋階梯下方平緩空地延伸至道路（前後停放 2 台車）',
    cameraPos: [-12.5, 10.5, 18.5],
    cameraTarget: [-9.8, 0.8, 7.2],
  },
  {
    id: 'parking-main',
    title: '上層大停車場',
    capacity: 10,
    detail: '園區上層左側主停車場（獨棟別墅旁，空間寬敞）',
    cameraPos: [-21.5, 13.5, 15.5],
    cameraTarget: [-15.0, 3.2, -0.4],
  },
  {
    id: 'parking-rear',
    title: '後方高處小平台停車場',
    capacity: 2,
    detail: '後方斜坡車道最上方小平台（約 3F 高度，本館右側樓梯亦可直達）',
    cameraPos: [10.0, 17.5, 9.0],
    cameraTarget: [16.5, 8.2, -9.6],
  },
];

const EDITABLE_CATALOG: Array<{ id: string; label: string }> = [
  { id: 'signboard', label: '入口招牌' },
  { id: 'dining-zone', label: '餐廳＋下方烹煮區' },
  { id: 'dining-stairs', label: '餐廳下方長緩樓梯' },
  { id: 'lodge', label: '侑德心悅（本館 1F-3F）' },
  { id: 'villa', label: '獨棟別墅' },
  { id: 'cabin', label: '獨棟木屋' },
  { id: 'deck-cabins', label: '大觀景平台＋下層木屋' },
  { id: 'deck-stairs', label: '大觀景台樓梯' },
  { id: 'side-deck', label: '右前方小觀景台' },
  { id: 'side-deck-stairs', label: '小觀景台右側樓梯' },
  { id: 'tent-cook', label: '右側尖頂帳棚烹煮區' },
  { id: 'hillside-steps', label: '本館右側山坡階梯' },
  { id: 'rear-bridges', label: '後方 2F/3F 空橋與 3F 鋼梯' },
  { id: 'parking-lower', label: '下層停車場（2車）' },
  { id: 'parking-rear', label: '後方高處停車場（2車）' },
  { id: 'trees-grove', label: '本館與餐廳間樹林' },
];

function loadSavedTransforms(): Record<string, SavedTransform> {
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SavedTransform>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveTransforms(map: Record<string, SavedTransform>) {
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function loadSavedAppearance(): AppearanceConfig {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    const parsed = JSON.parse(raw) as Partial<AppearanceConfig>;
    return { ...DEFAULT_APPEARANCE, ...parsed };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

function saveAppearance(cfg: AppearanceConfig) {
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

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
    opacity: 0.84,
    isOccupied: true,
  },
  'bar-blue': {
    hex: 0x3898ec,
    cssFill: '#3898EC',
    cssText: '#FFFFFF',
    opacity: 0.84,
    isOccupied: true,
  },
  'bar-amber': {
    hex: 0xf39c12,
    cssFill: '#F39C12',
    cssText: '#FFFFFF',
    opacity: 0.86,
    isOccupied: true,
  },
  'bar-red': {
    hex: 0xe74c3c,
    cssFill: '#E74C3C',
    cssText: '#FFFFFF',
    opacity: 0.86,
    isOccupied: true,
  },
  'bar-teal': {
    hex: 0x00b8a9,
    cssFill: '#00B8A9',
    cssText: '#FFFFFF',
    opacity: 0.84,
    isOccupied: true,
  },
  'bar-gray': {
    hex: 0xcbd5e1,
    cssFill: '#CBD5E1',
    cssText: '#334155',
    opacity: 0.78,
    isOccupied: true,
  },
  'bar-muted': {
    hex: 0xe2e8f0,
    cssFill: '#E2E8F0',
    cssText: '#475569',
    opacity: 0.78,
    isOccupied: true,
  },
  'bar-group-0': {
    hex: 0x00b8a9,
    cssFill: '#00B8A9',
    cssText: '#FFFFFF',
    opacity: 0.84,
    isOccupied: true,
  },
  'bar-group-1': {
    hex: 0x3898ec,
    cssFill: '#3898EC',
    cssText: '#FFFFFF',
    opacity: 0.84,
    isOccupied: true,
  },
  'bar-group-2': {
    hex: 0x8b5cf6,
    cssFill: '#8B5CF6',
    cssText: '#FFFFFF',
    opacity: 0.84,
    isOccupied: true,
  },
  'bar-group-3': {
    hex: 0xec4899,
    cssFill: '#EC4899',
    cssText: '#FFFFFF',
    opacity: 0.84,
    isOccupied: true,
  },
};

const VACANT_STYLE: PaletteStyle = {
  hex: 0xffffff,
  cssFill: '#FFFFFF',
  cssText: '#25313E',
  opacity: 0.52,
  isOccupied: false,
};

const BLOCKED_STYLE: PaletteStyle = {
  hex: 0x94a3b8,
  cssFill: '#94A3B8',
  cssText: '#FFFFFF',
  opacity: 0.68,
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

// Zoomed-in closer framing (Option D) so the 15-room campus buildings fill ~70% of the viewport!
const ZONE_CAMERA_PRESETS: Record<
  HighlightZoneId,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  all: { pos: [-10.5, 22.0, 29.0], target: [2.2, 3.8, 0.2] },
  'lodge-3F': { pos: [-1.5, 16.5, 13.5], target: [5.0, 9.5, -1.0] },
  'lodge-2F': { pos: [-2.0, 13.5, 14.0], target: [5.0, 6.8, -1.0] },
  'lodge-1F': { pos: [-2.0, 11.0, 14.8], target: [5.0, 4.3, -0.8] },
  'upper-cabins': { pos: [-13.5, 12.5, 15.0], target: [-5.5, 3.8, 0.2] },
  'lower-cabins': { pos: [-7.5, 10.8, 19.0], target: [0.5, 2.0, 6.0] },
  'dining-cook': { pos: [13.5, 13.5, 16.5], target: [19.5, 2.8, 0.0] },
};

const TERRAIN_MODE_LABELS: Record<TerrainMode, string> = {
  full: '地形: 簡約白模',
  soft: '地形: 極淡薄層',
  hidden: '地形: 隱藏',
};

function shortText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

interface MaterialRegistry {
  grassMats: THREE.MeshBasicMaterial[];
  roadMats: THREE.MeshBasicMaterial[];
  wallMats: THREE.MeshBasicMaterial[];
  buildingWallMats: THREE.MeshBasicMaterial[];
  buildingEdgeMats: THREE.LineBasicMaterial[];
  terrainEdgeMats: THREE.LineBasicMaterial[];
  treeCanopyMats: THREE.MeshBasicMaterial[];
}

/**
 * Helper to create architectural boxes using unlit true-color MeshBasicMaterial
 * so colors match exact CSS hex values 1:1 (SketchUp pen-and-wash look, zero muddy gray shading).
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
    registry?: MaterialRegistry;
    role?: 'building' | 'wall' | 'road';
  } = {}
): THREE.Mesh {
  const {
    fill = 0xffffff,
    opacity = 0.45,
    edgeColor = 0x25313e,
    edgeOpacity = 0.84,
    renderOrder = 2,
    solid = false,
    noEdges = false,
    registry,
    role,
  } = opts;

  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = solid
    ? new THREE.MeshBasicMaterial({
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

  if (registry) {
    if (solid && role === 'wall') registry.wallMats.push(mat);
    if (solid && role === 'road') registry.roadMats.push(mat);
    if (!solid && role === 'building') registry.buildingWallMats.push(mat);
  }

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
    if (registry && role === 'building') registry.buildingEdgeMats.push(lineMat);
    if (registry && (role === 'wall' || role === 'road')) {
      registry.terrainEdgeMats.push(lineMat);
    }
    mesh.add(new THREE.LineSegments(edges, lineMat));
  }
  parent.add(mesh);
  return mesh;
}

/**
 * Adds a dual-material pure true-color SketchUp contour slab (unlit flat mint-green top + unlit pure-white retaining wall sides)
 * with crisp thin architectural ink outlines on both top and base edges so white walls stay 100% pure white with zero gray shading!
 * Note: THREE.Shape (sx, sy) maps to world (x = sx, z = -sy) after rotateX(-Math.PI / 2).
 */
function addContourSlab(
  parent: THREE.Object3D,
  shape: THREE.Shape,
  height: number,
  baseY: number,
  opts: {
    topRole?: 'grass' | 'road' | 'wall';
    topColor?: number;
    wallColor?: number;
    edgeColor?: number;
    edgeOpacity?: number;
    registry?: MaterialRegistry;
  } = {}
) {
  const {
    topRole = 'grass',
    topColor = 0xeaf7ec,
    wallColor = 0xf9fbfb,
    edgeColor = 0x748596,
    edgeOpacity = 0.72,
    registry,
  } = opts;

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 32,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, baseY, 0);

  const topMat = new THREE.MeshBasicMaterial({
    color: topColor,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const wallMat = new THREE.MeshBasicMaterial({
    color: wallColor,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  if (registry) {
    if (topRole === 'grass') registry.grassMats.push(topMat);
    else if (topRole === 'road') registry.roadMats.push(topMat);
    else registry.wallMats.push(topMat);
    registry.wallMats.push(wallMat);
  }
  const mesh = new THREE.Mesh(geo, [topMat, wallMat]);
  mesh.renderOrder = 0;
  parent.add(mesh);

  const rim2D = shape.getPoints(32);
  if (rim2D.length > 2) {
    const edgeMat = new THREE.LineBasicMaterial({
      color: edgeColor,
      transparent: true,
      opacity: edgeOpacity,
    });
    if (registry) registry.terrainEdgeMats.push(edgeMat);

    const topRim = rim2D.map(
      (p) => new THREE.Vector3(p.x, baseY + height + 0.02, -p.y)
    );
    topRim.push(topRim[0].clone());
    parent.add(
      new THREE.Line(new THREE.BufferGeometry().setFromPoints(topRim), edgeMat)
    );

    if (height > 0.3) {
      const botRim = rim2D.map(
        (p) => new THREE.Vector3(p.x, baseY + 0.02, -p.y)
      );
      botRim.push(botRim[0].clone());
      parent.add(
        new THREE.Line(new THREE.BufferGeometry().setFromPoints(botRim), edgeMat)
      );
    }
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
 * Builds a pure true-color warm sand-apricot curving road (#F4E3CA) with crisp ink edge lines
 * and optional pure-white unlit retaining embankment.
 */
function addSlopedRoad(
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
    thinOnly?: boolean;
    registry?: MaterialRegistry;
  } = {}
) {
  const {
    roadColor = 0xf4e3ca,
    wallColor = 0xf9fbfb,
    edgeColor = 0x748596,
    edgeOpacity = 0.72,
    segs = 64,
    thinOnly = false,
    registry,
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

    if (!thinOnly) {
      const lbY = Math.min(baseY, lt.y - 0.15);
      const rbY = Math.min(baseY, rt.y - 0.15);
      wallPos.push(
        lt.x, lt.y, lt.z,
        rt.x, rt.y, rt.z,
        lt.x, lbY, lt.z,
        rt.x, rbY, rt.z
      );
    }

    if (i < segs) {
      const ra = i * 2;
      roadIdx.push(ra, ra + 1, ra + 2, ra + 1, ra + 3, ra + 2);
      if (!thinOnly) {
        const wa = i * 4;
        const wb = (i + 1) * 4;
        wallIdx.push(wa + 0, wa + 2, wb + 0, wb + 0, wa + 2, wb + 2);
        wallIdx.push(wa + 1, wb + 1, wa + 3, wb + 1, wb + 3, wa + 3);
      }
    }
  }

  if (!thinOnly) {
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
    wallGeo.setIndex(wallIdx);
    const wMat = new THREE.MeshBasicMaterial({
      color: wallColor,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    if (registry) registry.wallMats.push(wMat);
    const wallMesh = new THREE.Mesh(wallGeo, wMat);
    wallMesh.renderOrder = 0;
    parent.add(wallMesh);
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setIndex(roadIdx);
  const rMat = new THREE.MeshBasicMaterial({
    color: roadColor,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  if (registry) registry.roadMats.push(rMat);
  const roadMesh = new THREE.Mesh(roadGeo, rMat);
  roadMesh.renderOrder = 0;
  parent.add(roadMesh);

  const lift = (pts: THREE.Vector3[]) =>
    pts.map((pt) => new THREE.Vector3(pt.x, pt.y + 0.035, pt.z));
  const edgeMat = new THREE.LineBasicMaterial({
    color: edgeColor,
    transparent: true,
    opacity: edgeOpacity,
  });
  if (registry) registry.terrainEdgeMats.push(edgeMat);
  parent.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(lift(leftTop)), edgeMat));
  parent.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(lift(rightTop)), edgeMat));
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
    fill: 0xffffff,
    edgeColor: 0x475569,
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
 * Adds the authentic rear-right 3F outdoor steel staircase rising from the pedestrian-side abutment
 * up 1 story onto the 3F skybridge landing — strictly IN FRONT OF (never crossing) the rear vehicle road.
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
  addArchBox(parent, width + 0.42, 0.52, 0.68, x, bottomY - 0.22, bottomZ - 0.2, {
    fill: 0xffffff,
    edgeColor: 0x94a3b8,
    edgeOpacity: 0.6,
    solid: true,
  });

  const colMat = new THREE.LineBasicMaterial({
    color: 0x334155,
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
      color: 0x475569,
      transparent: true,
      opacity: 0.56,
    })
  );
  line.position.set(x, y, z);
  line.rotation.y = rotY;
  geo.dispose();
  parent.add(line);
}

/**
 * Adds a full-height floor-to-ceiling sliding glass door or panoramic picture window.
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
        color: 0x334155,
        transparent: true,
        opacity: 0.68,
      })
    )
  );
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
  roofColor = 0xf8fafc,
  edgeColor = 0x1e293b,
  registry?: MaterialRegistry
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
    opacity: 0.48,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(extrudeGeo, mat);
  mesh.position.set(x, baseY, z);
  mesh.renderOrder = 4;

  const edges = new THREE.EdgesGeometry(extrudeGeo, 15);
  const edgeMat = new THREE.LineBasicMaterial({
    color: edgeColor,
    transparent: true,
    opacity: 0.84,
  });
  if (registry) registry.buildingEdgeMats.push(edgeMat);
  mesh.add(new THREE.LineSegments(edges, edgeMat));
  parent.add(mesh);
}

/**
 * SOLID grounded outdoor retaining-wall staircase descending along local X from (topX, topY) down to (botX, botY).
 * Every step extends solidly down to botY (ZERO hollow floating steps!).
 */
function addDescendingRetainingStairs(
  parent: THREE.Object3D,
  topX: number,
  botX: number,
  topY: number,
  botY: number,
  z: number,
  depth: number,
  steps: number,
  registry?: MaterialRegistry
) {
  const dx = (botX - topX) / steps;
  const dy = (topY - botY) / steps;
  const stepW = Math.abs(dx);
  for (let i = 0; i < steps; i++) {
    const sx = topX + dx * (i + 0.5);
    const stepTop = topY - dy * i;
    const h = Math.max(0.08, stepTop - botY);
    addArchBox(parent, stepW + 0.01, h, depth, sx, botY + h / 2, z, {
      fill: 0xf9fbfb,
      edgeColor: 0x748596,
      edgeOpacity: 0.55,
      solid: true,
      registry,
      role: 'wall',
    });
  }
  const railZ = z + depth / 2;
  parent.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(topX, topY + 0.68, railZ),
        new THREE.Vector3(botX, botY + 0.68, railZ),
      ]),
      new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.68 })
    )
  );
}

/**
 * SOLID grounded forward-facing outdoor staircase descending along local +Z
 * with a flush top landing block welded into the adjacent deck and solid grounded steps down to botY.
 */
function addForwardDescendingStairs(
  parent: THREE.Object3D,
  width: number,
  topZ: number,
  botZ: number,
  topY: number,
  botY: number,
  steps = 10,
  registry?: MaterialRegistry
) {
  // Flush top landing block connecting seamlessly into the deck at topZ
  const landingD = 0.55;
  const fullH = Math.max(0.1, topY - botY);
  addArchBox(parent, width, fullH, landingD, 0, botY + fullH / 2, topZ - landingD / 2, {
    fill: 0xf9fbfb,
    edgeColor: 0x748596,
    edgeOpacity: 0.58,
    solid: true,
    registry,
    role: 'wall',
  });

  const dz = (botZ - topZ) / steps;
  const dy = (topY - botY) / steps;
  const stepD = Math.abs(dz);
  for (let i = 0; i < steps; i++) {
    const sz = topZ + dz * (i + 0.5);
    const stepTop = topY - dy * i;
    const h = Math.max(0.08, stepTop - botY);
    addArchBox(parent, width, h, stepD + 0.01, 0, botY + h / 2, sz, {
      fill: 0xf9fbfb,
      edgeColor: 0x748596,
      edgeOpacity: 0.55,
      solid: true,
      registry,
      role: 'wall',
    });
  }
  const railMat = new THREE.LineBasicMaterial({
    color: 0x475569,
    transparent: true,
    opacity: 0.68,
  });
  for (const dx of [-width / 2, width / 2]) {
    parent.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(dx, topY + 0.68, topZ - landingD),
          new THREE.Vector3(dx, topY + 0.68, topZ),
          new THREE.Vector3(dx, botY + 0.68, botZ),
        ]),
        railMat
      )
    );
  }
}

/**
 * SOLID grounded natural hillside stepped path resting on a closed pure-white sloped embankment
 * extending down to baseBottomY (climbing smoothly beside Main Lodge all the way into the 3F top parking pad!).
 */
function addHillsideSlopeSteps(
  parent: THREE.Object3D,
  x: number,
  width: number,
  startZ: number,
  endZ: number,
  startY: number,
  endY: number,
  steps: number,
  baseBottomY = -3.0,
  registry?: MaterialRegistry
) {
  const hw = (width + 0.36) / 2;
  // Solid sloped white wedge embankment underneath the stairs down to baseBottomY
  const sideShape = new THREE.Shape();
  sideShape.moveTo(startZ, baseBottomY);
  sideShape.lineTo(startZ, startY);
  sideShape.lineTo(endZ, endY);
  sideShape.lineTo(endZ, baseBottomY);
  sideShape.closePath();

  const wedgeGeo = new THREE.ExtrudeGeometry(sideShape, {
    depth: hw * 2,
    bevelEnabled: false,
  });
  // ExtrudeGeometry shape (x=Z, y=Y), depth along +Z -> rotateY(-PI/2) maps shape.x -> +Z, extrude +Z -> -X
  wedgeGeo.rotateY(-Math.PI / 2);
  wedgeGeo.translate(x + hw, 0, 0);

  const wallMat = new THREE.MeshBasicMaterial({
    color: 0xf9fbfb,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  if (registry) registry.wallMats.push(wallMat);
  const wedgeMesh = new THREE.Mesh(wedgeGeo, wallMat);
  wedgeMesh.renderOrder = 0;
  parent.add(wedgeMesh);

  const wedgeEdgeMat = new THREE.LineBasicMaterial({
    color: 0x748596,
    transparent: true,
    opacity: 0.68,
  });
  if (registry) registry.terrainEdgeMats.push(wedgeEdgeMat);
  wedgeMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(wedgeGeo, 20), wedgeEdgeMat));

  // Warm sand-apricot ramp surface on top of the solid wedge
  const run = Math.abs(endZ - startZ);
  const rise = endY - startY;
  const slopeLen = Math.hypot(run, rise);
  const angle = Math.atan2(rise, run);
  const rampMat = new THREE.MeshBasicMaterial({
    color: 0xf4e3ca,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  if (registry) registry.roadMats.push(rampMat);
  const slopePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 0.24, slopeLen),
    rampMat
  );
  slopePlane.position.set(x, (startY + endY) / 2 + 0.02, (startZ + endZ) / 2);
  slopePlane.rotation.x = -Math.PI / 2 + angle;
  slopePlane.renderOrder = 0;
  parent.add(slopePlane);

  const dz = (endZ - startZ) / steps;
  const dy = rise / steps;
  const treadPts: number[] = [];
  for (let i = 1; i <= steps; i++) {
    const sz = startZ + dz * i;
    const sy = startY + dy * i + 0.04;
    treadPts.push(x - width / 2, sy, sz, x + width / 2, sy, sz);
  }
  const treadGeo = new THREE.BufferGeometry();
  treadGeo.setAttribute('position', new THREE.Float32BufferAttribute(treadPts, 3));
  parent.add(
    new THREE.LineSegments(
      treadGeo,
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.65 })
    )
  );

  parent.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x + width / 2 + 0.06, startY + 0.62, startZ),
        new THREE.Vector3(x + width / 2 + 0.06, endY + 0.62, endZ),
      ]),
      new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.65 })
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
    fill: 0xffffff,
    edgeColor: 0x94a3b8,
    edgeOpacity: 0.72,
    solid: true,
  });
  addArchBox(parent, Math.min(1.15, w * 0.42), 0.4, Math.min(0.66, d * 0.42), x, baseY + 0.28, z, {
    fill: 0xffffff,
    opacity: 0.65,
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
        new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.6 })
      )
    );
  }
}

/**
 * Adds a standalone pyramid-canopy outdoor cooking pavilion centered at local (0, 0, 0).
 */
function buildPyramidTentLocal(parent: THREE.Object3D, size = 2.1) {
  const half = size / 2;
  const postMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.68,
  });
  for (const px of [-half, half]) {
    for (const pz of [-half, half]) {
      parent.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(px, 0, pz),
            new THREE.Vector3(px, 1.55, pz),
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
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    })
  );
  canopyMesh.position.set(0, 1.94, 0);
  canopyMesh.renderOrder = 4;
  canopyMesh.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(canopyGeo),
      new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.76 })
    )
  );
  parent.add(canopyMesh);
  addArchBox(parent, 1.1, 0.42, 0.65, 0, 0.22, 0, {
    fill: 0xffffff,
    opacity: 0.65,
    edgeColor: 0x94a3b8,
    edgeOpacity: 0.6,
    renderOrder: 3,
  });
}

/**
 * Frosted translucent architectural scale-model cedar tree (true-color pastel sage).
 */
function addFrostedCedarTree(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  height = 5.2,
  radius = 1.35,
  registry?: MaterialRegistry
) {
  const stemH = height * 0.28;
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.11, stemH, 8),
    new THREE.MeshBasicMaterial({ color: 0xbac9be })
  );
  stem.position.set(x, baseY + stemH / 2, z);
  parent.add(stem);

  const canopyMat = new THREE.MeshBasicMaterial({
    color: 0xc5d9cc,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  if (registry) registry.treeCanopyMats.push(canopyMat);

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
 * Frosted translucent architectural scale-model round broadleaf tree (true-color pastel sage).
 */
function addFrostedRoundTree(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  height = 4.2,
  radius = 1.35,
  registry?: MaterialRegistry
) {
  const stemH = height * 0.48;
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.1, stemH, 8),
    new THREE.MeshBasicMaterial({ color: 0xbac9be })
  );
  stem.position.set(x, baseY + stemH / 2, z);
  parent.add(stem);

  const canopyMat = new THREE.MeshBasicMaterial({
    color: 0xc5d9cc,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  if (registry) registry.treeCanopyMats.push(canopyMat);

  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 18, 14),
    canopyMat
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
 * Interactive WebGL 3D Architectural Site Model:
 * - Whisper-light thin terrain by default (3-way toggle: 極淡薄層 / 完整地形 / 隱藏地形), zero bulky rear hillside
 * - Clear 3-way color separation: pale mint grass (#EEF7F0) + warm sand road (#F5ECE0) + pure white walls (#FFFFFF)
 * - Buildings & 15 rooms are the crisp visual hero with closer default framing & room-only labels by default (facilities off by default)
 * - Accurate geometry: flat open lower-left parking yard meeting road cleanly, flush signboard on wall,
 *   right hillside stairs climbing all the way to 3F top parking, forward-facing stairs on right of small deck down to same Y=0 plane as dining pergola
 * - Built-in dual-tab 3D Editor: TransformControls (Position/Rotate/Scale) + Live Appearance (Colors/Opacities) + Copy JSON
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
  const [terrainMode, setTerrainMode] = useState<TerrainMode>('full');
  const [showRoomLabels, setShowRoomLabels] = useState(true);
  const [showFacilityLabels, setShowFacilityLabels] = useState(false); // OFF by default per user request!
  const [showTrees, setShowTrees] = useState(true);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);

  // Interactive Dual-Tab 3D Layout + Appearance Editor State
  const [isEditMode, setIsEditMode] = useState(false);
  const [editorTab, setEditorTab] = useState<EditorTab>('transform');
  const [selectedEditId, setSelectedEditId] = useState<string>('signboard');
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [activeTransform, setActiveTransform] = useState<SavedTransform>({
    x: 0,
    y: 0,
    z: 0,
    rotY: 0,
    scale: 1,
  });
  const [appearance, setAppearance] = useState<AppearanceConfig>(() =>
    loadSavedAppearance()
  );
  const [copiedJson, setCopiedJson] = useState(false);

  const activeZoneRef = useRef<HighlightZoneId>(activeZone);
  const hoveredRoomIdRef = useRef<string | null>(hoveredRoomId);
  const isEditModeRef = useRef<boolean>(isEditMode);
  const showFacilityLabelsRef = useRef<boolean>(showFacilityLabels);
  const appearanceRef = useRef<AppearanceConfig>(appearance);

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
    isEditModeRef.current = isEditMode;
    showFacilityLabelsRef.current = showFacilityLabels;
    appearanceRef.current = appearance;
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
    isEditMode,
    showFacilityLabels,
    appearance,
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
    setTerrainMode: (mode: TerrainMode) => void;
    applyAppearance: (cfg: AppearanceConfig) => void;
    setEditorAttached: (editOn: boolean, id: string | null) => void;
    setEditorMode: (mode: TransformMode) => void;
    applyNumericTransform: (id: string, next: SavedTransform) => void;
    resetEditableObject: (id: string) => void;
    resetAllEditableObjects: () => void;
    exportConfigJson: () => string;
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
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(...ZONE_CAMERA_PRESETS.all.target);
    controls.minDistance = 9;
    controls.maxDistance = 74;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minPolarAngle = 0.14;
    controls.update();

    /* ==================== 0. HIGH-KEY LUMINOUS LIGHTING ==================== */
    scene.add(new THREE.HemisphereLight(0xffffff, 0xfcfdfc, 0.96));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.22);
    keyLight.position.set(18, 44, 28);
    scene.add(keyLight);

    const matRegistry: MaterialRegistry = {
      grassMats: [],
      roadMats: [],
      wallMats: [],
      buildingWallMats: [],
      buildingEdgeMats: [],
      terrainEdgeMats: [],
      treeCanopyMats: [],
    };

    /* ==================== EDITABLE OBJECT REGISTRY ==================== */
    const savedMap = loadSavedTransforms();
    const editableGroups = new Map<
      string,
      { group: THREE.Group; meta: EditableObjectMeta }
    >();
    const editablePickMeshes: THREE.Object3D[] = [];

    const createEditableGroup = (
      id: string,
      label: string,
      x: number,
      y: number,
      z: number,
      rotYDeg = 0,
      scale = 1
    ): THREE.Group => {
      const group = new THREE.Group();
      const defaultTransform: SavedTransform = {
        x: round2(x),
        y: round2(y),
        z: round2(z),
        rotY: round2(rotYDeg),
        scale: round2(scale),
      };
      const init = savedMap[id] ?? defaultTransform;
      group.position.set(init.x, init.y, init.z);
      group.rotation.y = THREE.MathUtils.degToRad(init.rotY);
      group.scale.setScalar(init.scale);
      group.userData.editableId = id;
      scene.add(group);
      editableGroups.set(id, {
        group,
        meta: { id, label, defaultTransform },
      });
      return group;
    };

    const readGroupTransform = (group: THREE.Group): SavedTransform => ({
      x: round2(group.position.x),
      y: round2(group.position.y),
      z: round2(group.position.z),
      rotY: round2(THREE.MathUtils.radToDeg(group.rotation.y)),
      scale: round2(group.scale.x),
    });

    const persistCurrentTransforms = () => {
      const out: Record<string, SavedTransform> = {};
      editableGroups.forEach(({ group, meta }, id) => {
        const cur = readGroupTransform(group);
        const def = meta.defaultTransform;
        if (
          cur.x !== def.x ||
          cur.y !== def.y ||
          cur.z !== def.z ||
          cur.rotY !== def.rotY ||
          cur.scale !== def.scale
        ) {
          out[id] = cur;
        }
      });
      saveTransforms(out);
      return out;
    };

    /* ==================== 1. WATERTIGHT TERRAIN: DUAL LAYER ('full' SOLID WHITE vs. 'soft' THIN PLANES) ==================== */
    const BASE_Y = -1.62;
    const terrainThinGroup = new THREE.Group();
    const terrainFullGroup = new THREE.Group();
    scene.add(terrainThinGroup, terrainFullGroup);

    // 1A. Continuous Access Road: starts STRICTLY at Entrance Signboard -> hugs lower retaining wall -> rises to Y=0.0
    // seamlessly alongside lower-left flat parking yard -> climbs left hairpin -> passes BEHIND 10-car upper lot!
    const accessRoadWidth = 2.3;
    const accessRoadCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(8.5, -1.42, 10.65),
      new THREE.Vector3(1.2, -1.35, 11.25),
      new THREE.Vector3(-7.4, -0.72, 10.0),
      new THREE.Vector3(-14.8, 0.0, 7.2),
      new THREE.Vector3(-20.8, 1.45, 2.2),
      new THREE.Vector3(-21.0, 2.98, -3.5),
      new THREE.Vector3(-16.2, 3.02, -5.8),
      new THREE.Vector3(-11.4, 3.45, -7.2),
    ]);

    const rearDrivewayCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-11.8, 3.42, -7.12),
      new THREE.Vector3(-7.4, 4.25, -8.35),
      new THREE.Vector3(-2.2, 5.15, -9.25),
      new THREE.Vector3(3.4, 6.08, -9.75),
      new THREE.Vector3(8.8, 7.05, -9.85),
      new THREE.Vector3(14.4, 8.25, -9.8),
    ]);

    // Sample EXACT inner edge of accessRoadCurve (64 segs) so ALL terraces & parking pads hug the road with 0.00 gap!
    const roadSegs = 64;
    const roadInner = sampleRoadEdges(accessRoadCurve, accessRoadWidth - 0.2, roadSegs).rightTop;

    // 1B. Lower Terrace Shape (Y = 0.0, solidly grounded to BASE_Y = -1.62):
    // Traces roadInner[46..0] cleanly from upper-left hairpin crest all the way down to Signboard (ZERO wedge/gap!)
    const lowerShape = new THREE.Shape();
    lowerShape.moveTo(roadInner[64].x, -roadInner[64].z);
    for (let i = 63; i >= 0; i--) {
      const p = roadInner[i];
      lowerShape.lineTo(p.x, -p.z);
    }
    lowerShape.quadraticCurveTo(16.5, -8.5, 25.8, 1.5);
    lowerShape.lineTo(24.6, 11.8);
    lowerShape.lineTo(roadInner[64].x, 11.8);
    lowerShape.closePath();

    // 1C. Upper Terrace Shape (Y = 3.0, solidly grounded to BASE_Y = -1.62):
    // Traces roadInner[64..42] directly around the upper-left parking & hairpin crest (ZERO wedge between road & wall!)
    const upperShape = new THREE.Shape();
    upperShape.moveTo(roadInner[64].x, -roadInner[64].z);
    for (let i = 63; i >= 41; i--) {
      const p = roadInner[i];
      upperShape.lineTo(p.x, -p.z);
    }
    upperShape.quadraticCurveTo(-18.2, -3.5, -8.4, -3.5);
    upperShape.lineTo(11.0, -3.5);
    upperShape.quadraticCurveTo(14.8, -3.2, 16.4, 2.2);
    upperShape.lineTo(16.4, 10.6);
    upperShape.lineTo(roadInner[64].x, 10.6);
    upperShape.closePath();

    // 1D. Main 10-Car Upper Parking Pad Shape (flush on Y = 3.02, seamlessly tracing roadInner[60..42]!)
    const mainParkingPadShape = new THREE.Shape();
    mainParkingPadShape.moveTo(-11.3, 6.2);
    for (let i = 62; i >= 41; i--) {
      const p = roadInner[i];
      mainParkingPadShape.lineTo(p.x, -p.z);
    }
    mainParkingPadShape.quadraticCurveTo(-18.0, -3.3, -11.3, -3.3);
    mainParkingPadShape.closePath();

    // 1E. Rear 2F Pedestrian Walkway Shape (Y = 5.65, grounded to BASE_Y = -1.62)
    // Includes a smooth left-rear connector apron merging into rearDrivewayCurve near X=-0.8 (no abrupt cliff!)
    const rearWalkwayShape = new THREE.Shape();
    rearWalkwayShape.moveTo(-0.8, 8.8); // connects smoothly into rear driveway at Y≈5.45
    rearWalkwayShape.lineTo(0.4, 6.2);
    rearWalkwayShape.lineTo(10.8, 6.2);
    rearWalkwayShape.lineTo(10.8, 8.9);
    rearWalkwayShape.lineTo(-0.8, 8.9);
    rearWalkwayShape.closePath();

    // Build BOTH 'soft' (thin airy layers) and 'full' (solid white retaining walls grounded to BASE_Y = -1.62)
    const populateTerrainVariant = (target: THREE.Group, isThin: boolean) => {
      addSlopedRoad(target, accessRoadCurve, accessRoadWidth, BASE_Y, {
        thinOnly: isThin,
        segs: 72,
        registry: matRegistry,
      });
      addSlopedRoad(target, rearDrivewayCurve, 2.15, BASE_Y, {
        thinOnly: isThin,
        segs: 56,
        registry: matRegistry,
      });

      addContourSlab(target, lowerShape, isThin ? 0.14 : -BASE_Y, isThin ? -0.14 : BASE_Y, {
        topRole: 'grass',
        registry: matRegistry,
      });
      addContourSlab(target, upperShape, isThin ? 0.14 : 3.0 - BASE_Y, isThin ? 2.86 : BASE_Y, {
        topRole: 'grass',
        registry: matRegistry,
      });
      addContourSlab(target, mainParkingPadShape, 0.06, 2.98, {
        topRole: 'road',
        topColor: 0xf4e3ca,
        registry: matRegistry,
      });
      addContourSlab(target, rearWalkwayShape, isThin ? 0.14 : 5.65 - BASE_Y, isThin ? 5.51 : BASE_Y, {
        topRole: 'road',
        topColor: 0xf4e3ca,
        registry: matRegistry,
      });

      // Subtle parking stall lines on the 10-car upper main parking lot
      for (let i = 0; i < 5; i++) {
        const px = -18.6 + i * 1.62;
        const lineMat = new THREE.LineBasicMaterial({
          color: 0x94a3b8,
          transparent: true,
          opacity: 0.52,
        });
        matRegistry.terrainEdgeMats.push(lineMat);
        target.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(px, 3.06, 0.4),
              new THREE.Vector3(px + 0.18, 3.06, 2.3),
            ]),
            lineMat
          )
        );
        target.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(px, 3.06, -3.2),
              new THREE.Vector3(px + 0.18, 3.06, -1.4),
            ]),
            lineMat
          )
        );
      }

      // Slim handrail along front edge of 2F pedestrian walkway
      target.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0.4, 6.38, -6.24),
            new THREE.Vector3(10.6, 6.38, -6.24),
          ]),
          new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.55 })
        )
      );

      // Valley-rim railing along front edge of lower lawn
      const valleyCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-5.8, 0.65, 9.05),
        new THREE.Vector3(1.0, 0.65, 9.65),
        new THREE.Vector3(7.0, 0.65, 9.25),
      ]);
      target.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(valleyCurve.getPoints(18)),
          new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.5 })
        )
      );
    };

    populateTerrainVariant(terrainThinGroup, true);
    populateTerrainVariant(terrainFullGroup, false);
    terrainThinGroup.visible = false;
    terrainFullGroup.visible = true;

    /* ==================== 2. LANDMARK, PARKING & ROOM REGISTRY HELPERS ==================== */
    const roomEntries = new Map<string, Room3DEntry>();
    const hitMeshes: THREE.Mesh[] = [];
    const landmarks: LandmarkEntry[] = [];
    const parkingAnchors = new Map<ParkingSpotId, THREE.Object3D>();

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

    const addParkingAnchor = (
      id: ParkingSpotId,
      x: number,
      y: number,
      z: number,
      parent: THREE.Object3D = scene
    ) => {
      const a = new THREE.Object3D();
      a.position.set(x, y, z);
      parent.add(a);
      parkingAnchors.set(id, a);
    };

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
        opacity: 0.54,
      });
      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      floorMesh.position.set(cx, baseY + 0.08, cz);
      floorMesh.renderOrder = 1;
      parent.add(floorMesh);

      const volGeo = new THREE.BoxGeometry(w - 0.12, h - 0.12, d - 0.12);
      const volumeMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.06,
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

    /* ==================== 3. EDITABLE OBJECTS (WATERTIGHT & GROUNDED!) ==================== */

    // 3.1 入口招牌 — mounted FLUSH directly against the front face of the lower retaining wall!
    const signboardGroup = createEditableGroup('signboard', '入口招牌', 7.4, -1.32, 9.52, -7);
    {
      addArchBox(signboardGroup, 2.55, 1.05, 0.12, 0, 0.62, 0, {
        fill: 0x8b6b4f,
        edgeColor: 0x5c4a3b,
        edgeOpacity: 0.9,
        solid: true,
      });
      addArchBox(signboardGroup, 2.28, 0.8, 0.04, 0, 0.62, 0.07, {
        fill: 0xfdfcf8,
        edgeColor: 0xd6c7b5,
        edgeOpacity: 0.8,
        solid: true,
      });
      addLandmarkAnchor('signboard', '入口招牌', 0, 1.65, 0.1, signboardGroup);
    }

    // 3.2 下層停車場（自訂吻合弧線造型：直接貼齊上山道路內側弧線與上層擋土牆，0 懸空、0 夾角！）
    const pLowerCx = -11.2;
    const pLowerCz = 6.2;
    const parkingLowerGroup = createEditableGroup(
      'parking-lower',
      '下層停車場（2車）',
      pLowerCx,
      0.0,
      pLowerCz,
      0
    );
    {
      const lowerParkShape = new THREE.Shape();
      // Back-right corner right outside viewing-deck stairs & left doorway patio
      lowerParkShape.moveTo(-8.2 - pLowerCx, -(3.7 - pLowerCz));
      lowerParkShape.lineTo(-8.2 - pLowerCx, -(roadInner[19].z - pLowerCz));
      // Trace EXACT inner road edge from X≈-8.2 sweeping left to X≈-15.6 where road meets Y=0.0!
      for (let i = 20; i <= 33; i++) {
        const p = roadInner[i];
        lowerParkShape.lineTo(p.x - pLowerCx, -(p.z - pLowerCz));
      }
      // Sweep back to upper retaining wall at Z=3.7
      lowerParkShape.lineTo(-16.2 - pLowerCx, -(3.7 - pLowerCz));
      lowerParkShape.closePath();

      addContourSlab(parkingLowerGroup, lowerParkShape, 0.05, 0.0, {
        topRole: 'road',
        topColor: 0xf4e3ca,
        registry: matRegistry,
      });
      // Tandem 2-car stall divider line
      parkingLowerGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-0.6, 0.07, 0.2),
            new THREE.Vector3(2.2, 0.07, 0.2),
          ]),
          new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.7 })
        )
      );
      addParkingAnchor('parking-lower', 0.4, 0.95, 0.4, parkingLowerGroup);
    }

    // Main 10-car upper parking anchor
    addParkingAnchor('parking-main', -15.2, 3.65, -0.2, scene);

    // 3.3 後方高處小平台停車場（2台車 — 約 3F 高度，實心純白基座一路落地至 BASE_Y = -1.62，絕不懸空！）
    const parkingRearGroup = createEditableGroup(
      'parking-rear',
      '後方高處停車場（2車）',
      16.8,
      8.25,
      -9.8,
      0
    );
    const parkingRearFull = new THREE.Group();
    const parkingRearThin = new THREE.Group();
    parkingRearGroup.add(parkingRearFull, parkingRearThin);
    {
      const topPadShape = new THREE.Shape();
      topPadShape.moveTo(-2.8, -2.0);
      topPadShape.lineTo(2.2, -2.0);
      topPadShape.quadraticCurveTo(3.0, -1.8, 3.0, -0.6);
      topPadShape.lineTo(3.0, 1.4);
      topPadShape.quadraticCurveTo(2.8, 2.0, 1.8, 2.0);
      topPadShape.lineTo(-2.8, 2.0);
      topPadShape.closePath();
      // Full solid base extending down to BASE_Y (-1.62 -> local -9.87)
      addContourSlab(parkingRearFull, topPadShape, 8.25 - BASE_Y, -(8.25 - BASE_Y), {
        topRole: 'road',
        topColor: 0xf4e3ca,
        registry: matRegistry,
      });
      // Thin slab variant for 'soft' thin terrain mode
      addContourSlab(parkingRearThin, topPadShape, 0.16, -0.16, {
        topRole: 'road',
        topColor: 0xf4e3ca,
        registry: matRegistry,
      });
      parkingRearThin.visible = false;

      for (const px of [-1.0, 1.0]) {
        parkingRearGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(px, 0.04, -1.4),
              new THREE.Vector3(px, 0.04, 0.7),
            ]),
            new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.65 })
          )
        );
      }
      addParkingAnchor('parking-rear', 0, 0.85, 0, parkingRearGroup);
    }

    // 3.4 獨棟別墅 (8~10人) + 前庭烹煮區
    const villaGroup = createEditableGroup('villa', '獨棟別墅', -7.8, 3.0, -1.1, 0);
    {
      const vw = 5.4;
      const vd = 4.4;
      const vh = 2.45;
      addArchBox(villaGroup, vw, vh, vd, 0, vh / 2, 0, {
        fill: 0xffffff,
        opacity: 0.44,
        edgeColor: 0x1e293b,
        registry: matRegistry,
        role: 'building',
      });
      addArchBox(villaGroup, 0.08, vh - 0.1, vd - 0.2, 0.3, vh / 2, 0, {
        fill: 0xf8fafc,
        opacity: 0.4,
        edgeColor: 0x64748b,
        edgeOpacity: 0.5,
      });
      addPitchedRoof(villaGroup, vw + 0.5, vd + 0.5, 1.35, 0, vh, 0, 0xeef3f8, 0x1e293b, matRegistry);
      addWindowOutline(villaGroup, 1.4, 1.0, -1.3, 1.3, vd / 2 + 0.01);
      addWindowOutline(villaGroup, 1.4, 1.0, 1.4, 1.3, vd / 2 + 0.01);
      addFencedPatio(villaGroup, 0, 0, 3.3, vw - 0.2, 2.0, true);
      registerInteractiveRoom(villaGroup, '獨棟別墅', 'upper-cabins', vw, vh, vd, 0, 0, 0, 0.65);
      addLandmarkAnchor('cook-villa', '烹煮區', 0, 0.9, 3.35, villaGroup, 'upper-cabins');
    }

    // 3.5 獨棟木屋 (2~4人) + 前庭烹煮區
    const cabinGroup = createEditableGroup('cabin', '獨棟木屋', -2.5, 3.0, -1.0, 0);
    {
      const cw = 3.4;
      const cd = 3.7;
      const ch = 2.3;
      addArchBox(cabinGroup, cw, ch, cd, 0, ch / 2, 0, {
        fill: 0xffffff,
        opacity: 0.44,
        edgeColor: 0x1e293b,
        registry: matRegistry,
        role: 'building',
      });
      addPitchedRoof(cabinGroup, cw + 0.45, cd + 0.9, 1.45, 0, ch, 0.2, 0xf4f7fa, 0x1e293b, matRegistry);
      addWindowOutline(cabinGroup, 1.2, 0.95, -0.6, 1.25, cd / 2 + 0.01);
      addFencedPatio(cabinGroup, 0, 0, 3.1, cw, 2.0, true);
      registerInteractiveRoom(cabinGroup, '獨棟木屋', 'upper-cabins', cw, ch, cd, 0, 0, 0, 0.68);
      addLandmarkAnchor('cook-cabin', '烹煮區', 0, 0.9, 3.15, cabinGroup, 'upper-cabins');
    }

    // 3.6 大觀景平台 + 下層兩棟連體景觀木屋（烹煮區朝左、朝右）
    const deckGroup = createEditableGroup(
      'deck-cabins',
      '大觀景平台＋下層木屋',
      0.4,
      0.0,
      5.75,
      0
    );
    {
      addArchBox(deckGroup, 11.6, 0.22, 4.5, 0, 2.94, 0, {
        fill: 0xffffff,
        opacity: 0.72,
        edgeColor: 0x1e293b,
        renderOrder: 3,
        registry: matRegistry,
        role: 'building',
      });
      const railY = 3.72;
      deckGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-5.75, railY, -2.15),
            new THREE.Vector3(-5.75, railY, 2.2),
            new THREE.Vector3(5.75, railY, 2.2),
            new THREE.Vector3(5.75, railY, -2.15),
          ]),
          new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.75 })
        )
      );
      for (const px of [-5.75, -2.85, 0, 2.9, 5.75]) {
        deckGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(px, 3.05, 2.2),
              new THREE.Vector3(px, railY, 2.2),
            ]),
            new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.58 })
          )
        );
      }
      for (const tx of [-3.5, 0, 3.4]) {
        addArchBox(deckGroup, 1.15, 0.46, 0.7, tx, 3.28, 0.2, {
          fill: 0xffffff,
          opacity: 0.55,
          edgeColor: 0x94a3b8,
          edgeOpacity: 0.65,
          renderOrder: 4,
        });
      }

      addArchBox(deckGroup, 11.0, 2.82, 4.1, 0, 1.41, 0, {
        fill: 0xffffff,
        opacity: 0.44,
        edgeColor: 0x1e293b,
        renderOrder: 2,
        registry: matRegistry,
        role: 'building',
      });
      addArchBox(deckGroup, 0.1, 2.78, 4.05, 0.6, 1.41, 0, {
        fill: 0xf1f5f9,
        opacity: 0.65,
        edgeColor: 0x334155,
        renderOrder: 2,
      });
      addArchBox(deckGroup, 0.08, 2.7, 3.85, -2.45, 1.38, 0, {
        fill: 0xf8fafc,
        opacity: 0.4,
        edgeColor: 0x94a3b8,
        edgeOpacity: 0.58,
        renderOrder: 2,
      });
      addWindowOutline(deckGroup, 1.5, 1.1, -3.9, 1.5, 2.06);
      addWindowOutline(deckGroup, 1.5, 1.1, -0.9, 1.5, 2.06);
      registerInteractiveRoom(
        deckGroup,
        '景觀四人兩房木屋',
        'lower-cabins',
        6.1,
        2.8,
        4.0,
        -2.45,
        0.0,
        0,
        0.52
      );

      addWindowOutline(deckGroup, 2.1, 1.1, 3.05, 1.5, 2.06);
      registerInteractiveRoom(
        deckGroup,
        '景觀4人木屋',
        'lower-cabins',
        4.9,
        2.8,
        4.0,
        3.05,
        0.0,
        0,
        0.52
      );

      addFencedPatio(deckGroup, -6.7, 0.0, 0.35, 2.0, 2.0, false);
      addFencedPatio(deckGroup, 6.85, 0.0, 0.35, 2.0, 2.0, false);
      addLandmarkAnchor('deck', '大觀景平台', 0, 4.15, 0.25, deckGroup);
      addLandmarkAnchor('cook-lower-l', '烹煮區', -6.7, 1.2, 0.35, deckGroup, 'lower-cabins');
      addLandmarkAnchor('cook-lower-r', '烹煮區', 6.85, 1.2, 0.35, deckGroup, 'lower-cabins');
    }

    // 3.7 大觀景台樓梯（實心落地至 Y=0.0，頂端齊平大觀景台）
    const deckStairsGroup = createEditableGroup(
      'deck-stairs',
      '大觀景台樓梯',
      -7.15,
      0.0,
      3.95,
      0
    );
    addDescendingRetainingStairs(deckStairsGroup, 1.75, -1.75, 3.0, 0.0, 0, 1.1, 10, matRegistry);

    // 3.8 本館右前方小觀景台＋下方大面積落地觀景窗（未標註私密空間）
    const sideDeckGroup = createEditableGroup(
      'side-deck',
      '右前方小觀景台',
      11.3,
      0.0,
      5.7,
      21
    );
    {
      const sdw = 4.6;
      const sdd = 3.6;
      addArchBox(sideDeckGroup, sdw, 0.2, sdd, 0, 2.75, 0, {
        fill: 0xffffff,
        opacity: 0.72,
        edgeColor: 0x334155,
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
          new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.72 })
        )
      );
      addArchBox(sideDeckGroup, sdw - 0.3, 2.62, sdd - 0.35, 0, 1.31, 0, {
        fill: 0xffffff,
        opacity: 0.42,
        edgeColor: 0x64748b,
        edgeOpacity: 0.75,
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
    }

    // 3.9 小觀景台右側樓梯（實心落地＋頂端齊平平台，朝正前方下樓至 Y=0.0 與餐廳下方同平面！）
    const sideDeckStairsGroup = createEditableGroup(
      'side-deck-stairs',
      '小觀景台右側樓梯',
      13.95,
      0.0,
      4.7,
      21
    );
    addForwardDescendingStairs(sideDeckStairsGroup, 1.05, -1.25, 1.75, 2.75, 0.0, 10, matRegistry);

    // 3.10 本館右側山坡階梯（實心斜坡基座落地，從本館右側 Y=3.0 順坡爬升無縫接進後方高處停車場前緣 Y=8.25！）
    const hillsideStepsGroup = createEditableGroup(
      'hillside-steps',
      '本館右側山坡階梯',
      12.4,
      3.0,
      -3.2,
      -20.6
    );
    addHillsideSlopeSteps(
      hillsideStepsGroup,
      0,
      1.0,
      5.12,
      -5.12,
      0,
      5.25,
      18,
      -3.0,
      matRegistry
    );

    // 3.11 本館右側尖頂帳棚烹煮區（位於斜坡階梯右前方空地，零穿模）
    const tentCookGroup = createEditableGroup(
      'tent-cook',
      '右側尖頂帳棚烹煮區',
      13.15,
      3.0,
      0.85,
      0
    );
    buildPyramidTentLocal(tentCookGroup, 2.1);
    addLandmarkAnchor('cook-tent', '烹煮區', 0, 2.45, 0, tentCookGroup, 'dining-cook');

    // 3.12 後方 2F/3F 空橋與右側 3F 鋼梯（嚴格位於人行步道側、絕不跨越車道！）
    const rearBridgesGroup = createEditableGroup(
      'rear-bridges',
      '後方 2F/3F 空橋與 3F 鋼梯',
      5.6,
      5.65,
      -5.4,
      0
    );
    {
      addSkybridge(rearBridgesGroup, -2.5, 0, -0.84, 1.0, 1.22);
      addSkybridge(rearBridgesGroup, 1.0, 0, -0.84, 1.0, 1.22);
      addRear3FSteelStairs(rearBridgesGroup, 2.6, -2.85, -0.84, 0, 2.65, 1.12, 9);
      addSkybridge(rearBridgesGroup, 2.6, 2.65, -0.84, 1.0, 1.22);
    }

    // 3.13 侑德心悅（本館 1F / 2F / 3F + ROOF — 銳利深炭灰建築線條，後方皆為大面積落地拉門！）
    const lodgeGroup = createEditableGroup(
      'lodge',
      '侑德心悅（本館 1F-3F）',
      5.0,
      3.0,
      -1.0,
      0
    );
    {
      const lw = 8.8;
      const ld = 6.8;
      const lx0 = -lw / 2;
      const lx1 = lw / 2;
      const lz0 = -ld / 2;
      const lz1 = ld / 2;
      const floorH = 2.65;

      addFencedPatio(lodgeGroup, -2.4, 0, 3.9, 3.4, 0.95, true);
      addFencedPatio(lodgeGroup, 2.4, 0, 3.9, 3.4, 0.95, true);

      const buildMainLodgeFloor = (
        floorIndex: 0 | 1 | 2,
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
        const g = new THREE.Group();
        g.position.y = floorIndex * floorH;
        lodgeGroup.add(g);

        addArchBox(g, lw + 0.16, 0.14, ld + 0.16, 0, 0.07, 0, {
          fill: 0xf8fafc,
          opacity: 0.74,
          edgeColor: 0x1e293b,
          renderOrder: 1,
          registry: matRegistry,
          role: 'building',
        });
        addArchBox(g, lw, floorH - 0.14, ld, 0, floorH / 2 + 0.05, 0, {
          fill: 0xffffff,
          opacity: 0.42,
          edgeColor: 0x1e293b,
          edgeOpacity: 0.86,
          renderOrder: 2,
          registry: matRegistry,
          role: 'building',
        });
        addArchBox(g, lw - 0.1, floorH - 0.2, 0.08, 0, floorH / 2, -0.1, {
          fill: 0xf8fafc,
          opacity: 0.42,
          edgeColor: 0x64748b,
          edgeOpacity: 0.55,
          renderOrder: 2,
        });
        addArchBox(g, 0.08, floorH - 0.2, 3.4, -0.45, floorH / 2, 1.65, {
          fill: 0xf8fafc,
          opacity: 0.45,
          edgeColor: 0x64748b,
          edgeOpacity: 0.55,
          renderOrder: 2,
        });
        addArchBox(g, 0.08, floorH - 0.2, 3.4, 0.45, floorH / 2, 1.65, {
          fill: 0xf8fafc,
          opacity: 0.45,
          edgeColor: 0x64748b,
          edgeOpacity: 0.55,
          renderOrder: 2,
        });

        if (roomsSpec.hasStairsUp) {
          addSwitchbackStaircase(g, 0, 0.82, 0.14, floorH - 0.14, 3.25, 0.05);
        }

        const slidingDoorH = floorH - 0.34;
        if (roomsSpec.backFullCode) {
          addSlidingGlassDoor(g, 3.4, slidingDoorH, -2.15, 0.16, lz0 - 0.015, 2);
          addSlidingGlassDoor(g, 3.4, slidingDoorH, 2.15, 0.16, lz0 - 0.015, 2);
          registerInteractiveRoom(
            g,
            roomsSpec.backFullCode,
            zoneTag,
            lw - 0.16,
            floorH - 0.2,
            3.2,
            0,
            0.12,
            -1.75,
            0.55
          );
        } else {
          addArchBox(g, 0.08, floorH - 0.2, 3.2, 0, floorH / 2, -1.75, {
            fill: 0xf8fafc,
            opacity: 0.45,
            edgeColor: 0x64748b,
            edgeOpacity: 0.55,
            renderOrder: 2,
          });
          if (roomsSpec.backLeftCode) {
            addSlidingGlassDoor(g, 3.3, slidingDoorH, -2.2, 0.16, lz0 - 0.015, 2);
            registerInteractiveRoom(
              g,
              roomsSpec.backLeftCode,
              zoneTag,
              4.25,
              floorH - 0.2,
              3.2,
              -2.22,
              0.12,
              -1.75,
              0.55
            );
          }
          if (roomsSpec.backRightCode) {
            addSlidingGlassDoor(g, 3.3, slidingDoorH, 2.2, 0.16, lz0 - 0.015, 2);
            registerInteractiveRoom(
              g,
              roomsSpec.backRightCode,
              zoneTag,
              4.25,
              floorH - 0.2,
              3.2,
              2.22,
              0.12,
              -1.75,
              0.55
            );
          }
        }

        addWindowOutline(g, 2.8, 1.35, -2.45, 1.45, lz1 + 0.01);
        registerInteractiveRoom(
          g,
          roomsSpec.frontLeftCode,
          zoneTag,
          3.85,
          floorH - 0.2,
          3.4,
          -2.42,
          0.12,
          1.65,
          0.55
        );

        addWindowOutline(g, 2.8, 1.35, 2.45, 1.45, lz1 + 0.01);
        registerInteractiveRoom(
          g,
          roomsSpec.frontRightCode,
          zoneTag,
          3.85,
          floorH - 0.2,
          3.4,
          2.42,
          0.12,
          1.65,
          0.55
        );

        if (roomsSpec.has2FFrame) {
          const frameDepth = 0.55;
          addArchBox(g, 4.35, 0.22, frameDepth, -2.35, floorH - 0.05, lz1 + frameDepth / 2, {
            fill: 0xe2e8f0,
            opacity: 0.8,
            edgeColor: 0x1e293b,
            renderOrder: 4,
            registry: matRegistry,
            role: 'building',
          });
          addArchBox(g, 4.35, 0.22, frameDepth, -2.35, 0.12, lz1 + frameDepth / 2, {
            fill: 0xe2e8f0,
            opacity: 0.8,
            edgeColor: 0x1e293b,
            renderOrder: 4,
            registry: matRegistry,
            role: 'building',
          });
          addArchBox(g, 0.22, floorH, frameDepth, -4.42, floorH / 2, lz1 + frameDepth / 2, {
            fill: 0xe2e8f0,
            opacity: 0.8,
            edgeColor: 0x1e293b,
            renderOrder: 4,
            registry: matRegistry,
            role: 'building',
          });
          addArchBox(g, 0.22, floorH, frameDepth, -0.28, floorH / 2, lz1 + frameDepth / 2, {
            fill: 0xe2e8f0,
            opacity: 0.8,
            edgeColor: 0x1e293b,
            renderOrder: 4,
            registry: matRegistry,
            role: 'building',
          });
        }

        if (floorKey === '2F' || floorKey === '3F') {
          const bRailY = 0.92;
          const bRailZ = lz1 + 0.08;
          g.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(lx0 + 0.25, bRailY, bRailZ),
                new THREE.Vector3(-0.55, bRailY, bRailZ),
              ]),
              new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.72 })
            )
          );
          g.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(0.55, bRailY, bRailZ),
                new THREE.Vector3(lx1 - 0.25, bRailY, bRailZ),
              ]),
              new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.72 })
            )
          );
        }

        for (let s = 0; s < 4; s++) {
          const sz = lz1 - 0.2 - s * 0.24;
          g.add(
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

      buildMainLodgeFloor(0, 'lodge-1F', '1F', {
        backLeftCode: 'A1',
        backRightCode: 'B1',
        frontLeftCode: 'A',
        frontRightCode: 'B',
        hasStairsUp: true,
      });
      buildMainLodgeFloor(1, 'lodge-2F', '2F', {
        backLeftCode: 'C1',
        backRightCode: 'D1',
        frontLeftCode: 'C',
        frontRightCode: 'D',
        hasStairsUp: true,
        has2FFrame: true,
      });
      buildMainLodgeFloor(2, 'lodge-3F', '3F', {
        backFullCode: 'E1',
        frontLeftCode: 'E',
        frontRightCode: 'F',
        hasStairsUp: true,
      });

      const roofGroup = new THREE.Group();
      roofGroup.position.y = floorH * 3;
      lodgeGroup.add(roofGroup);
      addArchBox(roofGroup, lw + 0.28, 0.22, ld + 0.28, 0, 0.11, 0, {
        fill: 0xf8fafc,
        opacity: 0.68,
        edgeColor: 0x1e293b,
        renderOrder: 3,
        registry: matRegistry,
        role: 'building',
      });
      for (let i = 0; i <= 11; i++) {
        const sx = lx0 + (lw * i) / 11;
        roofGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(sx, 0.22, lz1 + 0.12),
              new THREE.Vector3(sx, 0.65, lz1 + 0.12),
            ]),
            new THREE.LineBasicMaterial({ color: 0x9c7a5b, transparent: true, opacity: 0.48 })
          )
        );
      }
      roofGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(lx0, 0.65, lz1 + 0.12),
            new THREE.Vector3(lx1, 0.65, lz1 + 0.12),
          ]),
          new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.72 })
        )
      );
      addArchBox(roofGroup, 2.2, 1.75, 2.4, 0, 0.22 + 0.875, -0.3, {
        fill: 0xf1f5f9,
        opacity: 0.62,
        edgeColor: 0x1e293b,
        renderOrder: 4,
        registry: matRegistry,
        role: 'building',
      });
      addLandmarkAnchor('lodge', '侑德心悅（本館）', 0, 10.4, 0, lodgeGroup);
    }

    // 3.14 餐廳（早餐區）＋ 左側延伸上層台地（銜接長緩樓梯頂端！）＋ 下方烹煮區（同 Y=0.0 平面！）
    const rightRidgeGroup = createEditableGroup(
      'dining-zone',
      '餐廳＋下方烹煮區',
      21.4,
      0.0,
      -2.0,
      38
    );
    {
      // Unified solid retaining terrace under Dining Hall + Left Terrace Extension (X: -8.8 .. +4.4, down to BASE_Y!)
      const diningTerraceShape = new THREE.Shape();
      diningTerraceShape.moveTo(-8.8, -0.7); // local Z = +0.7
      diningTerraceShape.lineTo(4.4, -0.7);
      diningTerraceShape.lineTo(4.4, 3.1); // local Z = -3.1
      diningTerraceShape.lineTo(-8.8, 3.1);
      diningTerraceShape.closePath();
      addContourSlab(rightRidgeGroup, diningTerraceShape, 3.6 - BASE_Y, BASE_Y, {
        topRole: 'grass',
        registry: matRegistry,
      });

      // 餐廳（早餐區）
      addArchBox(rightRidgeGroup, 7.2, 2.35, 3.4, 0.2, 3.6 + 1.175, -1.0, {
        fill: 0xffffff,
        opacity: 0.44,
        edgeColor: 0x25313e,
        renderOrder: 2,
        registry: matRegistry,
        role: 'building',
      });
      addPitchedRoof(rightRidgeGroup, 7.6, 3.9, 0.9, 0.2, 3.6 + 2.35, -1.0, 0xf1f5f9, 0x25313e, matRegistry);
      for (const wx of [-2.0, -0.5, 1.0, 2.5]) {
        addWindowOutline(rightRidgeGroup, 1.25, 1.1, wx, 3.6 + 1.25, 0.71);
      }

      // 下方烹煮區（平整落地在 Y=0.0，與小觀景台右側下樓空地為同一平面！）
      addArchBox(rightRidgeGroup, 7.6, 0.08, 3.0, 0.2, 0.04, 2.55, {
        fill: 0xf4e3ca,
        edgeColor: 0x748596,
        edgeOpacity: 0.65,
        solid: true,
        registry: matRegistry,
        role: 'road',
      });
      const pergolaRoof = addArchBox(rightRidgeGroup, 7.4, 0.1, 2.65, 0.2, 2.75, 2.4, {
        fill: 0xf1f5f9,
        opacity: 0.54,
        edgeColor: 0x334155,
        edgeOpacity: 0.72,
        renderOrder: 4,
      });
      pergolaRoof.rotation.x = 0.08;
      for (const px of [-3.2, -0.9, 1.4, 3.6]) {
        rightRidgeGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(px, 0.08, 3.6),
              new THREE.Vector3(px, 2.62, 3.6),
            ]),
            new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.65 })
          )
        );
      }
      for (const tx of [-2.2, -0.6, 1.0, 2.6]) {
        addArchBox(rightRidgeGroup, 1.1, 0.44, 0.68, tx, 0.3, 2.35, {
          fill: 0xffffff,
          opacity: 0.64,
          edgeColor: 0x94a3b8,
          edgeOpacity: 0.58,
          renderOrder: 3,
        });
      }
      addLandmarkAnchor('dining', '餐廳（早餐區）', 0.2, 7.15, -1.0, rightRidgeGroup, 'dining-cook');
      addLandmarkAnchor('cook-main', '烹煮區', 0.2, 3.3, 2.6, rightRidgeGroup, 'dining-cook');
    }

    // 3.15 餐廳下方長緩樓梯（實心落地至 Y=0.0；高處左端無縫接餐廳左側台地 Y=3.6、低處右端對齊烹煮區最左側 Y=0.0！）
    const diningStairsGroup = createEditableGroup(
      'dining-stairs',
      '餐廳下方長緩樓梯',
      17.3,
      0.0,
      2.67,
      38
    );
    addDescendingRetainingStairs(diningStairsGroup, -2.55, 2.55, 3.6, 0.0, 0, 1.0, 15, matRegistry);

    // 3.16 霧感建築模型樹（每棵樹幹精準落地在實際台地高度 Y=3.0 或 Y=0.0，絕不浮空！）
    const groveTreesGroup = createEditableGroup(
      'trees-grove',
      '本館與餐廳間樹林',
      15.0,
      0.0,
      0.0,
      0
    );
    addFrostedCedarTree(groveTreesGroup, -1.2, 3.0, -3.2, 5.6, 1.4, matRegistry);
    addFrostedCedarTree(groveTreesGroup, 0.2, 3.0, -1.4, 6.0, 1.5, matRegistry);
    addFrostedCedarTree(groveTreesGroup, -0.2, 0.0, 1.8, 5.4, 1.35, matRegistry);
    addFrostedRoundTree(groveTreesGroup, 1.4, 0.0, 3.8, 4.4, 1.4, matRegistry);

    // Static walkway/road facility callouts
    addLandmarkAnchor('rear-walkway', '人行步道', 4.8, 6.45, -6.9, scene);
    addLandmarkAnchor('rear-road', '後方斜坡車道', -4.2, 5.4, -8.8, scene);

    // Collect all meshes inside editableGroups for Edit Mode click-picking
    editableGroups.forEach(({ group }) => {
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          editablePickMeshes.push(child);
        }
      });
    });

    /* ==================== 4. LIVE APPEARANCE UPDATER ==================== */
    const applyAppearance = (cfg: AppearanceConfig) => {
      matRegistry.grassMats.forEach((m) => m.color.set(cfg.grassColor));
      matRegistry.roadMats.forEach((m) => m.color.set(cfg.roadColor));
      matRegistry.wallMats.forEach((m) => m.color.set(cfg.wallColor));
      matRegistry.buildingEdgeMats.forEach((m) => m.color.set(cfg.buildingEdgeColor));
      matRegistry.buildingWallMats.forEach((m) => {
        m.opacity = cfg.buildingOpacity;
      });
      matRegistry.terrainEdgeMats.forEach((m) => {
        m.opacity = cfg.terrainEdgeOpacity;
      });
      matRegistry.treeCanopyMats.forEach((m) => {
        m.color.set(cfg.treeColor);
        m.opacity = cfg.treeOpacity;
      });
    };
    applyAppearance(appearanceRef.current);

    /* ==================== 5. THREE.JS TRANSFORM CONTROLS ==================== */
    const transformControls = new TransformControls(camera, renderer.domElement);
    transformControls.setSize(0.85);
    const tcHelper = transformControls.getHelper();
    tcHelper.visible = false;
    scene.add(tcHelper);

    const onDraggingChanged = (event: { value: unknown }) => {
      controls.enabled = !event.value;
      if (!event.value) {
        persistCurrentTransforms();
      }
    };
    transformControls.addEventListener('dragging-changed', onDraggingChanged);

    const onObjectChange = () => {
      const obj = transformControls.object;
      if (obj instanceof THREE.Group) {
        setActiveTransform(readGroupTransform(obj));
      }
    };
    transformControls.addEventListener('objectChange', onObjectChange);

    const setEditorAttached = (editOn: boolean, id: string | null) => {
      if (!editOn || !id) {
        transformControls.detach();
        tcHelper.visible = false;
        return;
      }
      const entry = editableGroups.get(id);
      if (!entry) return;
      transformControls.attach(entry.group);
      tcHelper.visible = true;
      setActiveTransform(readGroupTransform(entry.group));
    };

    const setEditorMode = (mode: TransformMode) => {
      transformControls.setMode(mode);
    };

    const applyNumericTransform = (id: string, next: SavedTransform) => {
      const entry = editableGroups.get(id);
      if (!entry) return;
      entry.group.position.set(next.x, next.y, next.z);
      entry.group.rotation.y = THREE.MathUtils.degToRad(next.rotY);
      const clampedScale = Math.max(0.25, Math.min(3, next.scale || 1));
      entry.group.scale.setScalar(clampedScale);
      setActiveTransform({ ...next, scale: clampedScale });
      persistCurrentTransforms();
    };

    const resetEditableObject = (id: string) => {
      const entry = editableGroups.get(id);
      if (!entry) return;
      applyNumericTransform(id, entry.meta.defaultTransform);
    };

    const resetAllEditableObjects = () => {
      editableGroups.forEach(({ group, meta }) => {
        const d = meta.defaultTransform;
        group.position.set(d.x, d.y, d.z);
        group.rotation.y = THREE.MathUtils.degToRad(d.rotY);
        group.scale.setScalar(d.scale);
      });
      saveTransforms({});
      const current = transformControls.object;
      if (current instanceof THREE.Group) {
        setActiveTransform(readGroupTransform(current));
      }
    };

    const exportConfigJson = (): string => {
      const objects: Record<string, SavedTransform> = {};
      editableGroups.forEach(({ group }, id) => {
        objects[id] = readGroupTransform(group);
      });
      return JSON.stringify(
        {
          appearance: appearanceRef.current,
          objects,
        },
        null,
        2
      );
    };

    /* ==================== 6. ZONE & ROOM SPOTLIGHT HIGHLIGHTING ==================== */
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
          entry.floorMat.opacity = style.isOccupied ? 0.96 : 0.52;
          entry.volumeMat.color.setHex(0x00b8a9);
          entry.volumeMat.opacity = 0.25;
          entry.wireMat.opacity = 0.95;
        } else if (!isInActiveZone) {
          entry.floorMat.color.setHex(style.hex);
          entry.floorMat.opacity = style.isOccupied ? 0.2 : 0.12;
          entry.volumeMat.color.setHex(0xffffff);
          entry.volumeMat.opacity = 0.01;
          entry.wireMat.opacity = 0;
        } else {
          entry.floorMat.color.setHex(style.hex);
          entry.floorMat.opacity = zone !== 'all' ? Math.min(0.95, style.opacity + 0.12) : style.opacity;
          entry.volumeMat.color.setHex(style.isOccupied ? style.hex : 0x00b8a9);
          entry.volumeMat.opacity =
            zone !== 'all' ? (style.isOccupied ? 0.24 : 0.14) : style.isOccupied ? 0.16 : 0.04;
          entry.wireMat.opacity = zone !== 'all' ? 0.78 : 0;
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
      groveTreesGroup.visible = visible;
    };

    const setTerrainModeInScene = (mode: TerrainMode) => {
      terrainThinGroup.visible = mode === 'soft';
      terrainFullGroup.visible = mode === 'full';
      parkingRearFull.visible = mode === 'full';
      parkingRearThin.visible = mode !== 'full';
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
      setTerrainMode: setTerrainModeInScene,
      applyAppearance,
      setEditorAttached,
      setEditorMode,
      applyNumericTransform,
      resetEditableObject,
      resetAllEditableObjects,
      exportConfigJson,
    };
    updateRoomColors();

    /* ==================== 7. POINTER RAYCASTING ==================== */
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos: { x: number; y: number } | null = null;

    const findEditableAncestorId = (obj: THREE.Object3D | null): string | null => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (typeof cur.userData.editableId === 'string') {
          return cur.userData.editableId;
        }
        cur = cur.parent;
      }
      return null;
    };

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

    const getRaycastHitEditableId = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(editablePickMeshes, false);
      for (const h of hits) {
        const eid = findEditableAncestorId(h.object);
        if (eid) return eid;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isEditModeRef.current) {
        const hitId = getRaycastHitEditableId(e.clientX, e.clientY);
        renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
        return;
      }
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

      if (isEditModeRef.current) {
        if (transformControls.dragging) return;
        const hitId = getRaycastHitEditableId(e.clientX, e.clientY);
        if (hitId) {
          setSelectedEditId(hitId);
          setEditorTab('transform');
          setEditorAttached(true, hitId);
        }
        return;
      }

      const hitRoom = getRaycastHitRoom(e.clientX, e.clientY);
      if (hitRoom) {
        handleRoomTrigger(hitRoom);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    /* ==================== 8. RESIZE OBSERVER & ANIMATION LOOP ==================== */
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
      const editingNow = isEditModeRef.current;
      const facilitiesOn = showFacilityLabelsRef.current;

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

        const isDimmed = editingNow || (zone !== 'all' && entry.zoneTag !== zone);
        const sx = (projVec.x * 0.5 + 0.5) * cwPx;
        const sy = (-projVec.y * 0.5 + 0.5) * chPx;
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
        el.style.opacity = isDimmed ? '0.28' : '1';
        el.style.pointerEvents = editingNow ? 'none' : 'auto';
      });

      landmarks.forEach((lm) => {
        const el = landmarkRefs.current.get(lm.id);
        if (!el) return;
        if (!facilitiesOn) {
          el.style.opacity = '0';
          return;
        }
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
        if (!facilitiesOn) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }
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
        el.style.opacity = editingNow ? '0.45' : '1';
        el.style.pointerEvents = editingNow ? 'none' : 'auto';
      });
    };

    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      transformControls.removeEventListener('dragging-changed', onDraggingChanged);
      transformControls.removeEventListener('objectChange', onObjectChange);
      transformControls.dispose();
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

  useEffect(() => {
    sceneApiRef.current?.setTerrainMode(terrainMode);
  }, [terrainMode]);

  useEffect(() => {
    sceneApiRef.current?.applyAppearance(appearance);
    saveAppearance(appearance);
  }, [appearance]);

  useEffect(() => {
    sceneApiRef.current?.setEditorAttached(
      isEditMode && editorTab === 'transform',
      isEditMode && editorTab === 'transform' ? selectedEditId : null
    );
  }, [isEditMode, editorTab, selectedEditId]);

  useEffect(() => {
    sceneApiRef.current?.setEditorMode(transformMode);
  }, [transformMode]);

  useEffect(() => {
    if (!isEditMode || editorTab !== 'transform') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'w') setTransformMode('translate');
      else if (key === 'e') setTransformMode('rotate');
      else if (key === 'r') setTransformMode('scale');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditMode, editorTab]);

  const handleSelectZone = (zone: HighlightZoneId) => {
    setSelectedParkingId(null);
    setActiveZone(zone);
    const p = ZONE_CAMERA_PRESETS[zone];
    sceneApiRef.current?.focusCamera(p.pos, p.target);
  };

  const handleCycleTerrainMode = () => {
    setTerrainMode((prev) =>
      prev === 'full' ? 'soft' : prev === 'soft' ? 'hidden' : 'full'
    );
  };

  const handleSelectParking = (spot: ParkingSpotMeta) => {
    setSelectedParkingId((prev) => {
      if (prev === spot.id) return null;
      sceneApiRef.current?.focusCamera(spot.cameraPos, spot.cameraTarget);
      return spot.id;
    });
  };

  const handleToggleEditMode = () => {
    setIsEditMode((prev) => {
      const next = !prev;
      if (next) {
        setSelectedParkingId(null);
        setHoveredRoomId(null);
      }
      return next;
    });
  };

  const handleNumericField = (
    field: keyof SavedTransform,
    rawVal: string
  ) => {
    const num = Number(rawVal);
    if (Number.isNaN(num)) return;
    const next: SavedTransform = { ...activeTransform, [field]: num };
    sceneApiRef.current?.applyNumericTransform(selectedEditId, next);
  };

  const updateAppearanceField = <K extends keyof AppearanceConfig>(
    key: K,
    value: AppearanceConfig[K]
  ) => {
    setAppearance((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetAll = () => {
    sceneApiRef.current?.resetAllEditableObjects();
    setAppearance({ ...DEFAULT_APPEARANCE });
  };

  const handleCopyJson = async () => {
    const json = sceneApiRef.current?.exportConfigJson();
    if (!json) return;
    try {
      await navigator.clipboard.writeText(json);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      window.prompt('請複製以下 3D 配置與顏色 JSON：', json);
    }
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
      {/* Top 3D Spotlight, Terrain, Label & Editor Controls */}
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

        <div className="campus3d-control-group" aria-label="圖層與配置編輯">
          <button
            type="button"
            className={`campus3d-ctrl-btn ${terrainMode !== 'hidden' ? 'is-active-subtle' : ''}`}
            title="切換地形顯示：極淡薄層 → 完整地形 → 隱藏地形"
            onClick={handleCycleTerrainMode}
          >
            <Layers size={12} />
            {TERRAIN_MODE_LABELS[terrainMode]}
          </button>
          <button
            type="button"
            className={`campus3d-ctrl-btn ${isEditMode ? 'is-active' : ''}`}
            title="開啟 3D 物件位置與顏色參數編輯器"
            onClick={handleToggleEditMode}
          >
            <Sliders size={12} />
            {isEditMode ? '完成編輯' : '編輯配置'}
          </button>
          <button
            type="button"
            className={`campus3d-ctrl-btn ${showTrees ? 'is-active-subtle' : ''}`}
            title="顯示或隱藏霧感樹木"
            onClick={() => setShowTrees((v) => !v)}
          >
            <Trees size={12} />
            樹木
          </button>
          <button
            type="button"
            className={`campus3d-ctrl-btn ${showRoomLabels ? 'is-active-subtle' : ''}`}
            title="切換顯示 15 間客房標籤"
            onClick={() => setShowRoomLabels((v) => !v)}
          >
            <Tag size={12} />
            房號
          </button>
          <button
            type="button"
            className={`campus3d-ctrl-btn ${showFacilityLabels ? 'is-active-subtle' : ''}`}
            title="切換顯示周邊設施、烹煮區與停車場 P 標籤（預設關閉）"
            onClick={() => setShowFacilityLabels((v) => !v)}
          >
            <MapPin size={12} />
            設施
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

      {/* Live Room / Parking / Editor Readout Strip */}
      <div className="campus3d-readout">
        {isEditMode ? (
          <div className="campus3d-readout-main">
            <Sliders size={14} style={{ color: '#00B8A9', flexShrink: 0 }} />
            <strong>3D 編輯器已開啟</strong>
            <span>
              可切換右側「物件位置」拖曳調整座標，或「顏色與外觀」自由調整草地、道路、擋土牆與建築線條配色
            </span>
          </div>
        ) : hoveredRoom ? (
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
              點擊任一房間立即訂房／檢視明細；右上角可切換「地形」、「設施（含停車場 P）」或開啟「編輯配置」自由調整位置與顏色
            </span>
          </div>
        )}
      </div>

      {/* Full-Width Interactive WebGL 3D Canvas + Projected Callouts + Dual-Tab Editor */}
      <div className="campus3d-webgl-stage">
        <div ref={mountRef} className="campus3d-canvas-host" />

        {isEditMode && (
          <aside className="campus3d-editor-panel" aria-label="3D 物件位置與外觀編輯器">
            <div className="campus3d-editor-header">
              <span className="campus3d-editor-title">
                <Sliders size={13} style={{ color: '#00B8A9' }} />
                3D 配置與外觀編輯
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleToggleEditMode}
                title="結束編輯"
              >
                <X size={14} />
              </button>
            </div>

            <div className="campus3d-editor-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={editorTab === 'transform'}
                className={`campus3d-editor-tab ${
                  editorTab === 'transform' ? 'is-active' : ''
                }`}
                onClick={() => setEditorTab('transform')}
              >
                <Move size={12} />
                物件位置
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editorTab === 'appearance'}
                className={`campus3d-editor-tab ${
                  editorTab === 'appearance' ? 'is-active' : ''
                }`}
                onClick={() => setEditorTab('appearance')}
              >
                <Palette size={12} />
                顏色與外觀
              </button>
            </div>

            {editorTab === 'transform' ? (
              <>
                <select
                  className="campus3d-editor-select"
                  aria-label="選擇要編輯的 3D 物件"
                  value={selectedEditId}
                  onChange={(e) => setSelectedEditId(e.target.value)}
                >
                  {EDITABLE_CATALOG.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>

                <div className="campus3d-editor-modes">
                  <button
                    type="button"
                    className={`campus3d-editor-mode-btn ${
                      transformMode === 'translate' ? 'is-active' : ''
                    }`}
                    onClick={() => setTransformMode('translate')}
                    title="快捷鍵 W"
                  >
                    <Move size={12} />
                    移動
                  </button>
                  <button
                    type="button"
                    className={`campus3d-editor-mode-btn ${
                      transformMode === 'rotate' ? 'is-active' : ''
                    }`}
                    onClick={() => setTransformMode('rotate')}
                    title="快捷鍵 E"
                  >
                    <RotateCw size={12} />
                    旋轉
                  </button>
                  <button
                    type="button"
                    className={`campus3d-editor-mode-btn ${
                      transformMode === 'scale' ? 'is-active' : ''
                    }`}
                    onClick={() => setTransformMode('scale')}
                    title="快捷鍵 R"
                  >
                    <Maximize2 size={12} />
                    縮放
                  </button>
                </div>

                <div className="campus3d-editor-grid">
                  <label className="campus3d-editor-field">
                    <span>X 左右</span>
                    <input
                      type="number"
                      step="0.25"
                      value={activeTransform.x}
                      onChange={(e) => handleNumericField('x', e.target.value)}
                    />
                  </label>
                  <label className="campus3d-editor-field">
                    <span>Y 高度</span>
                    <input
                      type="number"
                      step="0.25"
                      value={activeTransform.y}
                      onChange={(e) => handleNumericField('y', e.target.value)}
                    />
                  </label>
                  <label className="campus3d-editor-field">
                    <span>Z 前後</span>
                    <input
                      type="number"
                      step="0.25"
                      value={activeTransform.z}
                      onChange={(e) => handleNumericField('z', e.target.value)}
                    />
                  </label>
                </div>

                <div className="campus3d-editor-grid-2">
                  <label className="campus3d-editor-field">
                    <span>水平旋轉 (°)</span>
                    <input
                      type="number"
                      step="1"
                      value={activeTransform.rotY}
                      onChange={(e) => handleNumericField('rotY', e.target.value)}
                    />
                  </label>
                  <label className="campus3d-editor-field">
                    <span>比例縮放</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0.25"
                      max="3"
                      value={activeTransform.scale}
                      onChange={(e) => handleNumericField('scale', e.target.value)}
                    />
                  </label>
                </div>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => sceneApiRef.current?.resetEditableObject(selectedEditId)}
                >
                  還原此物件預設位置
                </button>
              </>
            ) : (
              <div className="campus3d-color-list">
                {(
                  [
                    { key: 'grassColor', label: '草坪台地顏色' },
                    { key: 'roadColor', label: '道路鋪面顏色' },
                    { key: 'wallColor', label: '擋土牆顏色' },
                    { key: 'buildingEdgeColor', label: '建築外框線條' },
                    { key: 'treeColor', label: '霧感樹木顏色' },
                  ] as Array<{ key: keyof AppearanceConfig; label: string }>
                ).map((item) => (
                  <label key={item.key} className="campus3d-color-row">
                    <span>{item.label}</span>
                    <div className="campus3d-color-input-wrap">
                      <span className="campus3d-color-hex">
                        {String(appearance[item.key])}
                      </span>
                      <input
                        type="color"
                        value={String(appearance[item.key])}
                        onChange={(e) =>
                          updateAppearanceField(
                            item.key,
                            e.target.value as AppearanceConfig[typeof item.key]
                          )
                        }
                      />
                    </div>
                  </label>
                ))}

                <label className="campus3d-slider-row">
                  <div className="campus3d-slider-head">
                    <span>建築牆面不透明度</span>
                    <code>{Math.round(appearance.buildingOpacity * 100)}%</code>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max="0.9"
                    step="0.02"
                    value={appearance.buildingOpacity}
                    onChange={(e) =>
                      updateAppearanceField('buildingOpacity', Number(e.target.value))
                    }
                  />
                </label>

                <label className="campus3d-slider-row">
                  <div className="campus3d-slider-head">
                    <span>地形邊線透明度</span>
                    <code>{Math.round(appearance.terrainEdgeOpacity * 100)}%</code>
                  </div>
                  <input
                    type="range"
                    min="0.05"
                    max="1"
                    step="0.05"
                    value={appearance.terrainEdgeOpacity}
                    onChange={(e) =>
                      updateAppearanceField('terrainEdgeOpacity', Number(e.target.value))
                    }
                  />
                </label>

                <label className="campus3d-slider-row">
                  <div className="campus3d-slider-head">
                    <span>霧感樹木不透明度</span>
                    <code>{Math.round(appearance.treeOpacity * 100)}%</code>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max="0.95"
                    step="0.02"
                    value={appearance.treeOpacity}
                    onChange={(e) =>
                      updateAppearanceField('treeOpacity', Number(e.target.value))
                    }
                  />
                </label>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setAppearance({ ...DEFAULT_APPEARANCE })}
                >
                  還原預設配色
                </button>
              </div>
            )}

            <div className="campus3d-editor-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleCopyJson()}
              >
                {copiedJson ? <Check size={13} /> : <Copy size={13} />}
                {copiedJson ? '已複製 JSON' : '複製配置 JSON'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleResetAll}
              >
                全部還原
              </button>
            </div>

            <div className="campus3d-editor-hint">
              調整會自動記憶；滿意後按「複製配置 JSON」貼回對話，即可永久寫入系統預設。
            </div>
          </aside>
        )}

        {/* Facility & Parking Labels (DEFAULT OFF — controlled by "設施" button) */}
        <div
          className={`campus3d-overlay ${showFacilityLabels ? '' : 'is-hidden'}`}
          aria-hidden={!showFacilityLabels}
        >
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
        </div>

        {/* Interactive 15 Room Labels (DEFAULT ON — controlled by "房號" button) */}
        <div
          className={`campus3d-overlay ${showRoomLabels ? '' : 'is-hidden'}`}
          aria-hidden={!showRoomLabels}
        >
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
