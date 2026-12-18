import type { RegionId, WeatherType, WorldSeason, DayPhase } from './worldMap';

export const LIVING_WORLD_SCHEMA_VERSION = 1;

// ============================================================================
// 1. ENVIRONMENTAL, LOCATION & INSTITUTIONAL STATE (§3, §10)
// ============================================================================

export interface EnvironmentalWorldState {
  season: WorldSeason;
  dayPhase: DayPhase;
  weatherByRegion: Record<RegionId, WeatherType>;
  temperatureCByRegion: Record<RegionId, number>;
  ambientPhenomena: string[];
  updatedAtGameMinutes: number;
}

export type LocationSafetyLevel = 'safe' | 'guarded' | 'tense' | 'hazardous';
export type LocationActivityLevel = 'quiet' | 'normal' | 'bustling' | 'restricted';

export interface LocationChangeRecord {
  changeId: string;
  locationId: string;
  previousSafety: LocationSafetyLevel;
  newSafety: LocationSafetyLevel;
  previousActivity: LocationActivityLevel;
  newActivity: LocationActivityLevel;
  previousOpenOverride: boolean | null;
  newOpenOverride: boolean | null;
  triggerEventId: string;
  reason: string;
  gameMinutes: number;
  timestamp: string;
  visibilityScope: 'personal' | 'shared';
}

export interface LivingLocationState {
  locationId: string;
  locationName: string;
  safetyLevel: LocationSafetyLevel;
  activityLevel: LocationActivityLevel;
  /** null = theo giờ mở cửa mặc định Prompt 05; false = tạm thời đóng cửa; true = mở đặc biệt */
  isOpenOverride: boolean | null;
  closedOverrideReason: string | null;
  discoveredByPlayer: boolean;
  permanentChanges: string[];
  recentEvents: string[];
  seasonalNote: string;
  lastChangedAtGameMinutes: number;
  lastTriggerEventId: string | null;
  history: LocationChangeRecord[];
}

export type AcademyOperationalStatus =
  | 'open'
  | 'heightened_security'
  | 'festival_week'
  | 'restricted_curfew';

export interface InstitutionalState {
  academyStatus: AcademyOperationalStatus;
  activeRegulations: string[];
  leadershipNotes: Record<string, string>;
  recentInstitutionalChanges: Array<{
    changeId: string;
    summary: string;
    triggerEventId: string;
    gameMinutes: number;
  }>;
}

// ============================================================================
// 2. GROUPS & FACTIONS EVOLUTION SYSTEM (§7)
// ============================================================================

export type GroupCategory =
  | 'friend_circle'
  | 'club'
  | 'study_group'
  | 'research_circle'
  | 'rival_faction'
  | 'institution_council'
  | 'town_guild';

export type GroupStatus =
  | 'growing'
  | 'stable'
  | 'strained'
  | 'allied'
  | 'splintered'
  | 'disbanded';

export type GroupRelationStanding = 'allied' | 'friendly' | 'neutral' | 'tense' | 'hostile';

export interface GroupActivityLog {
  logId: string;
  gameMinutes: number;
  timestamp: string;
  summary: string;
  triggerEventId: string;
  statusAfter: GroupStatus;
}

export interface LivingGroupRecord {
  groupId: string;
  name: string;
  category: GroupCategory;
  goal: string;
  memberNpcIds: string[];
  leaderNpcId: string | null;
  resources: number; // 0..100
  influence: number; // 0..100
  relationsByGroupId: Record<string, GroupRelationStanding>;
  status: GroupStatus;
  activityHistory: GroupActivityLog[];
  updatedAtGameMinutes: number;
}

// ============================================================================
// 3. SCOPED REPUTATION & RUMOR PROPAGATION (§8, §9)
// ============================================================================

export type ReputationScopeKey =
  | 'academy'
  | 'friend_circle'
  | 'town_community'
  | 'organizations'
  | 'academic_deeds'
  | 'courage_deeds'
  | 'secrecy_deeds';

export interface ScopedReputationState {
  scopes: Record<ReputationScopeKey, number>; // -100..100
  byNpcId: Record<string, number>;
  history: Array<{
    entryId: string;
    scope: ReputationScopeKey | string;
    delta: number;
    sourceEventId: string;
    reason: string;
    witnessedByNpcIds: string[];
    gameMinutes: number;
    timestamp: string;
  }>;
}

export type RumorTruthStatus = 'true' | 'distorted' | 'false' | 'unverified';
export type RumorVerificationState = 'unverified' | 'verified' | 'debunked';

export interface LivingRumorRecord {
  infoId: string;
  content: string;
  originalFact: string;
  sourceEventId: string;
  originEntityId: string;
  originEntityName: string;
  truthStatus: RumorTruthStatus;
  verificationState: RumorVerificationState;
  credibility: number; // 0..100
  prominence: number; // 1..100
  knownByNpcIds: string[];
  believedByNpcIds: string[];
  doubtedByNpcIds: string[];
  relayedByNpcIds: string[];
  lastRelayedAtGameMinutes: number;
  createdAtGameMinutes: number;
  locationId: string;
  visibilityScope: 'personal' | 'shared';
}

