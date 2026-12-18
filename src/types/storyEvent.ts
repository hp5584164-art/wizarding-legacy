import type { BaseAttributeKey } from './progression';
import type { RelationshipMetrics } from './relationship';
import type { DayPhase, RegionId, WeatherType, WorldSeason } from './worldMap';

export const STORY_EVENT_SCHEMA_VERSION = 1;

// ============================================================================
// 1. PHÂN LOẠI SỰ KIỆN & STATE MACHINE (§3, §4)
// ============================================================================

export type EventCategory =
  | 'personal'
  | 'academy'
  | 'npc'
  | 'social'
  | 'exploration'
  | 'world';

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  personal: 'Sự kiện Cá nhân',
  academy: 'Sự kiện Học viện',
  npc: 'Sự kiện NPC',
  social: 'Sự kiện Xã hội',
  exploration: 'Sự kiện Khám phá',
  world: 'Sự kiện Thế giới',
};

export type EventType =
  | 'npc_letter'
  | 'invitation'
  | 'chance_encounter'
  | 'secret_discovery'
  | 'study_opportunity'
  | 'personal_trial'
  | 'past_echo'
  | 'life_crossroads'
  | 'academic_contest'
  | 'magic_practice'
  | 'academy_exam'
  | 'club_activity'
  | 'festival'
  | 'student_dispute'
  | 'campus_incident'
  | 'npc_distress'
  | 'npc_conflict'
  | 'npc_goal_shift'
  | 'npc_secret_reveal'
  | 'npc_autonomous_arc'
  | 'rumor_wave'
  | 'faction_formation'
  | 'reputation_shift'
  | 'area_discovery'
  | 'artifact_find'
  | 'clue_trace'
  | 'creature_phenomenon'
  | 'weather_shift'
  | 'season_milestone'
  | 'location_state_change'
  | 'community_crisis';

export type EventLifecycleState =
  | 'CREATED'
  | 'SCHEDULED'
  | 'AVAILABLE'
  | 'ACTIVE'
  | 'COMPLETED'
  | 'FAILED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'INTERRUPTED';

export const EVENT_STATE_LABELS: Record<EventLifecycleState, string> = {
  CREATED: 'Khởi tạo',
  SCHEDULED: 'Đã lên lịch',
  AVAILABLE: 'Có thể tham gia',
  ACTIVE: 'Đang diễn ra',
  COMPLETED: 'Hoàn thành',
  FAILED: 'Thất bại',
  EXPIRED: 'Hết hạn / Đã bỏ lỡ',
  CANCELLED: 'Đã hủy',
  INTERRUPTED: 'Bị gián đoạn',
};

export type EventScope = 'personal' | 'shared_world';

// ============================================================================
// 2. HỆ THỐNG ĐIỀU KIỆN PHỨC HỢP (§5)
// ============================================================================

export type ConditionComparator = 'gte' | 'lte' | 'eq' | 'neq' | 'gt' | 'lt';

export type TriggerCondition =
  | { kind: 'and'; conditions: TriggerCondition[] }
  | { kind: 'or'; conditions: TriggerCondition[] }
  | { kind: 'not'; condition: TriggerCondition }
  | { kind: 'location_in'; locationIds: string[] }
  | { kind: 'region_in'; regionIds: RegionId[] }
  | { kind: 'season_in'; seasons: WorldSeason[] }
  | { kind: 'day_phase_in'; dayPhases: DayPhase[] }
  | { kind: 'hour_range'; startHour: number; endHour: number }
  | { kind: 'weather_in'; weather: WeatherType[]; regionId?: RegionId }
  | { kind: 'min_game_minutes'; minGameMinutes: number }
  | { kind: 'level_threshold'; comparator: ConditionComparator; value: number }
  | {
      kind: 'attribute_threshold';
      attribute: BaseAttributeKey;
      comparator: ConditionComparator;
      value: number;
    }
  | { kind: 'reputation_threshold'; comparator: ConditionComparator; value: number }
  | {
      kind: 'relationship_metric';
      npcId: string;
      metric: keyof RelationshipMetrics;
      comparator: ConditionComparator;
      value: number;
    }
  | { kind: 'npc_memory_contains'; npcId: string; keyword: string }
  | { kind: 'player_flag_equals'; flag: string; value: string | number | boolean }
  | { kind: 'world_flag_equals'; flag: string; value: string | number | boolean }
  | { kind: 'shared_flag_equals'; flag: string; value: string | number | boolean }
  | { kind: 'has_item'; itemId: string }
  | { kind: 'choice_taken'; choiceId: string }
  | { kind: 'event_state_in'; eventId: string; states: EventLifecycleState[] }
  | { kind: 'quest_status_in'; questId: string; statuses: QuestStatus[] };

// ============================================================================
// 3. HẬU QUẢ & LỰA CHỌN PHÂN NHÁNH (§7, §8, §9)
// ============================================================================

