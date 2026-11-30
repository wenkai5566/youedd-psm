import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Eye, Layers, RotateCcw, Tag } from 'lucide-react';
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

type FloorViewMode = 'assembled' | 'exploded' | '3F' | '2F' | '1F';
type CameraPresetId = 'overview' | 'front' | 'lodge' | 'cabins';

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
    opacity: 0.74,
    isOccupied: true,
  },
  'bar-blue': {
    hex: 0x3898ec,
    cssFill: '#3898EC',
    cssText: '#FFFFFF',
    opacity: 0.74,
    isOccupied: true,
  },
  'bar-amber': {
    hex: 0xf39c12,
    cssFill: '#F39C12',
    cssText: '#FFFFFF',
    opacity: 0.76,
    isOccupied: true,
  },
  'bar-red': {
    hex: 0xe74c3c,
    cssFill: '#E74C3C',
    cssText: '#FFFFFF',
    opacity: 0.78,
    isOccupied: true,
  },
  'bar-teal': {
    hex: 0x00b8a9,
    cssFill: '#00B8A9',
    cssText: '#FFFFFF',
    opacity: 0.74,
    isOccupied: true,
  },
  'bar-gray': {
    hex: 0xcbd5e1,
    cssFill: '#CBD5E1',
    cssText: '#334155',
    opacity: 0.72,
    isOccupied: true,
  },
  'bar-muted': {
    hex: 0xe2e8f0,
    cssFill: '#E2E8F0',
    cssText: '#475569',
    opacity: 0.72,
    isOccupied: true,
  },
  'bar-group-0': {
    hex: 0x00b8a9,
    cssFill: '#00B8A9',
    cssText: '#FFFFFF',
    opacity: 0.74,
    isOccupied: true,
  },
  'bar-group-1': {
    hex: 0x3898ec,
    cssFill: '#3898EC',
    cssText: '#FFFFFF',
    opacity: 0.74,
    isOccupied: true,
  },
  'bar-group-2': {
    hex: 0x8b5cf6,
    cssFill: '#8B5CF6',
    cssText: '#FFFFFF',
    opacity: 0.74,
    isOccupied: true,
  },
  'bar-group-3': {
    hex: 0xec4899,
    cssFill: '#EC4899',
    cssText: '#FFFFFF',
    opacity: 0.74,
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
  opacity: 0.62,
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
  floorKey: '1F' | '2F' | '3F' | 'campus';
  floorMat: THREE.MeshBasicMaterial;
  volumeMat: THREE.MeshBasicMaterial;
  hitMesh: THREE.Mesh;
  anchorObj: THREE.Object3D;
}

interface LandmarkEntry {
  id: string;
  label: string;
  anchorObj: THREE.Object3D;
}

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  overview: { pos: [-14, 23, 30], target: [1.8, 4.2, 1.2] },
  front: { pos: [1.5, 12.5, 33], target: [1.5, 4.6, 1.2] },
  lodge: { pos: [-2.0, 14.5, 15.5], target: [5.0, 6.8, -1.0] },
  cabins: { pos: [-11.5, 12.5, 17.5], target: [-2.2, 2.5, 3.2] },
};

function shortText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

