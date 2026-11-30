import type { Room } from '../types/domain';

export const XINYUE_FLOOR_LAYOUT: ReadonlyArray<{
  floor: string;
  codes: readonly string[];
}> = [
  { floor: '3F', codes: ['E', 'E1', 'F'] },
  { floor: '2F', codes: ['C', 'C1', 'D', 'D1'] },
  { floor: '1F', codes: ['A', 'A1', 'B', 'B1'] },
];

export const YOUDE_ROOM_ORDER = [
  '獨棟別墅',
  '獨棟木屋',
  '景觀四人兩房木屋',
  '景觀4人木屋',
] as const;

export function getShortRoomLabel(room: Room): string {
  if (room.code === '景觀四人兩房木屋') return '景觀四人兩房';
  return room.code;
}

export function groupRoomsBySwissLayout(rooms: Room[]) {
  const byCode = new Map(rooms.map((r) => [r.code, r]));
  const placedIds = new Set<string>();

  const takeRoom = (code: string): Room | undefined => {
    const found = byCode.get(code);
    if (found) placedIds.add(found.id);
    return found;
  };

  const xinyueRows = XINYUE_FLOOR_LAYOUT.map((row) => ({
    floor: row.floor,
    items: row.codes.map(takeRoom).filter((r): r is Room => Boolean(r)),
  })).filter((row) => row.items.length > 0);

  const youdePrimary = YOUDE_ROOM_ORDER.map(takeRoom).filter((r): r is Room =>
    Boolean(r)
  );

  const extraXinyue = rooms.filter(
    (r) => r.building === 'xinyue' && !placedIds.has(r.id)
  );
  const extraYoude = rooms.filter(
    (r) => r.building === 'youde' && !placedIds.has(r.id)
  );

  return {
    xinyueRows,
    extraXinyue,
    allYoude: [...youdePrimary, ...extraYoude],
  };
}
