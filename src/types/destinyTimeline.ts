import type { BaseAttributeKey, MagicCapabilityKey } from './progression';
import type { StoryChoiceRecord, StoryScope } from './canonStory';

export const DESTINY_TIMELINE_SCHEMA_VERSION = 1;

// ============================================================================
// 1. DESTINY & FATE SYSTEM (§III & §IV)
// ============================================================================

export type DestinyCategory =
  | 'PERSONAL_DESTINY'
  | 'ACADEMIC_DESTINY'
  | 'MAGICAL_DESTINY'
  | 'RELATIONSHIP_DESTINY'
  | 'FAMILY_DESTINY'
  | 'CAREER_DESTINY'
  | 'SOCIAL_DESTINY'
  | 'HISTORICAL_DESTINY'
  | 'WORLD_DESTINY';

export type DestinyPathStatus =
  | 'POTENTIAL'
  | 'ACTIVE'
  | 'ACHIEVED'
  | 'ABANDONED'
  | 'UNAVAILABLE';

export interface DestinyEvolutionEntry {
  entryId: string;
  timestampIso: string;
  gameMinutes: number;
  timelineId: string;
  sourceType:
    | 'decision'
    | 'repeated_action'
    | 'life_event'
    | 'relationship'
    | 'loss_or_trial'
    | 'discovery'
    | 'historical_shift'
    | 'player_choice';
  sourceId: string;
  reason: string;
  beforeStatus: DestinyPathStatus;
  afterStatus: DestinyPathStatus;
  deltaAlignment: number;
}

export interface DestinyPath {
  pathId: string;
  category: DestinyCategory;
  title: string;
  summary: string;
  status: DestinyPathStatus;
  affinityScore: number; // 0-100: xu hướng hình thành, KHÔNG phải khóa cứng
  requiredConditionsSummary: string;
  requiredMinLevel?: number;
  requiredAttributes?: Partial<Record<BaseAttributeKey, number>>;
  requiredMagic?: Partial<Record<MagicCapabilityKey, number>>;
  requiredFlags?: string[];
  opportunities: string[];
  risks: string[];
  relatedDecisions: string[];
  relatedNpcIds: string[];
  relatedEventIds: string[];
  /** Người chơi có toàn quyền từ chối/đổi hướng hoặc đi ngược kỳ vọng */
  playerOverrideNote?: string;
  updatedAt: string;
}

export interface DestinyProfile {
  destinyId: string;
  characterId: string;
  ownerPlayerId: string;
  timelineId: string;
  currentPrimaryDirectionId: string | null;
  secondaryDirectionIds: string[];
  redefinedDirections: Array<{
    customId: string;
    title: string;
    category: DestinyCategory;
    motivation: string;
    createdAt: string;
  }>;
  pathsById: Record<string, DestinyPath>;
  evolutionLog: DestinyEvolutionEntry[];
  createdAt: string;
  updatedAt: string;
}

export type FateAvailability = 'DORMANT' | 'EMERGING' | 'READY_TO_TRIGGER' | 'MANIFESTED' | 'AVERTED';

export interface FatePossibility {
  possibilityId: string;
  title: string;
  possibleOutcome: string;
  timelineId: string;
  requiredConditionsSummary: string;
  requiredFlags: string[];
  requiredMinDecisions?: number;
  requiredNpcTrust?: Array<{ npcId: string; minTrust: number }>;
  /** Trọng số giải thích theo logic thế giới (0-100), không thay thế logic quy tắc */
  contextualLikelihood: number;
  influencingFactors: Array<{
    factorType: 'decision' | 'ability' | 'relationship' | 'knowledge' | 'time_location' | 'world_state' | 'npc_action';
    label: string;
    contributionNote: string;
  }>;
  triggerConditions: string;
  relatedDecisionIds: string[];
  consequenceChainIds: string[];
  availability: FateAvailability;
  playerCanIntervene: boolean;
  interventionNote: string;
  updatedAt: string;
}