export type ChoiceCategory =
  | 'accept'
  | 'decline'
  | 'silent'
  | 'truth'
  | 'lie'
  | 'help'
  | 'abandon'
  | 'confront'
  | 'compromise'
  | 'protect'
  | 'sacrifice'
  | 'wait_ignore';

export const CHOICE_CATEGORY_LABELS: Record<ChoiceCategory, string> = {
  accept: 'Đồng ý',
  decline: 'Từ chối',
  silent: 'Im lặng',
  truth: 'Nói thật',
  lie: 'Nói dối',
  help: 'Giúp đỡ',
  abandon: 'Từ bỏ',
  confront: 'Đối đầu',
  compromise: 'Thỏa hiệp',
  protect: 'Bảo vệ',
  sacrifice: 'Hy sinh cơ hội',
  wait_ignore: 'Chờ đợi / Bỏ qua',
};

export type ConsequenceHorizon =
  | 'immediate'
  | 'short_term'
  | 'long_term'
  | 'world'
  | 'hidden';

export interface RelationshipConsequenceOp {
  npcId: string;
  requiresWitnessOrTell: boolean;
  toldByNpcId?: string;
  toldByName?: string;
  deltas: Partial<RelationshipMetrics>;
  memorySummary: string;
  emotionAfter?: import('./npc').NPCEmotionType;
}

export interface ConsequencePayload {
  consequenceId: string;
  horizon: ConsequenceHorizon;
  /** Chỉ dùng cho hậu quả dài hạn / trì hoãn: số phút game sau khi lựa chọn mới kích hoạt */
  delayGameMinutes?: number;
  /** Điều kiện bổ sung để hậu quả dài hạn/ẩn kích hoạt (luôn có nguyên nhân kiểm chứng được) */
  activationCondition?: TriggerCondition;
  /** Mô tả công khai sau khi hậu quả đã phát sinh */
  publicDescription: string;
  /** Lý do nhân quả nội bộ phục vụ kiểm chứng (không trừng phạt tùy tiện) */
  verifiableCause: string;
  hiddenUntilManifested?: boolean;

  reputationDelta?: number;
  progressionXp?: { skillId: string; amount: number; reason: string };
  attributeDelta?: { attribute: BaseAttributeKey; delta: number; reason: string };
  grantItems?: string[];
  consumeItems?: string[];
  setPlayerFlags?: Record<string, string | number | boolean>;
  setWorldFlags?: Record<string, string | number | boolean>;
  /** Chỉ được phép cho Community Event / Shared World Event đã xác thực */
  setSharedWorldFlags?: Record<string, string | number | boolean>;
  sharedContributionPoints?: number;
  unlockLocationIds?: string[];
  setLocationStatus?: { locationId: string; statusNote: string; weatherOverride?: WeatherType | null };
  relationshipEffects?: RelationshipConsequenceOp[];
  rumorForSpecificNpcs?: {
    targetNpcIds: string[];
    summary: string;
    trustBias: number;
    affectionBias: number;
    verified: boolean;
  };
  unlockQuestIds?: string[];
  completeQuestIds?: string[];
  advanceQuestObjective?: { questId: string; objectiveId: string };
  failQuestIds?: string[];
  triggerEventIds?: string[];
  scheduleEvent?: { eventId: string; delayGameMinutes: number };
  cancelEventIds?: string[];
  storyEndingUnlocked?: string;
}

export interface StoryChoiceDef {
  choiceId: string;
  label: string;
  category: ChoiceCategory;
  summaryHint: string;
  visibilityCondition?: TriggerCondition;
  executionCondition?: TriggerCondition;
  executionBlockedReason?: string;
  resourceCostLabel?: string;
  requiredItemId?: string;
  /** Sự kiện chuyển sang trạng thái nào sau khi chọn */
  nextEventState: 'COMPLETED' | 'ACTIVE' | 'FAILED' | 'CANCELLED' | 'INTERRUPTED';
  /** Cho phép chuyển tiếp sang sự kiện/nút cốt truyện tiếp theo */
  nextNodeEventId?: string;
  consequences: ConsequencePayload[];
}

// ============================================================================
// 4. ĐỊNH NGHĨA SỰ KIỆN ĐỘNG & RUNTIME INSTANCE (§3, §4, §14)
// ============================================================================

