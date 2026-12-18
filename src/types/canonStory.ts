import type { BaseAttributeKey, MagicCapabilityKey } from './progression';

export const CANON_STORY_SCHEMA_VERSION = 1;

export type StoryCategory =
  | 'MAIN_STORY'
  | 'SIDE_STORY'
  | 'PERSONAL_STORY'
  | 'CHARACTER_STORY'
  | 'HISTORICAL_STORY'
  | 'SCHOOL_STORY'
  | 'MYSTERY_STORY'
  | 'SOCIAL_STORY'
  | 'WORLD_EVENT_STORY'
  | 'CUSTOM_STORY';

export type StoryScope =
  | 'PERSONAL_STORY'
  | 'SHARED_STORY'
  | 'WORLD_STORY'
  | 'CANON_REFERENCE';

export type StoryStatus =
  | 'LOCKED'
  | 'AVAILABLE'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'FAILED'
  | 'ABANDONED'
  | 'BRANCHED';

export type CanonStatus =
  | 'CANON'
  | 'ADAPTED_CANON'
  | 'WORLD_FORKABLE'
  | 'ORIGINAL_CHRONICLE';

export type StoryImportance = 'CORE' | 'MAJOR' | 'SUPPORTING' | 'OPTIONAL';

export type ChoiceType =
  | 'DIALOGUE_CHOICE'
  | 'ACTION_CHOICE'
  | 'MORAL_CHOICE'
  | 'SOCIAL_CHOICE'
  | 'INVESTIGATION_CHOICE'
  | 'MAGICAL_CHOICE'
  | 'RELATIONSHIP_CHOICE'
  | 'SECRET_CHOICE'
  | 'STRATEGIC_CHOICE'
  | 'NO_ACTION_CHOICE';

export type StoryFlagScope =
  | 'PLAYER_SCOPE'
  | 'CHARACTER_SCOPE'
  | 'STORY_SCOPE'
  | 'WORLD_SCOPE'
  | 'TIMELINE_SCOPE'
  | 'PARTY_SCOPE';

export type StoryConsequenceCategory =
  | 'IMMEDIATE'
  | 'DELAYED'
  | 'CONDITIONAL'
  | 'CUMULATIVE'
  | 'PERMANENT'
  | 'TEMPORARY';

export type ConsequenceDisplayState =
  | 'PENDING'
  | 'ACTIVE'
  | 'RESOLVED'
  | 'ROLLED_BACK'
  | 'UNKNOWN_OUTCOME';

/**
 * Mốc chuẩn bị dữ liệu cho Prompt 13 (Destiny, Long-Term Consequences & Alternate Timeline Expansion).
 * Không triển khai engine dòng thời gian rẽ nhánh hoàn chỉnh tại Prompt 12.
 */
export interface DestinyThreadSeed {
  threadId: string;
  domain: 'DESTINY_THREAD' | 'DIVERGENCE_POINT' | 'KARMA_ECHO' | 'LEGACY_MARK';
  label: string;
  summary: string;
  divergenceWeight: number;
  affectedCanonRefId?: string;
}

export interface CanonStoryReference {
  canonRefId: string;
  originalEventName: string;
  originalParticipants: string[];
  originalLocationId: string;
  originalLocationLabel: string;
  eraId: string;
  linkedHistoricalEventId?: string;
  linkedLoreEntryIds: string[];
  originalTimelineLabel: string;
  originalOutcome: string;
  importance: StoryImportance;
  canonStatus: CanonStatus;
  sourceNote: string;
  immutable: true;
}

export interface StoryFlagCondition {
  scope: StoryFlagScope;
  key: string;
  expectedValue: string | number | boolean;
}

export interface StoryFlagForbiddenCondition {
  scope: StoryFlagScope;
  key: string;
  forbiddenValue: string | number | boolean;
}

export interface StoryRequirementSpec {
  minAge?: number;
  maxAge?: number;
  requiredEraIds?: string[];
  requiredLocationIds?: string[];
  requiredAttributes?: Partial<Record<BaseAttributeKey, number>>;
  requiredMagicCapabilities?: Partial<Record<MagicCapabilityKey, number>>;
  requiredSkills?: Array<{ skillId: string; minLevel: number }>;
  requiredItems?: string[];
  requiredFlags?: StoryFlagCondition[];
  forbiddenFlags?: StoryFlagForbiddenCondition[];
  requiredMinRelationship?: Array<{
    npcId: string;
    trust?: number;
    affection?: number;
    respect?: number;
  }>;
  blockedReasonHint: string;
}

