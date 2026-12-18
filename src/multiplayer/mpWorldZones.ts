import type { ZoneDefinition, ZoneObstacleRect } from '../types/multiplayer';
import type { WorldLocation } from '../types/worldMap';
import {
  getConnectionsForLocation,
  getLocationById,
  isTravelableLocation,
  WORLD_LOCATIONS,
} from '../world/worldCatalog';

export const ZONE_BOUNDS = Object.freeze({ width: 800, height: 520 });
export const DEFAULT_ZONE_CAPACITY = 12;

function buildObstaclesForPreset(preset: WorldLocation['visualPreset']): ZoneObstacleRect[] {
  switch (preset) {
    case 'courtyard':
      return [
        { id: 'obs_fountain', label: 'Đài Phun Nước Nguyệt Quang', x: 340, y: 210, width: 120, height: 90 },
      ];
    case 'library':
      return [
        { id: 'obs_shelf_1', label: 'Kệ Sách Cổ Ngữ Tây', x: 180, y: 120, width: 90, height: 180 },
        { id: 'obs_shelf_2', label: 'Kệ Sách Cổ Ngữ Đông', x: 520, y: 120, width: 90, height: 180 },
      ];
    case 'academy_hall':
      return [
        { id: 'obs_high_table', label: 'Bàn Giáo Sư', x: 250, y: 60, width: 300, height: 65 },
      ];
    case 'town_street':
      return [
        { id: 'obs_clock_pillar', label: 'Tháp Đồng Hồ Đá', x: 355, y: 215, width: 90, height: 90 },
      ];
    case 'forest':
      return [
        { id: 'obs_ancient_oak', label: 'Cổ Thụ Ngàn Năm', x: 310, y: 180, width: 140, height: 110 },
      ];
    case 'lake':
      return [
        { id: 'obs_water_edge', label: 'Mặt Hồ Sâu', x: 460, y: 120, width: 290, height: 280 },
      ];
    default:
      return [
        { id: 'obs_center_pillar', label: 'Trụ Đá Ma Thuật', x: 365, y: 225, width: 70, height: 65 },
      ];
  }
}

const CANON_NPC_MAP: Record<string, string[]> = {
  loc_acad_gate: ['Người gác cổng Hagrid', 'Giáo sư McGonagall'],
  loc_acad_courtyard: ['Harry Potter', 'Hermione Granger', 'Ron Weasley'],
  loc_acad_great_hall: ['Hiệu trưởng Dumbledore', 'Giáo sư McGonagall', 'Minh Nhật'],
  loc_acad_library: ['Hermione Granger', 'Luna Lovegood', 'Bà Pince'],
  loc_acad_training_yard: ['Harry Potter', 'Draco Malfoy', 'Cedric Diggory'],
  loc_acad_classrooms: ['Giáo sư Flitwick', 'Giáo sư Snape'],
  loc_acad_greenhouse: ['Giáo sư Sprout', 'Neville Longbottom'],
  loc_town_square: ['Kaelen Thorne', 'Cụ Ollivander'],
  loc_town_tavern: ['Bà Rosmerta', 'Bà Lan Hương'],
  loc_town_magic_shop: ['Cụ Ollivander'],
  loc_nat_forest_edge: ['Rubeus Hagrid', 'Luna Lovegood', 'Trần Huyền Trang'],
  loc_nat_lake: ['Luna Lovegood', 'Minh Nhật'],
};

const ZONE_MAP = new Map<string, ZoneDefinition>();

for (const loc of WORLD_LOCATIONS) {
  if (!isTravelableLocation(loc)) {
    continue;
  }
  const zoneId = `zone_${loc.locationId}`;
  ZONE_MAP.set(loc.locationId, {
    zoneId,
    locationId: loc.locationId,
    name: loc.name,
    regionId: loc.regionId,
    maxCapacity: DEFAULT_ZONE_CAPACITY,
    supportsMultiplayer: loc.supportsMultiplayerPresence || !loc.isSecret,
    isSecret: loc.isSecret,
    bounds: { ...ZONE_BOUNDS },
    spawnPoint: { x: 140, y: 260 },
    obstacles: buildObstaclesForPreset(loc.visualPreset),
    canonNpcHighlights: CANON_NPC_MAP[loc.locationId] ?? loc.npcSlots.map((s) => s.roleTitle),
  });
}