export interface StoryEventTemplate {
  eventId: string;
  schemaVersion: number;
  scope: EventScope;
  storyArcId: string;
  eventType: EventType;
  category: EventCategory;
  title: string;
  description: string;
  participants: string[]; // npcIds
  locationId: string;
  priority: number; // 1..100
  triggerCondition: TriggerCondition;
  cooldownGameMinutes: number;
  maxOccurrences: number; // 1 = duy nhất, >1 = lặp có cooldown
  durationGameMinutes: number | null; // null = không tự hết hạn
  /** Nếu hết hạn (EXPIRED / MISSED), hậu quả & hành động NPC tự chủ diễn ra như thế nào */
  onExpiredOutcome?: {
    summary: string;
    autonomousNpcActionSummary?: string;
    consequences: ConsequencePayload[];
    unlockAlternativeEventId?: string;
  };
  relatedQuestIds: string[];
  relatedNpcIds: string[];
  relatedRelationshipIds: string[];
  choices: StoryChoiceDef[];
  aiPromptContext?: string;
  isEndNode?: boolean;
}

export interface EventHistoryEntry {
  timestamp: string;
  gameMinutes: number;
  fromState: EventLifecycleState | null;
  toState: EventLifecycleState;
  reason: string;
  actorId: string;
}

export interface RuntimeStoryEvent {
  eventId: string;
  schemaVersion: number;
  scope: EventScope;
  storyArcId: string;
  eventType: EventType;
  category: EventCategory;
  title: string;
  description: string;
  aiEnrichedDescription: string | null;
  aiEnrichedUsedAI: boolean;
  participants: string[];
  locationId: string;
  startGameMinutes: number;
  expirationGameMinutes: number | null;
  priority: number;
  currentState: EventLifecycleState;
  occurrences: number;
  lastTriggeredGameMinutes: number;
  cooldownUntilGameMinutes: number;
  chosenChoiceId: string | null;
  relatedQuestIds: string[];
  relatedNpcIds: string[];
  relatedRelationshipIds: string[];
  worldStateChanges: string[];
  playerStateChanges: string[];
  history: EventHistoryEntry[];
}

// ============================================================================
// 5. HỆ THỐNG NHIỆM VỤ ĐA NHÁNH (§6)
// ============================================================================

export type QuestCategory =
  | 'main'
  | 'side'
  | 'personal'
  | 'relationship'
  | 'npc'
  | 'exploration'
  | 'community_event';

export const QUEST_CATEGORY_LABELS: Record<QuestCategory, string> = {
  main: 'Nhiệm vụ Chính',
  side: 'Nhiệm vụ Phụ',
  personal: 'Nhiệm vụ Cá nhân',
  relationship: 'Nhiệm vụ Quan hệ',
  npc: 'Nhiệm vụ NPC',
  exploration: 'Nhiệm vụ Khám phá',
  community_event: 'Sự kiện Cộng đồng',
};

export type QuestStatus =
  | 'locked'
  | 'available'
  | 'active'
  | 'completed'
  | 'failed'
  | 'missed';

export const QUEST_STATUS_LABELS: Record<QuestStatus, string> = {
  locked: 'Chưa mở khóa',
  available: 'Có thể nhận',
  active: 'Đang thực hiện',
  completed: 'Đã hoàn thành',
  failed: 'Thất bại',
  missed: 'Đã bỏ lỡ',
};

export interface QuestObjectiveDef {
  objectiveId: string;
  description: string;
  optional?: boolean;
  /** Nếu một trong các mục tiêu thuộc cùng group hoàn thành, cả nhóm tính là đạt (nhiều cách hoàn thành!) */
  alternativeGroup?: string;
}

export interface QuestTemplate {
  questId: string;
  category: QuestCategory;
  title: string;
  description: string;
  giverNpcId: string | null;
  unlockCondition?: TriggerCondition;
  autoActivateOnUnlock?: boolean;
  objectives: QuestObjectiveDef[];
  deadlineDurationGameMinutes: number | null;
  rewardSummary: string;
  failureConsequenceSummary: string;
  relatedEventIds: string[];
  relatedArcId: string;
}

export interface RuntimeQuestRecord {
  questId: string;
  category: QuestCategory;
  title: string;
  description: string;
  giverNpcId: string | null;
  status: QuestStatus;
  completedObjectiveIds: string[];
  objectives: QuestObjectiveDef[];
  startedAtGameMinutes: number | null;
  deadlineGameMinutes: number | null;
  resolvedAtGameMinutes: number | null;
  resolutionWay: string | null;
  rewardSummary: string;
  failureConsequenceSummary: string;
  progressHistory: Array<{
    gameMinutes: number;
    timestamp: string;
    note: string;
  }>;
}

// ============================================================================
// 6. HẬU QUẢ TRÌ HOÃN, DECISION JOURNAL & STORY GRAPH (§8, §9, §10)
// ============================================================================

export interface PendingConsequenceRecord {
  pendingId: string;
  sourceEventId: string;
  sourceChoiceId: string;
  sourceDecisionId: string;
  triggerAtGameMinutes: number;
  payload: ConsequencePayload;
  status: 'pending' | 'manifested' | 'cancelled';
  manifestedAtGameMinutes: number | null;
}

