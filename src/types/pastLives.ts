export const PAST_LIVES_SCHEMA_VERSION = 1;

// ============================================================================
// 1. PAST LIFE IDENTITY & CONTINUITY (§III & §IV)
// ============================================================================

export type PastLifeStatus =
  | 'ACTIVE'
  | 'COMPLETED'
  | 'HISTORICAL'
  | 'UNKNOWN'
  | 'SEALED'
  | 'LOST';

export type PastLifePrivacyScope =
  | 'PRIVATE_OWNER'
  | 'SHARED_FAMILY'
  | 'PUBLIC_HISTORICAL'
  | 'WORLD_CANON';

export type ContinuityModel =
  | 'REINCARNATION'
  | 'SPIRITUAL_ECHO'
  | 'ANCESTRAL_LEGACY'
  | 'MAGICAL_RESONANCE'
  | 'UNKNOWN_CONTINUITY';

export type TimelineRelationKind =
  | 'SAME_TIMELINE'
  | 'OTHER_TIMELINE'
  | 'ALTERNATE_HISTORY_BRANCH'
  | 'LEGEND_OR_HYPOTHESIS';

export interface PastLifeRelationshipSummary {
  npcId?: string;
  name: string;
  relationLabel: string;
  didNotAutoCarryNote: string;
}

