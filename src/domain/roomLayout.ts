import { BUILDING_LABELS } from '../constants/labels';
import type { BuildingZone, Room } from '../types/domain';

export interface BuildingRoomGroup {
  building: BuildingZone;
  title: string;
  items: Room[];
}

/**
 * Dynamically groups rooms by building zone while preserving their configured order.
 * Zero hardcoded room codes or floor counts — scales cleanly from 5 to 100+ rooms.
 */
export function groupRoomsByBuilding(rooms: Room[]): BuildingRoomGroup[] {
  const xinyue = rooms.filter((r) => r.building === 'xinyue');
  const youde = rooms.filter((r) => r.building === 'youde');
  const groups: BuildingRoomGroup[] = [];

  if (xinyue.length > 0) {
    groups.push({
      building: 'xinyue',
      title: BUILDING_LABELS.xinyue,
      items: xinyue,
    });
  }

  if (youde.length > 0) {
    groups.push({
      building: 'youde',
      title: BUILDING_LABELS.youde,
      items: youde,
    });
  }

  return groups;
}