export interface DecisionJournalRecord {
  decisionId: string;
  playerId: string;
  characterId: string;
  eventId: string;
  eventTitle: string;
  choiceId: string;
  choiceLabel: string;
  choiceCategory: ChoiceCategory;
  gameMinutes: number;
  timestamp: string;
  contextSummary: string;
  involvedNpcIds: string[];
  immediateOutcomes: string[];
  manifestedOutcomes: string[];
  /** Chỉ lưu ID nội bộ; UI KHÔNG tiết lộ hậu quả ẩn trước khi kích hoạt! */
  pendingConsequenceIds: string[];
  pendingPublicHintsCount: number;
  worldStateBefore: Record<string, string | number | boolean>;
  worldStateAfter: Record<string, string | number | boolean>;
}

export interface StoryArcSummary {
  arcId: string;
  title: string;
  description: string;
  discoveredNodes: string[];
  unlockedEnding: string | null;
  status: 'unstarted' | 'in_progress' | 'concluded';
}

export interface EventNotificationItem {
  notificationId: string;
  kind: 'new_event' | 'expiring_soon' | 'consequence' | 'npc_autonomous' | 'shared_world' | 'quest_update';
  title: string;
  detail: string;
  eventId?: string;
  questId?: string;
  gameMinutes: number;
  createdAt: string;
  read: boolean;
}

export interface StateAuditLogEntry {
  auditId: string;
  timestamp: string;
  gameMinutes: number;
  actorPlayerId: string;
  action: string;
  targetId: string;
  idempotencyKey?: string;
  detail: string;
}

// ============================================================================
// 7. LƯU TRỮ PHÂN TÁCH PERSONAL VS SHARED WORLD STATE (§13, §18)
// ============================================================================

export interface PersonalStoryStore {
  schemaVersion: number;
  characterId: string;
  ownerPlayerId: string;
  lastEvaluatedGameMinutes: number;
  reputation: number;
  inventoryItems: string[];
  playerFlags: Record<string, string | number | boolean>;
  personalWorldFlags: Record<string, string | number | boolean>;
  locationStatusOverrides: Record<string, string>;
  eventsById: Record<string, RuntimeStoryEvent>;
  scheduledEventTriggers: Array<{
    eventId: string;
    triggerAtGameMinutes: number;
    reason: string;
  }>;
  questsById: Record<string, RuntimeQuestRecord>;
  pendingConsequences: PendingConsequenceRecord[];
  decisionJournal: DecisionJournalRecord[];
  storyArcsById: Record<string, StoryArcSummary>;
  notifications: EventNotificationItem[];
  processedIdempotencyKeys: string[];
  auditLog: StateAuditLogEntry[];
  updatedAt: string;
}

export interface SharedWorldEventContribution {
  contributionId: string;
  playerId: string;
  characterId: string;
  characterName: string;
  choiceId: string;
  points: number;
  timestamp: string;
  gameMinutes: number;
}

export interface SharedWorldStoryStore {
  schemaVersion: number;
  version: number; // Optimistic lock version cho xử lý xung đột nhiều người chơi
  sharedFlags: Record<string, string | number | boolean>;
  sharedLocationStatus: Record<string, string>;
  communityEventsById: Record<string, RuntimeStoryEvent>;
  communityProgressByEventId: Record<
    string,
    {
      totalScore: number;
      targetScore: number;
      resolvedOutcome: string | null;
      contributions: SharedWorldEventContribution[];
    }
  >;
  processedIdempotencyKeys: string[];
  auditLog: StateAuditLogEntry[];
  updatedAt: string;
}

export interface PublicDecisionJournalView {
  decisionId: string;
  eventId: string;
  eventTitle: string;
  choiceLabel: string;
  choiceCategory: ChoiceCategory;
  gameMinutes: number;
  timestamp: string;
  contextSummary: string;
  involvedNpcNames: string[];
  immediateOutcomes: string[];
  manifestedOutcomes: string[];
  unresolvedThreadsCount: number;
  worldFlagChangesSummary: string[];
}

export interface PublicStoryWorkspaceSnapshot {
  characterId: string;
  characterName: string;
  reputation: number;
  inventoryItems: string[];
  playerFlags: Record<string, string | number | boolean>;
  personalWorldFlags: Record<string, string | number | boolean>;
  sharedWorldFlags: Record<string, string | number | boolean>;
  activeEvents: Array<{
    event: RuntimeStoryEvent;
    choices: Array<{
      def: StoryChoiceDef;
      executable: boolean;
      blockedReason: string | null;
    }>;
  }>;
  pastEvents: RuntimeStoryEvent[];
  quests: RuntimeQuestRecord[];
  storyArcs: StoryArcSummary[];
  decisions: PublicDecisionJournalView[];
  notifications: EventNotificationItem[];
  communityProgress: SharedWorldStoryStore['communityProgressByEventId'];
}