export interface PastLifeProfile {
  pastLifeId: string;
  characterId: string | null;
  continuityId: string | null;
  ownerPlayerId: string;
  fullName: string;
  gender: string;
  appearanceSummary: string;
  familySummary: string;
  bloodlineId: string | null;
  bloodlineLabel: string;
  eraId: string;
  eraLabel: string;
  birthPlace: string;
  hogwartsHouse: string | null;
  occupation: string;
  magicalAbilities: string[];
  relationships: PastLifeRelationshipSummary[];
  majorEvents: string[];
  achievements: string[];
  mistakes: string[];
  secrets: string[];
  endOfLifeCause: string | null;
  timelineId: string;
  timelineRelation: TimelineRelationKind;
  journalId: string;
  status: PastLifeStatus;
  privacyScope: PastLifePrivacyScope;
  isPlayerCharacterOrigin: boolean;
  worldMinutesStart: number;
  worldMinutesEnd: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface LifeContinuity {
  continuityId: string;
  ownerPlayerId: string;
  model: ContinuityModel;
  title: string;
  loreExplanation: string;
  orderedPastLifeIds: string[];
  linkedCharacterIds: string[];
  isConfirmedByPlayerOrLore: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// 2. REINCARNATION ENGINE (§V)
// ============================================================================

export type ReincarnationTriggerType =
  | 'END_OF_LIFE'
  | 'PLAYER_CONFIRMED_REBIRTH'
  | 'STORY_THRESHOLD'
  | 'MAGICAL_EVENT'
  | 'LORE_MECHANISM';

export interface ReincarnationRecord {
  reincarnationId: string;
  ownerPlayerId: string;
  previousCharacterId: string;
  previousCharacterName: string;
  previousPastLifeId: string;
  newCharacterId: string;
  newCharacterName: string;
  continuityId: string | null;
  continuityModel: ContinuityModel;
  triggerType: ReincarnationTriggerType;
  timelineId: string;
  playerConfirmed: boolean;
  finalLifeNotes: string;
  inheritedLegacyIds: string[];
  relationBetweenLives: string;
  idempotencyKey: string;
  createdAt: string;
}

// ============================================================================
// 3. PAST LIVES JOURNAL (§VI)
// ============================================================================

export type JournalSectionType =
  | 'LIFE_OVERVIEW'
  | 'PERSONAL_MEMORIES'
  | 'MAGICAL_MEMORIES'
  | 'MAJOR_DECISIONS'
  | 'UNFINISHED_BUSINESS'
  | 'FINAL_MEMORIES';

export type MemoryAuthenticity =
  | 'AUTHENTIC'
  | 'DISTORTED'
  | 'LEGEND'
  | 'UNVERIFIED_CLAIM';

export interface PastLifeJournalEntry {
  entryId: string;
  pastLifeId: string;
  characterId: string | null;
  ownerPlayerId: string;
  section: JournalSectionType;
  title: string;
  content: string;
  eraId: string;
  timelineId: string;
  eventCategory: string;
  sourceOrigin: string;
  sourceRecordId: string | null;
  authenticity: MemoryAuthenticity;
  isBookmarked: boolean;
  privacyScope: PastLifePrivacyScope;
  occurredGameMinutes: number;
  createdAt: string;
}

export interface JournalQueryFilters {
  pastLifeId?: string | 'all';
  eraId?: string | 'all';
  timelineId?: string | 'all';
  section?: JournalSectionType | 'all';
  eventCategory?: string | 'all';
  searchQuery?: string;
  bookmarkedOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface PaginatedJournalResult {
  items: PastLifeJournalEntry[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

// ============================================================================
// 4. CROSS-LIFE MEMORY & DISCOVERY (§VII)
// ============================================================================

export type CrossLifeMemoryState =
  | 'LOCKED'
  | 'FRAGMENTED'
  | 'UNCERTAIN'
  | 'RECOGNIZED'
  | 'VERIFIED'
  | 'SUPPRESSED';

export type MemoryDiscoveryTrigger =
  | 'DREAM'
  | 'DEJA_VU'
  | 'FLEETING_FLASH'
  | 'EMOTIONAL_REACTION'
  | 'FAMILIAR_PLACE'
  | 'HISTORICAL_ARTIFACT'
  | 'ANCIENT_DOCUMENT'
  | 'SPELL_RESONANCE'
  | 'MAGICAL_RESEARCH'
  | 'SPECIAL_EVENT'
  | 'NPC_KNOWLEDGE';

export interface CrossLifeMemory {
  memoryId: string;
  ownerPlayerId: string;
  targetCharacterId: string;
  pastLifeId: string;
  title: string;
  fragmentSummary: string;
  fullVerifiedNarrative: string;
  distortedVariant?: string;
  sourceOrigin: string;
  discoveryTrigger: MemoryDiscoveryTrigger;
  unlockConditionSummary: string;
  unlockRequirements?: {
    minOverallLevel?: number;
    requiredLocationId?: string;
    requiredNpcId?: string;
    requiredLoreEntityId?: string;
    requiredFlagKey?: string;
  };
  state: CrossLifeMemoryState;
  authenticity: MemoryAuthenticity;
  completenessPct: number;
  reliabilityScore: number;
  timelineId: string;
  timelineRelation: TimelineRelationKind;
  discoveredAtIso: string | null;
  discoveredGameMinutes: number | null;
  gameplayImpactNote: string | null;
  playerChoiceResponse: 'UNDECIDED' | 'ACKNOWLEDGED' | 'QUESTIONED' | 'REJECTED';
  aiAdvisoryNote?: string | null;
  privacyScope: PastLifePrivacyScope;
}

// ============================================================================
// 5. LEGACY & BLOODLINE / FAMILY HISTORY (§VIII & §IX)
// ============================================================================

export type LegacyCategory =
  | 'PERSONAL_LEGACY'
  | 'FAMILY_LEGACY'
  | 'MAGICAL_LEGACY'
  | 'SOCIAL_LEGACY'
  | 'HISTORICAL_LEGACY';

export type LegacyAccessState =
  | 'UNCLAIMED'
  | 'ELIGIBLE'
  | 'INHERITED'
  | 'DECLINED'
  | 'CONTESTED'
  | 'SEALED';

export interface LegacyRecord {
  legacyId: string;
  ownerPlayerId: string;
  originPastLifeId: string;
  originCharacterName: string;
  category: LegacyCategory;
  privacyScope: PastLifePrivacyScope;
  title: string;
  description: string;
  artifactOrLoreId?: string | null;
  curseOrOathNote?: string | null;
  inheritanceConditionSummary: string;
  requiredBloodlineId?: string | null;
  requiredMinOverallLevel?: number;
  requiredLoreVerified?: string | null;
  accessState: LegacyAccessState;
  authenticity: MemoryAuthenticity;
  claimedByCharacterId: string | null;
  timelineId: string;
  consequenceHookNote?: string | null;
  updatedAt: string;
}

export type FamilyRelationKind =
  | 'BLOODLINE'
  | 'ADOPTIVE'
  | 'MARRIAGE'
  | 'HEIRSHIP'
  | 'REINCARNATION_LINK'
  | 'SPIRITUAL_MAGICAL_BOND';

export interface BloodlineNode {
  memberId: string;
  fullName: string;
  generationIndex: number;
  eraId: string;
  relationKind: FamilyRelationKind;
  parentMemberIds: string[];
  spouseMemberIds: string[];
  linkedPastLifeId?: string | null;
  linkedCharacterId?: string | null;
  isLiving: boolean;
  bloodlineTraitOrNote: string;
}

export interface BloodlineRecord {
  bloodlineId: string;
  ownerPlayerId: string;
  familyName: string;
  crestMotto: string;
  privacyScope: PastLifePrivacyScope;
  traditions: string[];
  familySecrets: string[];
  familyCursesOrOaths: string[];
  historicalEventsImpactingFamily: string[];
  members: BloodlineNode[];
  sharedWithPlayerIds: string[];
  updatedAt: string;
}

// ============================================================================
// 6. UNFINISHED BUSINESS, NPC KNOWLEDGE & TIMELINE LINKS (§VI.5, §X, §XI)
// ============================================================================

export type UnfinishedBusinessKind =
  | 'UNFULFILLED_PROMISE'
  | 'UNSOLVED_SECRET'
  | 'PAST_DEBT'
  | 'OLD_RIVALRY'
  | 'UNFINISHED_QUEST'
  | 'ANCESTRAL_CURSE';

export type UnfinishedBusinessStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'RESOLVED_BY_PLAYER'
  | 'DECLINED_BY_PLAYER'
  | 'BROKEN_CURSE';

export interface UnfinishedBusinessItem {
  itemId: string;
  pastLifeId: string;
  originCharacterName: string;
  kind: UnfinishedBusinessKind;
  title: string;
  summary: string;
  linkedNpcId?: string | null;
  linkedTimelineId: string;
  status: UnfinishedBusinessStatus;
  playerResolutionNote?: string | null;
  updatedAt: string;
}

export type NpcEpistemicStatus =
  | 'KNOWN_FACT'
  | 'BELIEVED'
  | 'HEARSAY'
  | 'SPECULATION'
  | 'UNAWARE';

export interface NpcPastLifeKnowledgeRecord {
  recordId: string;
  npcId: string;
  npcName: string;
  pastLifeId: string;
  epistemicStatus: NpcEpistemicStatus;
  knowledgeSource:
    | 'MET_IN_HISTORY'
    | 'GENEALOGY_RESEARCH'
    | 'ANCIENT_DOCUMENT'
    | 'SPECIAL_ABILITY'
    | 'LEGEND'
    | 'TOLD_BY_OTHER'
    | 'NONE';
  knownSummary: string;
  requiredEvidenceToRecognizePresent: string;
  hasRecognizedPresentCharacter: boolean;
  /** Bất biến §X: quan hệ tiền kiếp KHÔNG bao giờ tự chuyển thành quan hệ hiện tại */
  doesPastRelationAutoCarry: false;
}

export interface LifeTimelineLink {
  linkId: string;
  pastLifeId: string;
  characterId: string;
  timelineId: string;
  timelineName: string;
  relationKind: TimelineRelationKind;
  verifiedOrigin: boolean;
  note: string;
}

// ============================================================================
// 7. STORE, BACKUP, AUDIT LOG & SNAPSHOT (§XV–XVII)
// ============================================================================

export interface PastLifeAuditEntry {
  auditId: string;
  actorId: string;
  action: string;
  targetId: string;
  status: 'ALLOWED' | 'REJECTED' | 'ROLLED_BACK';
  detail: string;
  timestampIso: string;
}

export interface PastLifeBackupSnapshot {
  backupId: string;
  label: string;
  characterId: string;
  version: number;
  checksum: string;
  storePayloadJson: string;
  createdAt: string;
}

export interface PastLivesStore {
  schemaVersion: number;
  characterId: string;
  ownerPlayerId: string;
  hasActivatedPastLivesSystem: boolean;
  continuitiesById: Record<string, LifeContinuity>;
  pastLivesById: Record<string, PastLifeProfile>;
  journalIndexById: Record<string, PastLifeJournalEntry>;
  memoriesById: Record<string, CrossLifeMemory>;
  legaciesById: Record<string, LegacyRecord>;
  bloodlinesById: Record<string, BloodlineRecord>;
  unfinishedBusinessById: Record<string, UnfinishedBusinessItem>;
  npcKnowledgeById: Record<string, NpcPastLifeKnowledgeRecord>;
  timelineLinks: LifeTimelineLink[];
  reincarnationHistory: ReincarnationRecord[];
  backups: PastLifeBackupSnapshot[];
  processedIdempotencyKeys: string[];
  auditLog: PastLifeAuditEntry[];
  version: number;
  updatedAt: string;
}

export interface PastLivesDashboardSnapshot {
  characterId: string;
  characterName: string;
  hasPastLivesData: boolean;
  continuities: LifeContinuity[];
  pastLives: PastLifeProfile[];
  memories: CrossLifeMemory[];
  legacies: LegacyRecord[];
  bloodlines: BloodlineRecord[];
  unfinishedBusiness: UnfinishedBusinessItem[];
  npcKnowledge: NpcPastLifeKnowledgeRecord[];
  timelineLinks: LifeTimelineLink[];
  reincarnationHistory: ReincarnationRecord[];
  backupsCount: number;
  recentAudit: PastLifeAuditEntry[];
  totalJournalCount: number;
}

// ============================================================================
// 8. VIETNAMESE LABELS
// ============================================================================

export const PAST_LIFE_STATUS_LABELS: Record<PastLifeStatus, string> = {
  ACTIVE: 'Đang sống',
  COMPLETED: 'Đã hoàn tất cuộc đời',
  HISTORICAL: 'Đời sống lịch sử được ghi nhận',
  UNKNOWN: 'Chưa xác định đầy đủ',
  SEALED: 'Thông tin đang bị phong ấn',
  LOST: 'Ký ức / dữ liệu thất lạc',
};

export const CONTINUITY_MODEL_LABELS: Record<ContinuityModel, string> = {
  REINCARNATION: 'Luân Hồi Linh Hồn (Reincarnation)',
  SPIRITUAL_ECHO: 'Dư Âm Tinh Thần (Spiritual Echo)',
  ANCESTRAL_LEGACY: 'Di Sản Huyết Thống (Ancestral Legacy)',
  MAGICAL_RESONANCE: 'Cộng Hưởng Phép Thuật (Magical Resonance)',
  UNKNOWN_CONTINUITY: 'Liên Kết Chưa Xác Định',
};

export const MEMORY_STATE_LABELS: Record<CrossLifeMemoryState, string> = {
  LOCKED: 'Chưa khám phá',
  FRAGMENTED: 'Mảnh ký ức rời rạc',
  UNCERTAIN: 'Chưa xác minh thực hư',
  RECOGNIZED: 'Đã nhận ra manh mối',
  VERIFIED: 'Đã xác thực có bằng chứng',
  SUPPRESSED: 'Bị phong ấn / che giấu',
};

export const LEGACY_CATEGORY_LABELS: Record<LegacyCategory, string> = {
  PERSONAL_LEGACY: 'Di Sản Cá Nhân',
  FAMILY_LEGACY: 'Di Sản Gia Tộc & Huyết Thống',
  MAGICAL_LEGACY: 'Di Sản Phép Thuật & Cổ Vật',
  SOCIAL_LEGACY: 'Di Sản Xã Hội & Danh Tiếng',
  HISTORICAL_LEGACY: 'Dấu Ấn Lịch Sử Thế Giới',
};

export const LEGACY_ACCESS_LABELS: Record<LegacyAccessState, string> = {
  UNCLAIMED: 'Chưa ai tiếp nhận',
  ELIGIBLE: 'Đủ điều kiện xem xét thừa kế',
  INHERITED: 'Đã được tiếp nhận',
  DECLINED: 'Người chơi đã từ chối',
  CONTESTED: 'Đang có tranh chấp quyền kế thừa',
  SEALED: 'Bị niêm phong chờ giải ấn',
};

export const FAMILY_RELATION_LABELS: Record<FamilyRelationKind, string> = {
  BLOODLINE: 'Quan hệ huyết thống',
  ADOPTIVE: 'Quan hệ nhận nuôi',
  MARRIAGE: 'Quan hệ hôn nhân',
  HEIRSHIP: 'Quan hệ kế thừa danh vị',
  REINCARNATION_LINK: 'Liên kết luân hồi (khác huyết thống)',
  SPIRITUAL_MAGICAL_BOND: 'Gắn kết tinh thần / phép thuật',
};

export const NPC_EPISTEMIC_LABELS: Record<NpcEpistemicStatus, string> = {
  KNOWN_FACT: 'Thực sự biết (có chứng cứ/từng gặp)',
  BELIEVED: 'Tin là đúng',
  HEARSAY: 'Nghe kể qua người khác',
  SPECULATION: 'Chỉ là suy đoán',
  UNAWARE: 'Hoàn toàn không biết',
};

export const JOURNAL_SECTION_LABELS: Record<JournalSectionType, string> = {
  LIFE_OVERVIEW: 'Tổng Quan Cuộc Đời',
  PERSONAL_MEMORIES: 'Kỷ Niệm Cá Nhân',
  MAGICAL_MEMORIES: 'Ký ức Phép Thuật & Phát Minh',
  MAJOR_DECISIONS: 'Quyết Định Trọng Đại',
  UNFINISHED_BUSINESS: 'Việc Còn Dang Dở',
  FINAL_MEMORIES: 'Ký Ức Cuối Đời',
};