// ============================================================================
// 2. LONG-TERM CONSEQUENCE ENGINE & CHAINS (§V)
// ============================================================================

export type ConsequenceChainPattern =
  | 'SEQUENTIAL'
  | 'CONDITIONAL'
  | 'PARALLEL'
  | 'CONVERGING'
  | 'DELAYED';

export type ConsequenceNodeState = 'WAITING' | 'READY' | 'EXECUTED' | 'SKIPPED' | 'BLOCKED';

export interface ConsequenceChainNode {
  nodeId: string;
  parentConsequenceId: string | null;
  childConsequenceIds: string[];
  executionOrder: number;
  targetScope: StoryScope | 'FAMILY_SCOPE' | 'ORGANIZATION_SCOPE';
  triggerConditionSummary: string;
  requiredFlags?: string[];
  requiredMinDelayMinutes?: number;
  requiredParentNodeIds?: string[]; // Hỗ trợ Converging chains
  description: string;
  npcMemoryHook?: {
    npcId: string;
    memorySummary: string;
    importance: 'important' | 'core';
  };
  relationshipShift?: {
    npcId: string;
    trustDelta?: number;
    affectionDelta?: number;
    respectDelta?: number;
    rivalryDelta?: number;
    tensionDelta?: number;
  };
  factionOrFamilyImpact?: {
    entityId: string;
    entityName: string;
    impactSummary: string;
  };
  setFlags?: Array<{ key: string; value: string | number | boolean }>;
  unlockStorylineId?: string;
  dependencyState: ConsequenceNodeState;
  executedAtGameMinutes: number | null;
  executedAtIso: string | null;
}