export interface StoryConsequenceDefinition {
  consequenceId: string;
  category: StoryConsequenceCategory;
  isPermanent: boolean;
  reversible: boolean;
  conflictGroupKey?: string;
  priority: number;
  delayGameMinutes?: number;
  expiresAfterGameMinutes?: number;
  hiddenUntilManifested?: boolean;
  publicDescription: string;
  verifiableCause: string;
  activationCondition?: {
    requiredFlags?: StoryFlagCondition[];
    minAccumulatedScore?: { key: string; min: number };
  };
  cumulativeIncrement?: {
    key: string;
    delta: number;
    threshold: number;
    thresholdMessage: string;
  };
  setFlags?: Array<{
    scope: StoryFlagScope;
    key: string;
    value: string | number | boolean;
  }>;
  reputationDelta?: number;
  grantItems?: string[];
  consumeItems?: string[];
  progressionXp?: {
    skillId: string;
    amount: number;
    reason: string;
  };
  attributeDelta?: {
    attribute: BaseAttributeKey;
    delta: number;
    reason: string;
  };
  relationshipDeltas?: Array<{
    npcId: string;
    deltas: Partial<
      Record<'affection' | 'trust' | 'respect' | 'rivalry' | 'tension' | 'familiarity', number>
    >;
    memorySummary: string;
    emotionAfter?: string;
  }>;
  unlockLocationIds?: string[];
  locationStatusNote?: {
    locationId: string;
    statusNote: string;
  };
  questAction?: {
    kind: 'unlock' | 'advance' | 'complete' | 'fail';
    questId: string;
    objectiveId?: string;
  };
  loreUnlockEntryIds?: string[];
  worldHistoryNote?: string;
  destinySeed?: DestinyThreadSeed;
}

export interface StoryChoiceDefinition {
  choiceId: string;
  sceneId: string;
  label: string;
  choiceType: ChoiceType;
  descriptionHint: string;
  isHiddenUntilUnlocked?: boolean;
  confirmationRequired: boolean;
  confirmationWarning?: string;
  requirements?: StoryRequirementSpec;
  nextSceneId: string | null;
  nextChapterId?: string | null;
  completesStoryline?: boolean;
  endingTitle?: string;
  consequences: StoryConsequenceDefinition[];
}

export interface StorySceneDefinition {
  sceneId: string;
  chapterId: string;
  orderIndex: number;
  title: string;
  locationId: string;
  eraId: string;
  narrativeText: string;
  ambientText: string;
  canonNote?: string;
  participantNpcIds: string[];
  linkedEventId?: string;
  choices: StoryChoiceDefinition[];
}

export interface StoryChapterDefinition {
  chapterId: string;
  storylineId: string;
  orderIndex: number;
  title: string;
  summary: string;
  recommendedMinAge?: number;
  eraId: string;
  linkedQuestIds: string[];
  scenes: StorySceneDefinition[];
}

export interface StorylineDefinition {
  storylineId: string;
  schemaVersion: number;
  title: string;
  subtitle: string;
  category: StoryCategory;
  scope: StoryScope;
  eraId: string;
  startingLocationId: string;
  canonReference: CanonStoryReference;
  prerequisites?: StoryRequirementSpec;
  isPersonalTemplate?: boolean;
  linkedArcId?: string;
  linkedQuestIds: string[];
  tags: string[];
  prompt13Hooks: {
    supportsDestinyTracking: boolean;
    divergenceAnchorIds: string[];
    alternateTimelineReady: boolean;
  };
  chapters: StoryChapterDefinition[];
}

export interface StoryFlagRecord {
  scope: StoryFlagScope;
  key: string;
  value: string | number | boolean;
  sourceStorylineId: string;
  sourceChoiceId: string;
  updatedAtGameMinutes: number;
  updatedAtIso: string;
}

export interface StoryChoiceRecord {
  recordId: string;
  idempotencyKey: string;
  playerId: string;
  characterId: string;
  storylineId: string;
  chapterId: string;
  sceneId: string;
  choiceId: string;
  choiceLabel: string;
  choiceType: ChoiceType;
  confirmedByPlayer: boolean;
  gameMinutes: number;
  timestampIso: string;
  consequenceIds: string[];
  worldStateDivergedFromCanon: boolean;
}