// ============================================================================
// 4. WORLD CHRONICLE & CHANGE PROVENANCE (§12, §13)
// ============================================================================

export type ChronicleScope = 'personal' | 'npc' | 'shared' | 'world';

export interface WorldChronicleEntry {
  chronicleId: string;
  scope: ChronicleScope;
  eventId: string;
  gameMinutes: number;
  timestamp: string;
  locationId: string;
  involvedEntityIds: string[];
  summary: string;
  impactSummary: string;
  verificationState: RumorVerificationState;
  visibilityScope: 'public' | 'owner_only';
}

export type ProvenanceTargetType =
  | 'world_env'
  | 'location'
  | 'social_group'
  | 'institution'
  | 'npc_evolution'
  | 'reputation'
  | 'event_chain';

export type ChangeOriginKind =
  | 'simulation'
  | 'player_action'
  | 'npc_autonomous'
  | 'system_balance';

export interface ChangeProvenanceRecord {
  provenanceId: string;
  targetType: ProvenanceTargetType;
  targetId: string;
  fieldOrAspect: string;
  previousValue: string;
  newValue: string;
  cause: string;
  triggerEventId: string;
  involvedEntityIds: string[];
  scope: 'personal' | 'shared';
  gameMinutes: number;
  timestamp: string;
  reversible: boolean;
  changeOrigin: ChangeOriginKind;
}

// ============================================================================
// 5. NPC EVOLUTION HISTORY, CHECKPOINT & STORES (§5, §6, §15, §18, §19)
// ============================================================================

export interface NPCEvolutionLogEntry {
  evolutionId: string;
  npcId: string;
  npcName: string;
  kind: 'goal_shift' | 'skill_growth' | 'habit_shift' | 'social_bond' | 'perspective_shift';
  previousState: string;
  newState: string;
  cause: string;
  triggerEventId: string;
  gameMinutes: number;
  timestamp: string;
}

export interface SimulationCheckpoint {
  lastSimulatedGameMinutes: number;
  lastBatchId: string | null;
  status: 'idle' | 'in_progress' | 'completed' | 'recovered';
  inProgressBatchKey: string | null;
  processedBatchKeys: string[];
  deadLetterBatches: Array<{
    batchKey: string;
    error: string;
    failedAt: string;
  }>;
  lastRunLatencyMs: number;
  totalBatchesProcessed: number;
}

export interface WorldNewsItem {
  newsId: string;
  title: string;
  body: string;
  aiNarration: string | null;
  usedAI: boolean;
  scope: 'personal' | 'shared';
  category: 'environment' | 'location' | 'social' | 'institution' | 'chronicle';
  gameMinutes: number;
  timestamp: string;
}

export interface PersonalLivingWorldStore {
  schemaVersion: number;
  characterId: string;
  ownerPlayerId: string;
  checkpoint: SimulationCheckpoint;
  environment: EnvironmentalWorldState;
  locationsById: Record<string, LivingLocationState>;
  institutional: InstitutionalState;
  groupsById: Record<string, LivingGroupRecord>;
  reputation: ScopedReputationState;
  rumorsById: Record<string, LivingRumorRecord>;
  npcEvolutionHistory: NPCEvolutionLogEntry[];
  chronicle: WorldChronicleEntry[];
  provenance: ChangeProvenanceRecord[];
  newsFeed: WorldNewsItem[];
  personalLegacyNotes: string[];
  executedEventChainKeys: string[];
  processedActionIds: string[];
  updatedAt: string;
}

export interface SharedLivingWorldStore {
  schemaVersion: number;
  version: number; // Optimistic locking cho multi-client
  checkpoint: SimulationCheckpoint;
  environment: EnvironmentalWorldState;
  locationsById: Record<string, LivingLocationState>;
  institutional: InstitutionalState;
  groupsById: Record<string, LivingGroupRecord>;
  sharedRumorsById: Record<string, LivingRumorRecord>;
  chronicle: WorldChronicleEntry[];
  provenance: ChangeProvenanceRecord[];
  sharedNewsFeed: WorldNewsItem[];
  processedActionIds: string[];
  updatedAt: string;
}

export interface PublicLivingWorldView {
  characterId: string;
  characterName: string;
  checkpoint: SimulationCheckpoint;
  environment: EnvironmentalWorldState;
  institutional: InstitutionalState;
  locations: LivingLocationState[];
  groups: LivingGroupRecord[];
  reputation: ScopedReputationState;
  visibleRumors: LivingRumorRecord[];
  npcEvolutionHistory: NPCEvolutionLogEntry[];
  chroniclePage: WorldChronicleEntry[];
  totalChronicleCount: number;
  provenancePage: ChangeProvenanceRecord[];
  totalProvenanceCount: number;
  newsFeed: WorldNewsItem[];
  personalLegacyNotes: string[];
  sharedHighlights: {
    version: number;
    academyStatus: AcademyOperationalStatus;
    recentChronicle: WorldChronicleEntry[];
    recentNews: WorldNewsItem[];
  };
}
