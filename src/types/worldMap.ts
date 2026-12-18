import type { BaseAttributeKey } from './progression';

export type LocationType =
  | 'world_region'
  | 'area'
  | 'building'
  | 'floor'
  | 'room'
  | 'outdoor_location'
  | 'secret_location';

export type RegionId = 'reg_academy' | 'reg_town' | 'reg_nature' | 'reg_secrets';

export type ConnectionKind =
  | 'corridor'
  | 'stairs'
  | 'door'
  | 'road'
  | 'trail'
  | 'secret_passage'
  | 'gate';

export type DayPhase =
  | 'Bình minh'
  | 'Buổi sáng'
  | 'Buổi trưa'
  | 'Buổi chiều'
  | 'Hoàng hôn'
  | 'Ban đêm';

export type WorldSeason = 'Xuân' | 'Hạ' | 'Thu' | 'Đông';

export type WeatherType =
  | 'Trời nắng'
  | 'Nhiều mây'
  | 'Mưa'
  | 'Mưa lớn'
  | 'Sương mù'
  | 'Tuyết'
  | 'Gió mạnh'
  | 'Mưa sao ma thuật';

export interface Coordinates2D {
  x: number;
  y: number;
}

export interface AccessCondition {
  minOverallLevel?: number;
  requiredAttributes?: Partial<Record<BaseAttributeKey, number>>;
  requiredSkillId?: { skillId: string; minLevel: number };
  requiresDiscovery?: boolean;
  lockedUntilStoryFlag?: boolean;
  allowedDayPhases?: DayPhase[];
  note: string;
}

export interface OperatingHours {
  openHour: number;
  closeHour: number;
  closedNote: string;
}

export interface NPCAnchorSlot {
  slotId: string;
  roleTitle: string;
  preferredDayPhases: DayPhase[];
}

export interface WorldRegion {
  regionId: RegionId;
  name: string;
  subtitle: string;
  description: string;
  worldMapBounds: { x: number; y: number; width: number; height: number };
  accentColor: string;
  defaultEntryLocationId: string;
}

export interface WorldLocation {
  locationId: string;
  name: string;
  description: string;
  type: LocationType;
  regionId: RegionId;
  parentId: string | null;
  floorNumber?: number;
  /** Tọa độ trên bản đồ thế giới tổng thể (0..1000 x 0..640) */
  worldCoordinates: Coordinates2D;
  /** Tọa độ trên bản đồ chi tiết khu vực/tầng (0..800 x 0..520) */
  detailCoordinates: Coordinates2D;
  visualPreset:
    | 'academy_hall'
    | 'library'
    | 'classroom'
    | 'courtyard'
    | 'tower'
    | 'greenhouse'
    | 'dormitory'
    | 'locked_vault'
    | 'town_street'
    | 'shop'
    | 'tavern'
    | 'forest'
    | 'lake'
    | 'mountain'
    | 'ruins'
    | 'secret_chamber';
  unlockedByDefault: boolean;
  isSecret: boolean;
  hiddenOnDefaultMap: boolean;
  accessConditions?: AccessCondition;
  operatingHours?: OperatingHours;
  futureActivities: string[];
  npcSlots: NPCAnchorSlot[];
  supportsMultiplayerPresence: boolean;
}

export interface LocationConnection {
  edgeId: string;
  fromId: string;
  toId: string;
  kind: ConnectionKind;
  distanceMeters: number;
  baseTravelSeconds: number;
  bidirectional: boolean;
  lockedByDefault?: boolean;
  weatherAffected: boolean;
  conditionNote?: string;
}

export interface WorldClockState {
  schemaVersion: number;
  anchorRealMs: number;
  anchorGameMinutes: number;
  /** Số phút trong game trôi qua ứng với 1 giây thực tế */
  gameMinutesPerRealSecond: number;
  paused: boolean;
}

export interface WorldTimeSnapshot {
  calendarName: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  season: WorldSeason;
  dayPhase: DayPhase;
  totalGameMinutes: number;
  formattedTime: string;
  formattedDate: string;
}

export interface LocationEnvironmentState {
  locationId: string;
  lighting: string;
  weather: WeatherType;
  crowdLevel: 'Vắng lặng' | 'Thưa thớt' | 'Nhộn nhịp' | 'Đông đúc';
  activityStatus: string;
  isOpen: boolean;
  activeEvents: string[];
  travelTimeMultiplier: number;
}

export interface RouteStep {
  fromId: string;
  toId: string;
  edgeId: string;
  kind: ConnectionKind;
  distanceMeters: number;
  estimatedSeconds: number;
}

export interface ComputedRoute {
  reachable: boolean;
  reason?: string;
  originId: string;
  destinationId: string;
  steps: RouteStep[];
  intermediateLocationIds: string[];
  totalDistanceMeters: number;
  totalEstimatedSeconds: number;
  status: 'ready' | 'blocked_locked' | 'blocked_no_path' | 'blocked_condition';
}

export interface ActiveTravelPlan {
  travelId: string;
  originId: string;
  destinationId: string;
  routeSteps: RouteStep[];
  intermediateLocationIds: string[];
  startedAtMs: number;
  expectedArrivalMs: number;
  totalDurationMs: number;
  status: 'in_progress' | 'completed' | 'cancelled';
}

export interface ExplorationMilestone {
  milestoneId: string;
  locationId: string;
  title: string;
  achievedAt: string;
}

export interface CharacterExplorationState {
  schemaVersion: number;
  characterId: string;
  ownerPlayerId: string;
  currentLocationId: string;
  knownLocationIds: string[];
  visitedLocationIds: string[];
  exploredLocationIds: string[];
  discoveredSecretIds: string[];
  unlockedLocationIds: string[];
  milestones: ExplorationMilestone[];
  activeTravel: ActiveTravelPlan | null;
  updatedAt: string;
}

export interface PersistedWorldRuntimeState {
  schemaVersion: number;
  clock: WorldClockState;
  weatherOverridesByRegion: Partial<Record<RegionId, WeatherType>>;
  updatedAt: string;
}

export type WorldEntityKind = 'player' | 'npc' | 'world_object';

export interface WorldEntityPresence {
  entityId: string;
  kind: WorldEntityKind;
  displayName: string;
  locationId: string;
  regionId: RegionId;
  activityNote: string;
  updatedAt: string;
}

export interface MultiplayerWorldAdapter {
  readonly mode: 'local_single_client_ready' | 'remote_synced';
  getClockSourceLabel(): string;
  listEntitiesAtLocation(locationId: string): WorldEntityPresence[];
  broadcastPlayerMove(presence: WorldEntityPresence): Promise<void>;
}