export interface ConsequenceExecutionRecord {
  executionId: string;
  idempotencyKey: string;
  consequenceId: string;
  storylineId: string;
  choiceId: string;
  category: StoryConsequenceCategory;
  displayState: ConsequenceDisplayState;
  isPermanent: boolean;
  reversible: boolean;
  conflictGroupKey?: string;
  priority: number;
  triggerAtGameMinutes: number;
  expiresAtGameMinutes: number | null;
  manifestedAtGameMinutes: number | null;
  rolledBackAtGameMinutes: number | null;
  hiddenUntilManifested: boolean;
  publicDescription: string;
  verifiableCause: string;
  rollbackData?: {
    previousFlags: Array<{ scope: StoryFlagScope; key: string; prevValue: string | number | boolean | null }>;
    previousReputationDelta?: number;
  };
  definitionSnapshot: StoryConsequenceDefinition;
}

export interface StoryJournalEntry {
  entryId: string;
  storylineId: string;
  storylineTitle: string;
  chapterTitle: string;
  sceneTitle: string;
  choiceId: string;
  choiceLabel: string;
  choiceType: ChoiceType;
  gameMinutes: number;
  timestampIso: string;
  canonComparisonSummary: string;
  immediateEffectSummaries: string[];
  consequenceStates: Array<{
    consequenceId: string;
    displayState: ConsequenceDisplayState;
    text: string;
  }>;
}

export interface PlayerStorylineProgress {
  storylineId: string;
  status: StoryStatus;
  currentChapterId: string | null;
  currentSceneId: string | null;
  completedChapterIds: string[];
  visitedSceneIds: string[];
  endingTitle: string | null;
  divergedFromCanon: boolean;
  divergenceSummary: string | null;
  startedAtGameMinutes: number | null;
  completedAtGameMinutes: number | null;
  version: number;
  destinyThreads: DestinyThreadSeed[];
}

export interface StoryConsistencyIssue {
  code:
    | 'ERA_MISMATCH'
    | 'AGE_BELOW_MINIMUM'
    | 'NPC_UNAVAILABLE_AT_LOCATION'
    | 'ORPHAN_REFERENCE'
    | 'CONSEQUENCE_CONFLICT'
    | 'INVALID_DEPENDENCY';
  severity: 'warning' | 'blocking';
  targetId: string;
  message: string;
}

export interface PersonalStoryStoreV2 {
  schemaVersion: number;
  characterId: string;
  ownerPlayerId: string;
  version: number;
  progressByStorylineId: Record<string, PlayerStorylineProgress>;
  personalStorylines: StorylineDefinition[];
  flagsByCompositeKey: Record<string, StoryFlagRecord>;
  cumulativeScores: Record<string, number>;
  choiceRecords: StoryChoiceRecord[];
  consequenceExecutions: ConsequenceExecutionRecord[];
  journalEntries: StoryJournalEntry[];
  processedIdempotencyKeys: string[];
  sceneNarrationCache: Record<string, { text: string; usedAI: boolean; updatedAt: string }>;
  destinyThreadPool: DestinyThreadSeed[];
  auditLog: Array<{
    auditId: string;
    gameMinutes: number;
    actorPlayerId: string;
    action: string;
    targetId: string;
    detail: string;
    timestampIso: string;
  }>;
  updatedAt: string;
}

export interface WorldStoryStateStore {
  schemaVersion: number;
  version: number;
  flagsByKey: Record<string, StoryFlagRecord>;
  timelineFlagsByKey: Record<string, StoryFlagRecord>;
  worldProgressByStorylineId: Record<
    string,
    {
      storylineId: string;
      status: StoryStatus;
      activeOutcomeSummary: string | null;
      divergedFromCanon: boolean;
      lastChoiceSummary: string | null;
      contributorCount: number;
      version: number;
    }
  >;
  processedIdempotencyKeys: string[];
  updatedAt: string;
}

export interface CanonStoryEvaluatedChoice {
  def: StoryChoiceDefinition;
  visible: boolean;
  executable: boolean;
  blockedReason: string | null;
}

export interface CanonStorySceneView {
  storyline: StorylineDefinition;
  progress: PlayerStorylineProgress;
  currentChapter: StoryChapterDefinition;
  currentScene: StorySceneDefinition;
  choices: CanonStoryEvaluatedChoice[];
  aiNarration?: { text: string; usedAI: boolean } | null;
}