export interface ConsequenceChain {
  chainId: string;
  title: string;
  pattern: ConsequenceChainPattern;
  originDecisionId: string;
  originEventId: string;
  branchReferenceTimelineId: string;
  completionState: 'ACTIVE' | 'COMPLETED' | 'HALTED';
  nodes: ConsequenceChainNode[];
  createdAtGameMinutes: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface HabitAndAccumulationRecord {
  habitKey: string;
  label: string;
  severityWeightTotal: number;
  occurrenceCount: number;
  recentContexts: Array<{
    sourceId: string;
    summary: string;
    severity: 'low' | 'medium' | 'high';
    gameMinutes: number;
  }>;
  formedTendency: string | null;
  updatedAtIso: string;
}

// ============================================================================
// 3. MAJOR DECISIONS & HISTORICAL DIVERGENCE (§VI)
// ============================================================================

export type DecisionTier =
  | 'MINOR_DECISION'
  | 'SIGNIFICANT_DECISION'
  | 'MAJOR_DECISION'
  | 'HISTORICAL_DECISION'
  | 'WORLD_CHANGING_DECISION';

export interface MajorDecisionRecord {
  decisionId: string;
  playerId: string;
  characterId: string;
  storyId: string;
  timelineId: string;
  tier: DecisionTier;
  decisionContext: string;
  selectedChoiceId: string;
  selectedChoiceLabel: string;
  relatedConsequenceIds: string[];
  impactScope: 'personal' | 'local' | 'character_group' | 'organization' | 'historical' | 'world';
  gameMinutes: number;
  timestampIso: string;
  validationStatus: 'VALIDATED' | 'REJECTED';
}

export type DivergenceCategory =
  | 'COSMETIC_DIFFERENCE'
  | 'LOCAL_EVENT_DIFFERENCE'
  | 'CHARACTER_DIFFERENCE'
  | 'HISTORICAL_DIVERGENCE'
  | 'MAJOR_TIMELINE_DIVERGENCE';

export type DivergenceSeverityLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface HistoricalDivergence {
  divergenceId: string;
  timelineId: string;
  canonRefId: string;
  category: DivergenceCategory;
  severityLevel: DivergenceSeverityLevel;
  title: string;
  canonExpectation: string;
  actualTimelineState: string;
  originDecisionId: string;
  originEventId: string;
  affectedEntityIds: string[];
  affectedCharacterIds: string[];
  detectedAtGameMinutes: number;
  detectedAtIso: string;
}

// ============================================================================
// 4. ALTERNATE TIMELINE & WORLD STATE DELTA (§VII, §VIII, §IX, §X)
// ============================================================================

export type TimelineStatus = 'ACTIVE' | 'PAUSED' | 'ARCHIVED' | 'MERGED' | 'INVALID';

export type CanonCompatibilityMode = 'CANON_STRICT' | 'CANON_COMPATIBLE' | 'CANON_DIVERGENT';

export type TimelineOwnershipScope = 'PERSONAL' | 'SHARED' | 'WORLD' | 'SYSTEM';

export interface TimelineStateDelta {
  deltaId: string;
  timelineId: string;
  entityType:
    | 'historical_event'
    | 'character_status'
    | 'npc_state'
    | 'relationship'
    | 'location'
    | 'organization'
    | 'artifact'
    | 'story_flag'
    | 'quest';
  entityId: string;
  field: string;
  previousSummary: string;
  newValueSummary: string;
  causeDecisionId: string;
  causeEventId: string;
  actorId: string;
  reason: string;
  gameMinutes: number;
  timestampIso: string;
}

export interface TimelineWorldOverrides {
  historicalOutcomesByEventId: Record<
    string,
    {
      eventId: string;
      status: 'intact' | 'altered' | 'prevented' | 'replaced';
      outcomeSummary: string;
      affectedDependentEventIds: string[];
      recalculatedAtIso: string;
    }
  >;
  characterStatusOverrides: Record<
    string,
    {
      characterId: string;
      alive: boolean;
      currentLocationId?: string;
      statusNote: string;
      updatedAtIso: string;
    }
  >;
  npcTimelineMemoriesByNpcId: Record<
    string,
    Array<{
      memoryId: string;
      summary: string;
      emotionAfter: string;
      sourceDecisionId: string;
      gameMinutes: number;
      timelineId: string;
    }>
  >;
  relationshipOverridesByPair: Record<
    string,
    {
      pairKey: string;
      trustDelta: number;
      affectionDelta: number;
      tensionDelta: number;
      note: string;
    }
  >;
  locationOverridesById: Record<string, { locationId: string; stateNote: string }>;
  organizationOverridesById: Record<string, { orgId: string; postureNote: string }>;
  artifactOverridesById: Record<string, { artifactId: string; holderOrStateNote: string }>;
  storyFlagsByKey: Record<string, string | number | boolean>;
  questStateNotesById: Record<string, string>;
}

export interface TimelineBranch {
  timelineId: string;
  parentTimelineId: string | null;
  rootTimelineId: string;
  timelineName: string;
  timelineDescription: string;
  originEventId: string;
  originDecisionId: string;
  divergencePointSummary: string;
  divergenceLevel: DivergenceSeverityLevel;
  currentWorldStateRef: string;
  status: TimelineStatus;
  compatibilityMode: CanonCompatibilityMode;
  ownershipScope: TimelineOwnershipScope;
  ownerPlayerId: string;
  sharedGroupId?: string;
  participantPlayerIds: string[];
  inheritedFromParentAtMinutes: number;
  overrides: TimelineWorldOverrides;
  deltas: TimelineStateDelta[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TimelineSnapshot {
  snapshotId: string;
  timelineId: string;
  checksum: string;
  label: string;
  gameMinutes: number;
  deltaCount: number;
  branchCopy: TimelineBranch;
  createdAt: string;
}

export interface TimelineComparisonResult {
  leftTimelineId: string;
  leftTimelineName: string;
  rightTimelineId: string;
  rightTimelineName: string;
  diffEvents: Array<{
    eventId: string;
    leftOutcome: string;
    rightOutcome: string;
  }>;
  diffCharacters: Array<{
    characterId: string;
    leftStatus: string;
    rightStatus: string;
  }>;
  diffNpcMemories: Array<{
    npcId: string;
    leftCount: number;
    rightCount: number;
    latestLeft: string | null;
    latestRight: string | null;
  }>;
  diffRelationships: Array<{
    pairKey: string;
    leftNote: string;
    rightNote: string;
  }>;
  diffFlags: Array<{
    key: string;
    leftVal: string;
    rightVal: string;
  }>;
  page: number;
  pageSize: number;
  totalDiffItems: number;
  totalPages: number;
}

export interface TimelineMergeConflict {
  conflictId: string;
  entityType: string;
  entityId: string;
  sourceValue: string;
  targetValue: string;
  recommendedResolution: 'KEEP_TARGET' | 'USE_SOURCE' | 'MANUAL_REVIEW';
}

export interface TimelineConsistencyIssue {
  code:
    | 'DUPLICATE_TIMELINE_ID'
    | 'MISSING_PARENT_TIMELINE'
    | 'PARENT_CHILD_CYCLE'
    | 'CANON_MUTATION_VIOLATION'
    | 'INFINITE_CHAIN_RISK'
    | 'TIMELINE_LEAKAGE'
    | 'CHRONOLOGY_OR_AGE_CONFLICT';
  severity: 'warning' | 'blocking';
  targetId: string;
  message: string;
}

// ============================================================================
// 5. PROMPT 14 READINESS — PAST LIVES JOURNAL & REINCARNATION LEGACY (§XXI)
// ============================================================================

export interface Prompt14PastLivesSeed {
  schemaVersion: number;
  pastLifeIdentity: {
    characterId: string;
    fullName: string;
    bloodlineLabel: string;
    eraId: string;
    finalTimelineId: string;
  };
  previousLifeSummary: string;
  achievedDestinies: string[];
  unresolvedConsequenceChainIds: string[];
  majorDivergenceIds: string[];
  previousTimelineConnections: Array<{
    timelineId: string;
    timelineName: string;
    divergenceLevel: DivergenceSeverityLevel;
  }>;
  bloodlineAndFamilyLegacy: string[];
  historicalInfluenceMarks: string[];
  memoriesCarryOverHints: string[];
  reincarnationHookReady: boolean;
  generatedAt: string;
}

// ============================================================================
// 6. PERSISTED STORE & WORKSPACE SNAPSHOT
// ============================================================================

export interface DestinyTimelineStore {
  schemaVersion: number;
  characterId: string;
  ownerPlayerId: string;
  activeTimelineId: string;
  maxAllowedBranchesPerCharacter: number;
  destinyByTimelineId: Record<string, DestinyProfile>;
  possibilitiesByTimelineId: Record<string, FatePossibility[]>;
  consequenceChainsById: Record<string, ConsequenceChain>;
  habitsByKey: Record<string, HabitAndAccumulationRecord>;
  majorDecisions: MajorDecisionRecord[];
  divergences: HistoricalDivergence[];
  timelinesById: Record<string, TimelineBranch>;
  snapshots: TimelineSnapshot[];
  processedIdempotencyKeys: string[];
  auditLog: Array<{
    auditId: string;
    actorId: string;
    timelineId: string;
    sourceDecisionId: string | null;
    sourceEventId: string | null;
    action: string;
    reason: string;
    timestampIso: string;
  }>;
  version: number;
  updatedAt: string;
}

export interface DestinyTimelineDashboardSnapshot {
  characterId: string;
  characterName: string;
  activeTimeline: TimelineBranch;
  parentTimeline: TimelineBranch | null;
  allTimelines: TimelineBranch[];
  activeBranchesCount: number;
  archivedBranchesCount: number;
  destinyProfile: DestinyProfile;
  possibilities: FatePossibility[];
  activeChains: ConsequenceChain[];
  completedChainsCount: number;
  habits: HabitAndAccumulationRecord[];
  recentMajorDecisions: MajorDecisionRecord[];
  divergencesInActiveTimeline: HistoricalDivergence[];
  snapshotsCount: number;
  consistencyIssues: TimelineConsistencyIssue[];
  prompt14SeedPreview: Prompt14PastLivesSeed;
  /** Thông báo chế độ & bảo vệ dữ liệu */
  canonProtectionOk: boolean;
}

// Re-export tiện ích cho sync StoryChoice -> MajorDecision
export type StoryChoiceHookPayload = {
  choiceRecord: StoryChoiceRecord;
  canonRefId?: string;
  canonExpectation?: string;
  linkedHistoricalEventId?: string;
  immediateSummaries: string[];
  worldDiverged: boolean;
};

// ============================================================================
// 7. VIETNAMESE LABELS
// ============================================================================

export const DESTINY_CATEGORY_LABELS: Record<DestinyCategory, string> = {
  PERSONAL_DESTINY: 'Vận Mệnh Cá Nhân',
  ACADEMIC_DESTINY: 'Con Đường Học Thuật',
  MAGICAL_DESTINY: 'Thiên Hướng Phép Thuật',
  RELATIONSHIP_DESTINY: 'Sợi Chỉ Quan Hệ',
  FAMILY_DESTINY: 'Gia Tộc & Huyết Thống',
  CAREER_DESTINY: 'Sự Nghiệp & Sứ Mệnh',
  SOCIAL_DESTINY: 'Ảnh Hưởng Xã Hội',
  HISTORICAL_DESTINY: 'Dấu Ấn Lịch Sử',
  WORLD_DESTINY: 'Tác Động Tới Thế Giới',
};

export const DESTINY_STATUS_LABELS: Record<DestinyPathStatus, string> = {
  POTENTIAL: 'Tiềm năng mở',
  ACTIVE: 'Đang theo đuổi',
  ACHIEVED: 'Đã đạt thành tựu',
  ABANDONED: 'Đã từ bỏ / Đổi hướng',
  UNAVAILABLE: 'Chưa đủ điều kiện',
};

export const DECISION_TIER_LABELS: Record<DecisionTier, string> = {
  MINOR_DECISION: 'Quyết định nhỏ',
  SIGNIFICANT_DECISION: 'Quyết định đáng kể',
  MAJOR_DECISION: 'Quyết định trọng đại',
  HISTORICAL_DECISION: 'Bước ngoặt lịch sử',
  WORLD_CHANGING_DECISION: 'Thay đổi cục diện thế giới',
};

export const TIMELINE_STATUS_LABELS: Record<TimelineStatus, string> = {
  ACTIVE: 'Đang hoạt động',
  PAUSED: 'Tạm dừng',
  ARCHIVED: 'Đã lưu trữ an toàn',
  MERGED: 'Đã hợp nhất có kiểm soát',
  INVALID: 'Không hợp lệ',
};

export const CANON_MODE_LABELS: Record<CanonCompatibilityMode, string> = {
  CANON_STRICT: 'Nguyên Tác Nghiêm Ngặt (Canon Strict)',
  CANON_COMPATIBLE: 'Tương Thích Nguyên Tác (Canon Compatible)',
  CANON_DIVERGENT: 'Tự Do Rẽ Nhánh Lịch Sử (Canon Divergent)',
};

export const DIVERGENCE_LEVEL_LABELS: Record<DivergenceSeverityLevel, string> = {
  0: 'Cấp 0 · Không khác biệt đáng kể',
  1: 'Cấp 1 · Khác biệt cục bộ',
  2: 'Cấp 2 · Rẽ nhánh một tuyến truyện',
  3: 'Cấp 3 · Đổi vận mệnh nhiều nhân vật/sự kiện',
  4: 'Cấp 4 · Biến đổi một giai đoạn lịch sử',
  5: 'Cấp 5 · Tái cấu trúc lịch sử thế giới',
};