/**
 * Helper to create a translucent architectural CAD cutaway box with crisp dark-slate wireframe edges.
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
  } = {}
): THREE.Mesh {
  const {
    fill = 0xffffff,
    opacity = 0.52,
    edgeColor = 0x334155,
    edgeOpacity = 0.85,
    renderOrder = 2,
  } = opts;

  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshBasicMaterial({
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
  mesh.renderOrder = renderOrder;

  const edges = new THREE.EdgesGeometry(geo);
  const lineMat = new THREE.LineBasicMaterial({
    color: edgeColor,
    transparent: edgeOpacity < 1,
    opacity: edgeOpacity,
  });
  const wire = new THREE.LineSegments(edges, lineMat);
  mesh.add(wire);
  parent.add(mesh);
  return mesh;
}

/**
 * Adds a crisp architectural window rectangle on a front/back or side wall.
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
      opacity: 0.78,
    })
  );
  line.position.set(x, y, z);
  line.rotation.y = rotY;
  // Center vertical mullion line
  const mullionGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, -h / 2, 0),
    new THREE.Vector3(0, h / 2, 0),
  ]);
  line.add(
    new THREE.LineSegments(
      mullionGeo,
      new THREE.LineBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.55,
      })
    )
  );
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
  // Rotate so ridge runs along X axis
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
  const wire = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({
      color: edgeColor,
      transparent: true,
      opacity: 0.85,
    })
  );
  mesh.add(wire);
  parent.add(mesh);
}

/**
 * Outdoor retaining-wall staircase descending along -X from upper terrace (topX, topY) down to lower courtyard (botX, botY).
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
      opacity: 0.7,
      edgeColor: 0x475569,
      edgeOpacity: 0.8,
      renderOrder: 3,
    });
  }
  // Sloped handrail line along the outer front edge of the outdoor stairs
  const railZ = z + depth / 2;
  const handrailGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(topX, topY + 0.72, railZ),
    new THREE.Vector3(botX, botY + 0.72, railZ),
  ]);
  parent.add(
    new THREE.Line(
      handrailGeo,
      new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.85 })
    )
  );
}

/**
 * Authentic U-shaped switchback (dog-leg \ / \ /) interior staircase for each story of the main lodge:
 * - Lower flight rises 0 -> floorH/2 going toward -Z (/)
 * - Mid-landing at y = floorH/2
 * - Upper flight turns 180° and rises floorH/2 -> floorH returning toward +Z (\)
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
  const flightW = totalW * 0.46;
  const leftX = centerX - totalW * 0.25;
  const rightX = centerX + totalW * 0.25;
  const midY = baseY + floorH * 0.5;
  const landingD = 0.65;
  const runStartZ = frontZ - 0.15;
  const runEndZ = backZ + landingD;
  const halfSteps = 5;
  const stepH = (floorH * 0.5) / halfSteps;
  const stepD = Math.abs(runStartZ - runEndZ) / halfSteps;

  // Lower flight (left side): rises going back (+Z -> -Z)
  for (let i = 0; i < halfSteps; i++) {
    const sy = baseY + stepH * (i + 0.5);
    const sz = runStartZ - stepD * (i + 0.5);
    addArchBox(parent, flightW, stepH, stepD, leftX, sy, sz, {
      fill: 0xf1f5f9,
      opacity: 0.68,
      edgeColor: 0x64748b,
      edgeOpacity: 0.78,
      renderOrder: 3,
    });
  }

  // Mid-floor switchback landing
  addArchBox(parent, totalW, 0.1, landingD, centerX, midY, backZ + landingD / 2, {
    fill: 0xe2e8f0,
    opacity: 0.72,
    edgeColor: 0x475569,
    edgeOpacity: 0.82,
    renderOrder: 3,
  });

  // Upper flight (right side): turns 180° and rises coming forward (-Z -> +Z)
  for (let i = 0; i < halfSteps; i++) {
    const sy = midY + stepH * (i + 0.5);
    const sz = runEndZ + stepD * (i + 0.5);
    addArchBox(parent, flightW, stepH, stepD, rightX, sy, sz, {
      fill: 0xf1f5f9,
      opacity: 0.68,
      edgeColor: 0x64748b,
      edgeOpacity: 0.78,
      renderOrder: 3,
    });
  }
}

/**
 * Interactive WebGL 3D Architectural X-Ray Cutaway Campus Model (Three.js):
 * - Full-campus layout faithfully modeled from https://www.xinyue.tw/:
 *   Upper Terrace (L->R): 停車場 -> 獨棟別墅 (灰瓦平房) -> 獨棟木屋 -> 侑德心悅本館 (3F/2F/1F) -> 餐廳 (右側山坡)
 *   Middle Deck: 大觀景平台 + 戶外階梯步道
 *   Lower Terrace (joined directly beneath 大觀景平台): 景觀四人兩房木屋 (左) + 景觀4人木屋 (右)
 * - Mouse orbit rotation, wheel zoom, right-drag pan, floor isolation/explode, clickable 3D rooms & callouts.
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

  const [floorMode, setFloorMode] = useState<FloorViewMode>('assembled');
  const [showLabels, setShowLabels] = useState(true);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);

  const floorModeRef = useRef<FloorViewMode>(floorMode);
  const hoveredRoomIdRef = useRef<string | null>(hoveredRoomId);

  const byCode = useMemo(
    () => new Map(rooms.map((room) => [room.code, room])),
    [rooms]
  );
  const extraRooms = useMemo(
    () => rooms.filter((room) => !STANDARD_CODES.has(room.code)),
    [rooms]
  );

  // Keep latest callbacks & UI state in refs so Three.js event listeners never re-init the WebGL scene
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
    floorModeRef.current = floorMode;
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
    floorMode,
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

  // Refs to scene internals for camera presets & live status color updates
  const sceneApiRef = useRef<{
    roomEntries: Map<string, Room3DEntry>;
    applyPreset: (preset: CameraPresetId) => void;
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

    const camera = new THREE.PerspectiveCamera(32, width / height, 0.5, 220);
    camera.position.set(...CAMERA_PRESETS.overview.pos);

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
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.minDistance = 11;
    controls.maxDistance = 62;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minPolarAngle = 0.18;
    controls.update();

    /* ==================== 1. ARCHITECTURAL GRID & TERRAIN ==================== */
    const grid = new THREE.GridHelper(68, 34, 0xdbe3ec, 0xedf2f7);
    grid.position.set(2, -0.02, 1);
    scene.add(grid);

    const terrainGroup = new THREE.Group();
    scene.add(terrainGroup);

    // Upper hillside terrace platform (Y = 0 .. 3.0, Z = -7.2 .. 3.5)
    addArchBox(terrainGroup, 44, 3.0, 10.7, 2.5, 1.5, -1.85, {
      fill: 0xfafcfd,
      opacity: 0.72,
      edgeColor: 0xcbd5e1,
      edgeOpacity: 0.9,
      renderOrder: 0,
    });

    // Subtle retaining wall line along Z = 3.5
    const wallLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-19.5, 3.02, 3.5),
      new THREE.Vector3(24.5, 3.02, 3.5),
    ]);
    terrainGroup.add(
      new THREE.Line(
        wallLineGeo,
        new THREE.LineBasicMaterial({ color: 0x64748b, opacity: 0.7, transparent: true })
      )
    );

    // Far-left Parking Lot (停車場) minimalist bay markings on upper terrace (X: -17.8..-11.6, Z: -3.8..2.6)
    const parkingGroup = new THREE.Group();
    parkingGroup.position.set(0, 3.03, 0);
    const pPts = [
      new THREE.Vector3(-17.8, 0, -3.6),
      new THREE.Vector3(-11.6, 0, -3.6),
      new THREE.Vector3(-11.6, 0, 2.6),
      new THREE.Vector3(-17.8, 0, 2.6),
      new THREE.Vector3(-17.8, 0, -3.6),
    ];
    parkingGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pPts),
        new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.85 })
      )
    );
    // 3 internal parking stall divider lines
    for (let i = 1; i <= 3; i++) {
      const bz = -3.6 + i * 1.55;
      parkingGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-17.8, 0, bz),
            new THREE.Vector3(-14.6, 0, bz),
          ]),
          new THREE.LineBasicMaterial({ color: 0xcbd5e1 })
        )
      );
    }
    scene.add(parkingGroup);

    // Lower valley walkway & subtle mountain railing along Z = 8.9
    const lowerWalkGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-8.5, 0.03, 9.2),
      new THREE.Vector3(9.5, 0.03, 9.2),
    ]);
    terrainGroup.add(
      new THREE.Line(
        lowerWalkGeo,
        new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.65 })
      )
    );

    /* ==================== 2. ROOM REGISTRY HELPER ==================== */
    const roomEntries = new Map<string, Room3DEntry>();
    const hitMeshes: THREE.Mesh[] = [];

    const registerInteractiveRoom = (
      parent: THREE.Object3D,
      code: string,
      floorKey: '1F' | '2F' | '3F' | 'campus',
      w: number,
      h: number,
      d: number,
      cx: number,
      baseY: number,
      cz: number,
      labelOffsetY = 0.55
    ) => {
      // Status-colored floor plate (glows brightly in Preno color when booked!)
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

      // Subtle translucent interior room volume tint + invisible raycast hit box
      const volGeo = new THREE.BoxGeometry(w - 0.12, h - 0.12, d - 0.12);
      const volumeMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.06,
        depthWrite: false,
      });
      const hitMesh = new THREE.Mesh(volGeo, volumeMat);
      hitMesh.position.set(cx, baseY + h / 2, cz);
      hitMesh.userData = { roomCode: code, floorKey };
      hitMesh.renderOrder = 2;
      parent.add(hitMesh);
      hitMeshes.push(hitMesh);

      // 3D anchor for projected HTML callout label
      const anchorObj = new THREE.Object3D();
      anchorObj.position.set(cx, baseY + h * labelOffsetY, cz);
      parent.add(anchorObj);

      roomEntries.set(code, {
        code,
        floorKey,
        floorMat,
        volumeMat,
        hitMesh,
        anchorObj,
      });
    };

    /* ==================== 3. 獨棟別墅 (8~10人) — UPPER LEFT GREY-ROOF BUNGALOW ==================== */
    const villaGroup = new THREE.Group();
    scene.add(villaGroup);
    const vx = -7.8;
    const vz = -0.9;
    const vw = 5.4;
    const vd = 4.6;
    const vh = 2.45;
    // Translucent walls & interior divider
    addArchBox(villaGroup, vw, vh, vd, vx, 3.0 + vh / 2, vz, {
      fill: 0xffffff,
      opacity: 0.45,
      edgeColor: 0x334155,
    });
    // Interior living/bedroom partition wall
    addArchBox(villaGroup, 0.08, vh - 0.1, vd - 0.2, vx + 0.3, 3.0 + vh / 2, vz, {
      fill: 0xf8fafc,
      opacity: 0.4,
      edgeColor: 0x64748b,
      edgeOpacity: 0.55,
    });
    // Grey-slate pitched bungalow roof
    addPitchedRoof(villaGroup, vw + 0.5, vd + 0.5, 1.35, vx, 3.0 + vh, vz, 0xe2ebf4, 0x3b6ea5);
    // Front patio deck
    addArchBox(villaGroup, vw - 0.2, 0.14, 1.35, vx, 3.08, vz + vd / 2 + 0.68, {
      fill: 0xf8fafc,
      opacity: 0.7,
      edgeColor: 0x64748b,
    });
    addWindowOutline(villaGroup, 1.4, 1.0, vx - 1.3, 3.0 + 1.3, vz + vd / 2 + 0.01);
    addWindowOutline(villaGroup, 1.4, 1.0, vx + 1.4, 3.0 + 1.3, vz + vd / 2 + 0.01);
    registerInteractiveRoom(villaGroup, '獨棟別墅', 'campus', vw, vh, vd, vx, 3.0, vz, 0.65);

    /* ==================== 4. 獨棟木屋 (2~4人) — BETWEEN VILLA & MAIN LODGE ==================== */
    const cabinGroup = new THREE.Group();
    scene.add(cabinGroup);
    const cx = -2.5;
    const cz = -0.8;
    const cw = 3.4;
    const cd = 3.8;
    const ch = 2.3;
    addArchBox(cabinGroup, cw, ch, cd, cx, 3.0 + ch / 2, cz, {
      fill: 0xffffff,
      opacity: 0.45,
      edgeColor: 0x334155,
    });
    addPitchedRoof(cabinGroup, cw + 0.45, cd + 0.9, 1.45, cx, 3.0 + ch, cz + 0.2, 0xeef2f6, 0x334155);
    // Front wooden porch
    addArchBox(cabinGroup, cw, 0.14, 1.1, cx, 3.08, cz + cd / 2 + 0.55, {
      fill: 0xf8fafc,
      opacity: 0.68,
      edgeColor: 0x64748b,
    });
    addWindowOutline(cabinGroup, 1.2, 0.95, cx - 0.6, 3.0 + 1.25, cz + cd / 2 + 0.01);
    registerInteractiveRoom(cabinGroup, '獨棟木屋', 'campus', cw, ch, cd, cx, 3.0, cz, 0.68);

    /* ==================== 5. 大觀景平台 + 戶外階梯步道 + 下層兩棟連體景觀木屋 ==================== */
    const deckGroup = new THREE.Group();
    scene.add(deckGroup);

    // Large elevated viewing deck flush with upper terrace (Y = 3.0, X: -5.6..6.5, Z: 3.5..8.1)
    addArchBox(deckGroup, 12.1, 0.22, 4.6, 0.45, 2.94, 5.8, {
      fill: 0xf8fafc,
      opacity: 0.65,
      edgeColor: 0x334155,
      renderOrder: 3,
    });
    // Perimeter viewing deck railing lines (height 0.72 above deck)
    const railY = 3.72;
    const railGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-5.55, railY, 3.6),
      new THREE.Vector3(-5.55, railY, 8.05),
      new THREE.Vector3(6.45, railY, 8.05),
      new THREE.Vector3(6.45, railY, 3.6),
    ]);
    deckGroup.add(
      new THREE.Line(
        railGeo,
        new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.8 })
      )
    );
    // Subtle railing corner & mid posts
    for (const px of [-5.55, -2.55, 0.45, 3.45, 6.45]) {
      const postGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(px, 3.05, 8.05),
        new THREE.Vector3(px, railY, 8.05),
      ]);
      deckGroup.add(
        new THREE.Line(
          postGeo,
          new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.65 })
        )
      );
    }
    // 3 minimalist picnic tables on the viewing deck
    for (const tx of [-3.2, 0.45, 4.0]) {
      addArchBox(deckGroup, 1.15, 0.48, 0.72, tx, 3.29, 6.0, {
        fill: 0xffffff,
        opacity: 0.55,
        edgeColor: 0x94a3b8,
        edgeOpacity: 0.75,
        renderOrder: 4,
      });
    }

    // Authentic Outdoor Staircase running parallel along the retaining wall:
    // descends from upper terrace left of viewing deck (X=-5.6, Y=3.0) down to lower courtyard (X=-9.8, Y=0.0)
    addDescendingRetainingStairs(deckGroup, -5.6, -9.8, 3.0, 0.0, 4.2, 1.15, 11);

    // Lower Terrace Joined Under-Deck Structure (X: -5.3..6.2, Z: 3.7..7.9, Y: 0.0..2.82)
    // Shared outer shell so 景觀四人兩房木屋 (left) & 景觀4人木屋 (right) look seamlessly joined!
    addArchBox(deckGroup, 11.5, 2.82, 4.2, 0.45, 1.41, 5.8, {
      fill: 0xffffff,
      opacity: 0.44,
      edgeColor: 0x334155,
      renderOrder: 2,
    });
    // Dividing wall between 景觀四人兩房木屋 (X: -5.3..1.1) and 景觀4人木屋 (X: 1.1..6.2)
    addArchBox(deckGroup, 0.1, 2.78, 4.15, 1.1, 1.41, 5.8, {
      fill: 0xf1f5f9,
      opacity: 0.65,
      edgeColor: 0x334155,
      renderOrder: 2,
    });
    // Internal 2-bedroom divider inside 景觀四人兩房木屋
    addArchBox(deckGroup, 0.08, 2.7, 3.9, -2.1, 1.38, 5.8, {
      fill: 0xf8fafc,
      opacity: 0.4,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.65,
      renderOrder: 2,
    });
    addWindowOutline(deckGroup, 1.6, 1.1, -3.6, 1.5, 7.91);
    addWindowOutline(deckGroup, 1.6, 1.1, -0.5, 1.5, 7.91);
    registerInteractiveRoom(
      deckGroup,
      '景觀四人兩房木屋',
      'campus',
      6.4,
      2.8,
      4.1,
      -2.1,
      0.0,
      5.8,
      0.52
    );

    addWindowOutline(deckGroup, 2.2, 1.1, 3.65, 1.5, 7.91);
    registerInteractiveRoom(
      deckGroup,
      '景觀4人木屋',
      'campus',
      5.1,
      2.8,
      4.1,
      3.65,
      0.0,
      5.8,
      0.52
    );

    /* ==================== 5B. 本館右前方小觀景台＋下方未標註建築結構 ==================== */
    const sideDeckGroup = new THREE.Group();
    scene.add(sideDeckGroup);
    const sdx = 10.1;
    const sdz = 5.95;
    const sdw = 5.0;
    const sdd = 3.8;
    // Upper small viewing deck platform (Y = 2.75, slightly stepped below main terrace)
    addArchBox(sideDeckGroup, sdw, 0.2, sdd, sdx, 2.75, sdz, {
      fill: 0xf8fafc,
      opacity: 0.62,
      edgeColor: 0x475569,
      renderOrder: 3,
    });
    const sdRailY = 3.48;
    sideDeckGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(sdx - sdw / 2 + 0.05, sdRailY, sdz - sdd / 2 + 0.05),
          new THREE.Vector3(sdx - sdw / 2 + 0.05, sdRailY, sdz + sdd / 2 - 0.05),
          new THREE.Vector3(sdx + sdw / 2 - 0.05, sdRailY, sdz + sdd / 2 - 0.05),
          new THREE.Vector3(sdx + sdw / 2 - 0.05, sdRailY, sdz - sdd / 2 + 0.05),
        ]),
        new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.78 })
      )
    );
    // Subtle lower private building volume underneath (unlabeled & non-interactive for privacy)
    addArchBox(sideDeckGroup, sdw - 0.3, 2.62, sdd - 0.35, sdx, 1.31, sdz, {
      fill: 0xf8fafc,
      opacity: 0.36,
      edgeColor: 0x94a3b8,
      edgeOpacity: 0.72,
      renderOrder: 2,
    });
    addWindowOutline(sideDeckGroup, 1.6, 1.0, sdx, 1.4, sdz + (sdd - 0.35) / 2 + 0.01);

    /* ==================== 6. 侑德心悅（本館 1F / 2F / 3F + ROOF）==================== */
    // Exact coordinates: X: 0.6..9.4 (width 8.8), Z: -4.4..2.4 (depth 6.8)
    // Back half (樹林): Z -4.4..-1.1 (d=3.3); Front half (山景): Z -1.1..2.4 (d=3.5)
    // Left wing: X 0.6..4.55 (w=3.95); Central stairwell: X 4.55..5.45 (w=0.9); Right wing: X 5.45..9.4 (w=3.95)
    const lx0 = 0.6;
    const lx1 = 9.4;
    const lxCenter = (lx0 + lx1) / 2; // 5.0
    const lw = lx1 - lx0; // 8.8
    const lz0 = -4.4;
    const lz1 = 2.4;
    const lzCenter = (lz0 + lz1) / 2; // -1.0
    const ld = lz1 - lz0; // 6.8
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
      // Floor structural slab
      addArchBox(group, lw + 0.16, 0.14, ld + 0.16, lxCenter, 0.07, lzCenter, {
        fill: 0xf8fafc,
        opacity: 0.72,
        edgeColor: 0x334155,
        renderOrder: 1,
      });

      // Outer translucent walls of this story
      addArchBox(group, lw, floorH - 0.14, ld, lxCenter, floorH / 2 + 0.05, lzCenter, {
        fill: 0xffffff,
        opacity: 0.36,
        edgeColor: 0x25313e,
        renderOrder: 2,
      });

      // Back / Front horizontal divider wall (Z = -1.1)
      addArchBox(group, lw - 0.1, floorH - 0.2, 0.08, lxCenter, floorH / 2, -1.1, {
        fill: 0xf8fafc,
        opacity: 0.42,
        edgeColor: 0x64748b,
        edgeOpacity: 0.65,
        renderOrder: 2,
      });

      // Front Left / Right stairwell walls (X = 4.55 & X = 5.45)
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

      // Authentic U-shaped switchback (\ / \ /) central staircase rising inside the stairwell
      if (roomsSpec.hasStairsUp) {
        addSwitchbackStaircase(group, 5.0, 0.82, 0.14, floorH - 0.14, 2.25, -0.95);
      }

      // Back Rooms (後・樹林)
      if (roomsSpec.backFullCode) {
        // 3F E1 spans ENTIRE back width!
        addWindowOutline(group, 2.4, 1.15, 3.0, 1.45, lz0 - 0.01);
        addWindowOutline(group, 2.4, 1.15, 7.0, 1.45, lz0 - 0.01);
        registerInteractiveRoom(
          group,
          roomsSpec.backFullCode,
          floorKey,
          lw - 0.16,
          floorH - 0.2,
          3.2,
          lxCenter,
          0.12,
          -2.75,
          0.55
        );
      } else {
        // Split back rooms (A1/B1 or C1/D1)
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
            floorKey,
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
            floorKey,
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

      // Front-Left 4-Person Room (A / C / E)
      addWindowOutline(group, 2.8, 1.35, 2.55, 1.45, lz1 + 0.01);
      registerInteractiveRoom(
        group,
        roomsSpec.frontLeftCode,
        floorKey,
        3.85,
        floorH - 0.2,
        3.4,
        2.58,
        0.12,
        0.65,
        0.55
      );

      // Front-Right 4-Person Room (B / D / F)
      addWindowOutline(group, 2.8, 1.35, 7.45, 1.45, lz1 + 0.01);
      registerInteractiveRoom(
        group,
        roomsSpec.frontRightCode,
        floorKey,
        3.85,
        floorH - 0.2,
        3.4,
        7.42,
        0.12,
        0.65,
        0.55
      );

      // Authentic 2F Front-Left Protruding Concrete Frame (signature xinyue.tw facade feature!)
      if (roomsSpec.has2FFrame) {
        const frameDepth = 0.55;
        // Top & bottom horizontal box overhang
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
        // Left & right vertical cheeks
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

      // Authentic right-edge vertical wood-slat louver lines for this floor
      for (let s = 0; s < 4; s++) {
        const sz = lz1 - 0.2 - s * 0.24;
        const slatGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(lx1 + 0.16, 0, sz),
          new THREE.Vector3(lx1 + 0.16, floorH, sz),
        ]);
        group.add(
          new THREE.Line(
            slatGeo,
            new THREE.LineBasicMaterial({ color: 0x9c7a5b, transparent: true, opacity: 0.78 })
          )
        );
      }
    };

    buildMainLodgeFloor(floor1Group, '1F', {
      backLeftCode: 'A1',
      backRightCode: 'B1',
      frontLeftCode: 'A',
      frontRightCode: 'B',
      hasStairsUp: true,
    });
    buildMainLodgeFloor(floor2Group, '2F', {
      backLeftCode: 'C1',
      backRightCode: 'D1',
      frontLeftCode: 'C',
      frontRightCode: 'D',
      hasStairsUp: true,
      has2FFrame: true,
    });
    buildMainLodgeFloor(floor3Group, '3F', {
      backFullCode: 'E1',
      frontLeftCode: 'E',
      frontRightCode: 'F',
      hasStairsUp: false,
    });

    // Authentic Modern Zen Flat Roof + Parapet Wood Slats + Central Stairwell Tower (屋突)
    addArchBox(roofGroup, lw + 0.28, 0.22, ld + 0.28, lxCenter, 0.11, lzCenter, {
      fill: 0xf8fafc,
      opacity: 0.65,
      edgeColor: 0x25313e,
      renderOrder: 3,
    });
    // Parapet front wood slats
    for (let i = 0; i <= 22; i++) {
      const sx = lx0 + (lw * i) / 22;
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(sx, 0.22, lz1 + 0.12),
        new THREE.Vector3(sx, 0.68, lz1 + 0.12),
      ]);
      roofGroup.add(
        new THREE.Line(
          g,
          new THREE.LineBasicMaterial({ color: 0x9c7a5b, transparent: true, opacity: 0.78 })
        )
      );
    }
    roofGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(lx0, 0.68, lz1 + 0.12),
          new THREE.Vector3(lx1, 0.68, lz1 + 0.12),
        ]),
        new THREE.LineBasicMaterial({ color: 0x25313e })
      )
    );
    // Central rooftop stairwell penthouse tower (屋突)
    addArchBox(roofGroup, 2.2, 1.75, 2.4, lxCenter, 0.22 + 0.875, lzCenter - 0.3, {
      fill: 0xf1f5f9,
      opacity: 0.62,
      edgeColor: 0x25313e,
      renderOrder: 4,
    });

    /* ==================== 7. 餐廳（早餐區）— FURTHER OUT ON RIGHT HILLSIDE ==================== */
    const diningGroup = new THREE.Group();
    diningGroup.position.set(18.8, 4.0, -2.0);
    diningGroup.rotation.y = -0.14;
    scene.add(diningGroup);
    // Hillside plinth under dining hall
    addArchBox(diningGroup, 5.6, 1.0, 4.4, 0, -0.5, 0, {
      fill: 0xf8fafc,
      opacity: 0.65,
      edgeColor: 0x94a3b8,
      renderOrder: 1,
    });
    addArchBox(diningGroup, 5.2, 2.35, 3.8, 0, 1.18, 0, {
      fill: 0xffffff,
      opacity: 0.42,
      edgeColor: 0x475569,
      renderOrder: 2,
    });
    addPitchedRoof(diningGroup, 5.7, 4.3, 0.95, 0, 2.35, 0, 0xf1f5f9, 0x475569);
    // Row of panoramic dining windows facing the mountain valley
    for (const wx of [-1.6, 0, 1.6]) {
      addWindowOutline(diningGroup, 1.25, 1.15, wx, 1.25, 1.91);
    }

    /* ==================== 7B. 烤肉區（帳棚休憩區）— IN FRONT & BELOW 餐廳 ==================== */
    const bbqGroup = new THREE.Group();
    bbqGroup.position.set(18.2, 0.0, 4.5);
    scene.add(bbqGroup);
    // Flat minimalist BBQ terrace slab at lower level (Y = 0..0.95)
    addArchBox(bbqGroup, 6.2, 0.95, 4.2, 0, 0.475, 0, {
      fill: 0xf8fafc,
      opacity: 0.65,
      edgeColor: 0x94a3b8,
      renderOrder: 1,
    });
    // Two minimalist architectural canopy tent wireframes + picnic tables inside
    for (const bx of [-1.55, 1.55]) {
      // 4 slender canopy posts
      for (const px of [-1.1, 1.1]) {
        for (const pz of [-1.1, 1.1]) {
          bbqGroup.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(bx + px, 0.95, pz),
                new THREE.Vector3(bx + px, 2.55, pz),
              ]),
              new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.75 })
            )
          );
        }
      }
      // Minimalist pyramid tent canopy roof
      const canopyGeo = new THREE.ConeGeometry(1.7, 0.85, 4);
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
      canopyMesh.position.set(bx, 2.98, 0);
      canopyMesh.renderOrder = 4;
      canopyMesh.add(
        new THREE.LineSegments(
          new THREE.EdgesGeometry(canopyGeo),
          new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.82 })
        )
      );
      bbqGroup.add(canopyMesh);
      // Picnic / BBQ table under canopy
      addArchBox(bbqGroup, 1.35, 0.48, 0.78, bx, 1.2, 0, {
        fill: 0xffffff,
        opacity: 0.58,
        edgeColor: 0x94a3b8,
        renderOrder: 3,
      });
    }

    /* ==================== 8. LANDMARK CALLOUT ANCHORS ==================== */
    const landmarks: LandmarkEntry[] = [];
    const addLandmarkAnchor = (
      id: string,
      label: string,
      x: number,
      y: number,
      z: number
    ) => {
      const a = new THREE.Object3D();
      a.position.set(x, y, z);
      scene.add(a);
      landmarks.push({ id, label, anchorObj: a });
    };
    addLandmarkAnchor('parking', '停車場 P', -14.7, 3.6, -0.5);
    addLandmarkAnchor('deck', '大觀景平台', 0.45, 4.15, 6.2);
    addLandmarkAnchor('dining', '餐廳（早餐區）', 18.8, 7.6, -2.0);
    addLandmarkAnchor('bbq', '烤肉區', 18.2, 3.85, 4.5);
    addLandmarkAnchor('lodge', '侑德心悅（本館）', lxCenter, 13.4, lzCenter);

    /* ==================== 9. STATUS COLOR SYNC & CAMERA PRESETS ==================== */
    const updateRoomColors = () => {
      const { byCode: codeMap, stayMap: sm, blockMap: bm, resolveBarColorClass: resolveCls } =
        callbacksRef.current;
      const hoveredId = hoveredRoomIdRef.current;

      roomEntries.forEach((entry, code) => {
        const room = codeMap.get(code);
        if (!room) return;
        const staying = sm.get(room.id);
        const activeBlock = bm.get(room.id);
        const isHovered = hoveredId === room.id;

        let style = VACANT_STYLE;
        if (!staying && activeBlock) {
          style = BLOCKED_STYLE;
        } else if (staying) {
          const cls = resolveCls(staying);
          style = BAR_PALETTE[cls] ?? BAR_PALETTE['bar-blue'];
        }

        if (isHovered) {
          entry.floorMat.color.setHex(style.isOccupied ? style.hex : 0x00b8a9);
          entry.floorMat.opacity = style.isOccupied ? 0.92 : 0.42;
          entry.volumeMat.color.setHex(0x00b8a9);
          entry.volumeMat.opacity = 0.22;
        } else {
          entry.floorMat.color.setHex(style.hex);
          entry.floorMat.opacity = style.opacity;
          entry.volumeMat.color.setHex(style.isOccupied ? style.hex : 0xffffff);
          entry.volumeMat.opacity = style.isOccupied ? 0.14 : 0.03;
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

    const applyPreset = (presetId: CameraPresetId) => {
      const p = CAMERA_PRESETS[presetId];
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
      applyPreset,
      updateRoomColors,
    };
    updateRoomColors();

    /* ==================== 10. POINTER RAYCASTING (ORBIT VS CLICK) ==================== */
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos: { x: number; y: number } | null = null;

    const getRaycastHitRoom = (clientX: number, clientY: number): Room | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const mode = floorModeRef.current;
      const activeMeshes = hitMeshes.filter((m) => {
        const fk = m.userData.floorKey as string;
        if (mode === '1F' && (fk === '2F' || fk === '3F')) return false;
        if (mode === '2F' && fk === '3F') return false;
        return true;
      });

      const hits = raycaster.intersectObjects(activeMeshes, false);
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
      if (dist > 6) return; // User was orbiting/panning, not clicking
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

      // Smooth camera preset transition
      if (camAnim) {
        camAnim.progress = Math.min(1, camAnim.progress + 0.055);
        const ease = 1 - Math.pow(1 - camAnim.progress, 3);
        camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
        controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, ease);
        if (camAnim.progress >= 1) {
          camAnim = null;
        }
      }

      // Smooth floor explode / single-floor slice animation
      const mode = floorModeRef.current;
      const explodeGap = mode === 'exploded' ? 2.35 : 0;
      const targetY2 = baseY2 + explodeGap;
      const targetY3 = baseY3 + explodeGap * 2;
      const targetYRoof = baseYRoof + explodeGap * 2.65;

      floor2Group.position.y += (targetY2 - floor2Group.position.y) * 0.14;
      floor3Group.position.y += (targetY3 - floor3Group.position.y) * 0.14;
      roofGroup.position.y += (targetYRoof - roofGroup.position.y) * 0.14;

      floor1Group.visible = true;
      floor2Group.visible = mode !== '1F';
      floor3Group.visible = mode !== '1F' && mode !== '2F';
      roofGroup.visible = mode === 'assembled' || mode === 'exploded';

      controls.update();
      renderer.render(scene, camera);

      // Project 3D room anchors to crisp 2D HTML callout positions
      const cwPx = container.clientWidth;
      const chPx = container.clientHeight;

      roomEntries.forEach((entry, code) => {
        const el = labelRefs.current.get(code);
        if (!el) return;
        const hiddenByFloor =
          (mode === '1F' && (entry.floorKey === '2F' || entry.floorKey === '3F')) ||
          (mode === '2F' && entry.floorKey === '3F');

        if (hiddenByFloor) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }

        entry.anchorObj.getWorldPosition(projVec);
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

      // Project landmark anchors
      landmarks.forEach((lm) => {
        const el = landmarkRefs.current.get(lm.id);
        if (!el) return;
        lm.anchorObj.getWorldPosition(projVec);
        projVec.project(camera);
        if (projVec.z > 1) {
          el.style.opacity = '0';
          return;
        }
        const sx = (projVec.x * 0.5 + 0.5) * cwPx;
        const sy = (-projVec.y * 0.5 + 0.5) * chPx;
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
        el.style.opacity = '1';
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

  /* Re-sync 3D room colors whenever bookings/blocks/hover/color-mode changes */
  useEffect(() => {
    sceneApiRef.current?.updateRoomColors();
  }, [rooms, stayMap, blockMap, hoveredRoomId, resolveBarColorClass]);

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
      {/* Top 3D Control Toolbar + Live Hover Readout */}
      <div className="campus3d-controls-bar">
        <div className="campus3d-control-group" role="tablist" aria-label="本館樓層透視">
          <span className="campus3d-ctrl-label">
            <Layers size={13} />
            樓層
          </span>
          {(
            [
              { id: 'assembled', label: '全棟透視' },
              { id: 'exploded', label: '爆炸展開' },
              { id: '3F', label: '3F' },
              { id: '2F', label: '2F' },
              { id: '1F', label: '1F' },
            ] as Array<{ id: FloorViewMode; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={floorMode === opt.id}
              className={`campus3d-ctrl-btn ${floorMode === opt.id ? 'is-active' : ''}`}
              onClick={() => setFloorMode(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="campus3d-control-group" aria-label="3D 視角切換">
          <span className="campus3d-ctrl-label">
            <Eye size={13} />
            視角
          </span>
          {(
            [
              { id: 'overview', label: '全區鳥瞰' },
              { id: 'front', label: '正面' },
              { id: 'lodge', label: '本館' },
              { id: 'cabins', label: '木屋區' },
            ] as Array<{ id: CameraPresetId; label: string }>
          ).map((cam) => (
            <button
              key={cam.id}
              type="button"
              className="campus3d-ctrl-btn"
              onClick={() => sceneApiRef.current?.applyPreset(cam.id)}
            >
              {cam.label}
            </button>
          ))}
          <button
            type="button"
            className={`campus3d-ctrl-btn ${showLabels ? 'is-active-subtle' : ''}`}
            title="切換顯示房號標籤"
            onClick={() => setShowLabels((v) => !v)}
          >
            <Tag size={12} />
            標籤
          </button>
          <button
            type="button"
            className="campus3d-ctrl-btn"
            title="重置視角與樓層"
            onClick={() => {
              setFloorMode('assembled');
              sceneApiRef.current?.applyPreset('overview');
            }}
          >
            <RotateCcw size={12} />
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
              滑鼠左鍵拖曳可 360° 旋轉、滾輪縮放、右鍵平移；點擊房間可直接訂房或檢視明細
            </span>
          </div>
        )}
      </div>

      {/* Full-Width Interactive WebGL 3D Canvas + Projected Architectural Callouts */}
      <div className="campus3d-webgl-stage">
        <div ref={mountRef} className="campus3d-canvas-host" />

        {/* Projected 3D->2D Crisp Architectural Callout Pins */}
        <div
          className={`campus3d-overlay ${showLabels ? '' : 'is-hidden'}`}
          aria-hidden={!showLabels}
        >
          {/* Landmark Labels */}
          {[
            { id: 'parking', label: '停車場 P' },
            { id: 'deck', label: '大觀景平台' },
            { id: 'dining', label: '餐廳（早餐區）' },
            { id: 'bbq', label: '烤肉區' },
            { id: 'lodge', label: '侑德心悅（本館）' },
          ].map((lm) => (
            <div
              key={lm.id}
              ref={(el) => {
                if (el) landmarkRefs.current.set(lm.id, el);
                else landmarkRefs.current.delete(lm.id);
              }}
              className={`campus3d-landmark-tag ${
                lm.id === 'lodge' ? 'is-hero' : ''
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