export interface CanonStoryWorkspaceSnapshot {
  characterId: string;
  characterName: string;
  characterAge: number;
  currentLocationId: string;
  currentGameMinutes: number;
  dashboard: {
    mainStoryProgressPercent: number;
    activeStorylinesCount: number;
    completedStorylinesCount: number;
    personalStorylinesCount: number;
    unresolvedConsequencesCount: number;
    divergedCount: number;
  };
  storylines: Array<{
    def: StorylineDefinition;
    progress: PlayerStorylineProgress;
    prerequisitesMet: boolean;
    prerequisiteHint: string | null;
  }>;
  worldStoryStates: WorldStoryStateStore['worldProgressByStorylineId'];
  activeFlags: StoryFlagRecord[];
  consequenceExecutions: ConsequenceExecutionRecord[];
  journalEntries: StoryJournalEntry[];
  journalPage: number;
  journalTotalPages: number;
  journalTotalCount: number;
  destinyThreads: DestinyThreadSeed[];
  consistencyReport: StoryConsistencyIssue[];
}

export const STORY_CATEGORY_LABELS: Record<StoryCategory, string> = {
  MAIN_STORY: 'Cốt Truyện Chính',
  SIDE_STORY: 'Tuyển Tập Phụ',
  PERSONAL_STORY: 'Cốt Truyện Cá Nhân',
  CHARACTER_STORY: 'Hành Trình Nhân Vật',
  HISTORICAL_STORY: 'Ký Ức Lịch Sử',
  SCHOOL_STORY: 'Đời Sống Học Viện',
  MYSTERY_STORY: 'Bí Ẩn & Điều Tra',
  SOCIAL_STORY: 'Xã Hội & Danh Tiếng',
  WORLD_EVENT_STORY: 'Biến Cố Thế Giới',
  CUSTOM_STORY: 'Nhánh Tùy Biến',
};

export const STORY_STATUS_LABELS: Record<StoryStatus, string> = {
  LOCKED: 'Chưa mở khóa',
  AVAILABLE: 'Sẵn sàng khởi hành',
  IN_PROGRESS: 'Đang diễn biến',
  COMPLETED: 'Đã hoàn thành',
  FAILED: 'Thất bại',
  ABANDONED: 'Đã khép lại / Từ chối',
  BRANCHED: 'Đã rẽ nhánh',
};

export const CHOICE_TYPE_LABELS: Record<ChoiceType, string> = {
  DIALOGUE_CHOICE: 'Đối thoại',
  ACTION_CHOICE: 'Hành động',
  MORAL_CHOICE: 'Đạo đức & Lựa chọn lương tâm',
  SOCIAL_CHOICE: 'Ứng xử xã hội',
  INVESTIGATION_CHOICE: 'Điều tra & Manh mối',
  MAGICAL_CHOICE: 'Thi triển Phép thuật',
  RELATIONSHIP_CHOICE: 'Gắn kết Quan hệ',
  SECRET_CHOICE: 'Bí mật ẩn giấu',
  STRATEGIC_CHOICE: 'Chiến lược',
  NO_ACTION_CHOICE: 'Quan sát / Không can dự',
};

export const CANON_STATUS_LABELS: Record<CanonStatus, string> = {
  CANON: 'Nguyên Tác Harry Potter',
  ADAPTED_CANON: 'Chuyển Thể Giữ Tinh Thần Gốc',
  WORLD_FORKABLE: 'Có Thể Rẽ Nhánh Thế Giới',
  ORIGINAL_CHRONICLE: 'Biên Niên Sử Học Viện Ánh Trăng Đen',
};

export const CONSEQUENCE_DISPLAY_LABELS: Record<ConsequenceDisplayState, string> = {
  PENDING: 'Đang chờ kích hoạt',
  ACTIVE: 'Đang có hiệu lực',
  RESOLVED: 'Đã giải quyết',
  ROLLED_BACK: 'Đã hết hiệu lực / Hoàn tác',
  UNKNOWN_OUTCOME: 'Kết quả chưa rõ',
};

export const FLAG_SCOPE_LABELS: Record<StoryFlagScope, string> = {
  PLAYER_SCOPE: 'Tài khoản Người chơi',
  CHARACTER_SCOPE: 'Nhân vật',
  STORY_SCOPE: 'Tuyến truyện',
  WORLD_SCOPE: 'Thế giới',
  TIMELINE_SCOPE: 'Dòng thời gian',
  PARTY_SCOPE: 'Nhóm đồng hành',
};