export function getZoneDefinitionByLocationId(locationId: string): ZoneDefinition | null {
  return ZONE_MAP.get(locationId) ?? null;
}

export function getAllZoneDefinitions(): ZoneDefinition[] {
  return Array.from(ZONE_MAP.values());
}

export function pointCollidesWithObstacle(
  x: number,
  y: number,
  obstacles: ZoneObstacleRect[],
  padding = 14
): ZoneObstacleRect | null {
  for (const obs of obstacles) {
    if (
      x >= obs.x - padding &&
      x <= obs.x + obs.width + padding &&
      y >= obs.y - padding &&
      y <= obs.y + obs.height + padding
    ) {
      return obs;
    }
  }
  return null;
}

export function clampCoordinateToZone(
  x: number,
  y: number,
  bounds: { width: number; height: number } = ZONE_BOUNDS
): { x: number; y: number } {
  return {
    x: Math.max(24, Math.min(bounds.width - 24, Math.round(x))),
    y: Math.max(24, Math.min(bounds.height - 24, Math.round(y))),
  };
}

/**
 * Xác thực tuyến đường di chuyển trên đồ thị thế giới từ Prompt 05 (worldCatalog.ts).
 * Không cho phép nhảy tắt sang địa điểm bí mật/không kết nối hợp lệ.
 */
export function validateWorldGraphRoute(
  fromLocationId: string,
  toLocationId: string,
  allowAdjacentOnly = false
): { valid: boolean; hopCount: number; path: string[]; reason?: string } {
  const fromLoc = getLocationById(fromLocationId);
  const toLoc = getLocationById(toLocationId);
  if (!fromLoc || !toLoc || !isTravelableLocation(fromLoc) || !isTravelableLocation(toLoc)) {
    return { valid: false, hopCount: 0, path: [], reason: 'Địa điểm không hợp lệ trên bản đồ thế giới.' };
  }
  if (toLoc.isSecret && toLoc.hiddenOnDefaultMap) {
    return {
      valid: false,
      hopCount: 0,
      path: [],
      reason: 'Không thể dịch chuyển thẳng tới mật thất ẩn chưa mở khóa qua kênh công cộng.',
    };
  }
  if (fromLocationId === toLocationId) {
    return { valid: true, hopCount: 0, path: [fromLocationId] };
  }

  // BFS ngắn nhất theo đồ thị WORLD_EDGES của Prompt 05
  const queue: Array<{ id: string; path: string[] }> = [{ id: fromLocationId, path: [fromLocationId] }];
  const visited = new Set<string>([fromLocationId]);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const edges = getConnectionsForLocation(curr.id);
    for (const edge of edges) {
      const nextId = edge.fromId === curr.id ? edge.toId : edge.fromId;
      if (visited.has(nextId)) continue;
      const nextLoc = getLocationById(nextId);
      if (!nextLoc || !isTravelableLocation(nextLoc)) continue;
      if (nextLoc.hiddenOnDefaultMap && nextLoc.isSecret) continue;

      const nextPath = [...curr.path, nextId];
      if (nextId === toLocationId) {
        if (allowAdjacentOnly && nextPath.length - 1 > 1) {
          return {
            valid: false,
            hopCount: nextPath.length - 1,
            path: nextPath,
            reason: 'Chỉ được phép di chuyển tới địa điểm liền kề.',
          };
        }
        return { valid: true, hopCount: nextPath.length - 1, path: nextPath };
      }
      visited.add(nextId);
      queue.push({ id: nextId, path: nextPath });
    }
  }

  return {
    valid: false,
    hopCount: 0,
    path: [],
    reason: 'Không tồn tại tuyến đường hợp lệ tới khu vực này trên bản đồ.',
  };
}
