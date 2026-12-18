export const LORE_SCHEMA_VERSION = 2;

// ============================================================================
// 1. VERIFICATION, RELIABILITY & ACCESS CONTROL (§5, §6, §14)
// ============================================================================

export type LoreVerificationStatus =
  | 'VERIFIED'
  | 'DOCUMENTED'
  | 'DISPUTED'
  | 'RUMORED'
  | 'LEGENDARY'
  | 'UNKNOWN'
  | 'SUPPRESSED';

export type LoreTruthState =
  | 'confirmed'
  | 'debated'
  | 'legend'
  | 'unknown'
  | 'hidden';

export type LoreSecretTier = 'public' | 'restricted' | 'secret';

export type LoreWorldScope =
  | 'global'
  | 'world_specific'
  | 'personal'
  | 'shared_multiplayer';

export type LoreActorRole =
  | 'player'
  | 'group_leader'
  | 'admin'
  | 'system_internal';

// ============================================================================
// 2. STRUCTURED LORE ENTITIES (§2, §18 FUTURE HOOKS)
// ============================================================================

export type LoreEntityCategory =
  | 'world_lore'
  | 'location_lore'
  | 'character_lore'
  | 'organization_lore'
  | 'artifact_discovery_lore'
  | 'world_term';

export type WorldLoreSubType =
  | 'origin'
  | 'era_overview'
  | 'ancient_civilization'
  | 'discovery_invention'
  | 'war_crisis'
  | 'social_magic_shift'
  | 'unverified_myth';

export interface LorePerspectiveRecord {
  perspectiveId: string;
  sourceOrgOrGroupId: string;
  sourceName: string;
  stanceTitle: string;
  accountSummary: string;
  claimedStatus: LoreVerificationStatus;
  credibilityScore: number; // 0..100
}

export interface LoreDiscoveryRequirement {
  allowedMethods: DiscoveryMethod[];
  minObservation?: number;
  minOverallLevel?: number;
  requiredLocationId?: string;
  requiredNpcId?: string;
  requiredMinTrust?: number;
  prerequisiteEntityIds?: string[];
  /** Gợi ý nguồn để người chơi chủ động điều tra mà không làm lộ bí mật */
  investigationHint: string;
}

export interface LoreFutureExpansionHooks {
  /** Prompt 12: Original Character & Historical NPC Integration */
  prompt12HistoricalNpcId?: string;
  prompt12CanonAnchor?: string;
  prompt12CanonMapping?: string;
  /** Prompt 13: Destiny, Consequence & Alternate Timeline Expansion */
  prompt13DestinyThreadKey?: string;
  prompt13AlternateBranchEligible?: boolean;
  /** Prompt 14: Past Lives Journal & Reincarnation Legacy */
  prompt14PastLifeEchoTag?: string;
  prompt14LegacyWeight?: number;
}

export interface LoreEntryRecord {
  entityId: string;
  schemaVersion: number;
  category: LoreEntityCategory;
  subType: string;
  title: string;
  shortSummary: string;
  body: string;
  /** Nội dung bí mật chỉ trả về khi đã mở khóa hoặc có quyền admin/system */
  secretContent?: string;
  secretTier: LoreSecretTier;
  eraId: string;
  timeLabel: string;
  originSource: string;
  verificationStatus: LoreVerificationStatus;
  worldScope: LoreWorldScope;
  /** Liên kết trực tiếp với hệ thống đã có (không tạo trùng NPC/Map/Group) */
  linkedLocationId?: string;
  linkedNpcId?: string;
  linkedGroupId?: string;
  linkedStoryEventId?: string;
  perspectives: LorePerspectiveRecord[];
  relatedEntityIds: string[];
  tags: string[];
  discoveryRequirement?: LoreDiscoveryRequirement;
  futureHooks?: LoreFutureExpansionHooks;
  version: number;
  updatedAt: string;
}

export interface PublicLoreEntryView {
  entityId: string;
  category: LoreEntityCategory;
  subType: string;
  title: string;
  shortSummary: string;
  body: string;
  secretUnlocked: boolean;
  secretContent: string | null;
  secretTier: LoreSecretTier;
  eraId: string;
  eraName: string;
  timeLabel: string;
  originSource: string;
  verificationStatus: LoreVerificationStatus;
  worldScope: LoreWorldScope;
  linkedLocationId?: string;
  linkedNpcId?: string;
  linkedGroupId?: string;
  linkedStoryEventId?: string;
  perspectives: LorePerspectiveRecord[];
  relatedEntityIds: string[];
  tags: string[];
  investigationHint: string | null;
  playerKnowledge: PlayerLoreKnowledgeEntry | null;
  hasDynamicRevisions: boolean;
  version: number;
  updatedAt: string;
}

// ============================================================================
// 3. HISTORICAL TIMELINE ENGINE (§3)
// ============================================================================

export type EraCategory =
  | 'ancient'
  | 'medieval'
  | 'modern'
  | 'current_player'
  | 'undiscovered';

export interface HistoricalEra {
  eraId: string;
  schemaVersion: number;
  orderIndex: number;
  name: string;
  eraCategory: EraCategory;
  startTimeLabel: string;
  endTimeLabel: string;
  startYearApprox: number;
  endYearApprox: number | null;
  /** Quy đổi tương thích với WorldClock (totalGameMinutes; có thể âm cho thời kỳ cổ) */
  startWorldMinutes: number;
  endWorldMinutes: number | null;
  socialContext: string;
  magicClimate: string;
  influentialOrgIds: string[];
  keyCharacterIds: string[];
  majorEventIds: string[];
  lastingConsequences: string[];
  isExploredByDefault: boolean;
  version: number;
}

export interface HistoricalEventRecord {
  eventId: string;
  schemaVersion: number;
  eraId: string;
  title: string;
  summary: string;
  occurredTimeLabel: string;
  worldMinutes: number;
  durationLabel: string;
  durationGameMinutes: number;
  locationId: string;
  participantEntityIds: string[];
  organizationIds: string[];
  cause: string;
  recordedProgression: string;
  outcome: string;
  longTermConsequences: string;
  sourceInfo: string;
  perspectives: LorePerspectiveRecord[];
  verificationStatus: LoreVerificationStatus;
  truthState: LoreTruthState;
  secretTier: LoreSecretTier;
  secretDetail?: string;
  worldScope: LoreWorldScope;
  linkedStoryEventId?: string;
  futureHooks?: LoreFutureExpansionHooks;
  version: number;
  updatedAt: string;
}

export interface PublicHistoricalEventView {
  eventId: string;
  eraId: string;
  eraName: string;
  title: string;
  summary: string;
  occurredTimeLabel: string;
  worldMinutes: number;
  durationLabel: string;
  locationId: string;
  locationName: string;
  participantEntityIds: string[];
  organizationIds: string[];
  cause: string;
  recordedProgression: string;
  outcome: string;
  longTermConsequences: string;
  sourceInfo: string;
  perspectives: LorePerspectiveRecord[];
  verificationStatus: LoreVerificationStatus;
  truthState: LoreTruthState;
  secretTier: LoreSecretTier;
  secretUnlocked: boolean;
  secretDetail: string | null;
  isRevisedFromOriginal: boolean;
  originalOutcomeSummary: string | null;
  version: number;
  updatedAt: string;
}

// ============================================================================
// 4. LORE CONNECTION GRAPH (§4)
// ============================================================================

export const CORE_LORE_RELATION_TYPES = [
  'CREATED_BY',
  'LOCATED_AT',
  'PARTICIPATED_IN',
  'MEMBER_OF',
  'RELATED_TO',
  'CAUSED_BY',
  'RESULTED_IN',
  'DISCOVERED_AT',
  'OWNED_BY',
  'HIDDEN_BY',
  'DESCENDED_FROM',
  'CONFLICTED_WITH',
  'ALLIED_WITH',
] as const;

export type CoreLoreRelationType = (typeof CORE_LORE_RELATION_TYPES)[number];
export type LoreRelationType = CoreLoreRelationType | (string & {});

export interface LoreRelationEdge {
  relationId: string;
  sourceEntityId: string;
  targetEntityId: string;
  relationType: LoreRelationType;
  startTimeLabel?: string;
  endTimeLabel?: string;
  verificationSource: string;
  trustStatus: LoreVerificationStatus;
  secretTier: LoreSecretTier;
  worldScope: LoreWorldScope;
  note?: string;
}

export interface LoreGraphNode {
  entityId: string;
  title: string;
  kind: 'lore_entry' | 'historical_event' | 'npc' | 'location' | 'group';
  verificationStatus: LoreVerificationStatus;
  secretUnlocked: boolean;
  depth: number;
}

export interface LoreGraphSubgraph {
  rootEntityId: string;
  nodes: LoreGraphNode[];
  edges: LoreRelationEdge[];
  truncatedForBudget: boolean;
}

// ============================================================================
// 5. PLAYER DISCOVERY & KNOWLEDGE (§6)
// ============================================================================

export type DiscoveryMethod =
  | 'read_book'
  | 'research_doc'
  | 'search_ruins'
  | 'talk_npc'
  | 'ask_witness'
  | 'join_event'
  | 'solve_puzzle'
  | 'explore_secret_loc'
  | 'collect_artifact'
  | 'cross_check_sources'
  | 'complete_investigation';

export type PlayerDiscoveryState =
  | 'unseen'
  | 'known'
  | 'read_unverified'
  | 'doubted'
  | 'verified'
  | 'shared_with_others'
  | 'discovered_suppressed';

export interface PlayerLoreKnowledgeEntry {
  entityId: string;
  knowledgeState: PlayerDiscoveryState;
  discoveredVia: DiscoveryMethod[];
  consultedSourceIds: string[];
  verificationScore: number; // 0..100
  notes: string[];
  sharedToAccountIds: string[];
  firstDiscoveredAtGameMinutes: number;
  updatedAt: string;
}

// ============================================================================
// 6. DYNAMIC HISTORY, BRANCHING & REVISIONS (§7, §9, §18)
// ============================================================================

export type HistoricalBranchKind =
  | 'original'
  | 'current_world'
  | 'personal'
  | 'shared_multiplayer'
  | 'alternate';

export interface HistoricalRevisionRecord {
  revisionId: string;
  branchId: string;
  branchKind: HistoricalBranchKind;
  targetType: 'event' | 'lore_entry' | 'era' | 'relation';
  targetId: string;
  cause: string;
  actorId: string;
  actorType: 'player' | 'npc' | 'organization' | 'system';
  actorName: string;
  gameMinutes: number;
  timestamp: string;
  impactScope: 'personal' | 'local' | 'academy' | 'shared_world';
  previousStateJson: string;
  newStateJson: string;
  directConsequence: string;
  longTermConsequence: string;
  provenanceId: string;
  linkedStoryEventId?: string;
  version: number;
}

export interface PastLivesArchiveStub {
  schemaVersion: number;
  characterId: string;
  characterName: string;
  lineageTag: string;
  historicalFootprintCount: number;
  verifiedSecretCount: number;
  notableTitles: string[];
  inheritedSeedsForPrompt14: string[];
}

export interface PersonalLegacyOverview {
  characterId: string;
  characterName: string;
  totalDecisionsLogged: number;
  totalWorldChronicleEntries: number;
  personalRevisions: HistoricalRevisionRecord[];
  discoveredVerifiedCount: number;
  discoveredSecretCount: number;
  influencedNpcNames: string[];
  leftBehindArtifactsOrNotes: string[];
  npcStoriesAboutPlayer: string[];
  pastLivesStub: PastLivesArchiveStub;
}

// ============================================================================
// 7. NPC HISTORICAL KNOWLEDGE (§8)
// ============================================================================

export interface NPCHistoricalKnowledgeScope {
  npcId: string;
  knownEraIds: string[];
  knownTopicTags: string[];
  accessibleSourceIds: string[];
  witnessedEventIds: string[];
  /** Những chủ đề NPC biết nhưng có thể hiểu nhầm hoặc tin vào truyền thuyết */
  misconceptionByEntityId: Record<string, string>;
  /** Những bí mật NPC biết nhưng từ chối tiết lộ nếu chưa đủ tin cậy */
  guardedEntityIds: Record<string, { minTrust: number; refusalLine: string }>;
  biasNote: string;
}

export interface NPCLoreAnswer {
  npcId: string;
  npcName: string;
  entityId: string;
  knowsAboutSubject: boolean;
  reliability: 'authoritative' | 'partial_memory' | 'rumor_or_legend' | 'misinformed' | 'withheld_secret' | 'unknown';
  answerText: string;
  aiPolished: boolean;
  unlockedDiscoveryState?: PlayerDiscoveryState;
  referencedSource?: string;
}

// ============================================================================
// 8. PERSISTED STORES, PAGINATION, AUDIT & METRICS (§12, §13, §14)
// ============================================================================

export interface LoreAuditEntry {
  auditId: string;
  timestamp: string;
  gameMinutes: number;
  actorId: string;
  actorRole: LoreActorRole;
  action: string;
  targetId: string;
  status: 'allowed' | 'rejected' | 'idempotent_skip' | 'migrated' | 'restored';
  detail: string;
}

export interface GlobalLoreCatalogState {
  schemaVersion: number;
  version: number;
  erasById: Record<string, HistoricalEra>;
  entriesById: Record<string, LoreEntryRecord>;
  eventsById: Record<string, HistoricalEventRecord>;
  relationsById: Record<string, LoreRelationEdge>;
  customRelationLabels: Record<string, string>;
  updatedAt: string;
}

export interface SharedLoreStore {
  schemaVersion: number;
  version: number;
  revisions: HistoricalRevisionRecord[];
  sharedDiscoveriesByEntityId: Record<
    string,
    {
      firstDiscoveredByAccountId: string;
      firstDiscoveredByName: string;
      discovererAccountIds: string[];
      sharedAt: string;
    }
  >;
  processedIdempotencyKeys: string[];
  auditLog: LoreAuditEntry[];
  updatedAt: string;
}

export interface PersonalLoreStore {
  schemaVersion: number;
  characterId: string;
  ownerPlayerId: string;
  knowledgeByEntityId: Record<string, PlayerLoreKnowledgeEntry>;
  exploredEraIds: string[];
  personalRevisions: HistoricalRevisionRecord[];
  alternateBranches: Record<string, HistoricalRevisionRecord[]>;
  processedIdempotencyKeys: string[];
  auditLog: LoreAuditEntry[];
  updatedAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasMore: boolean;
  queryTimeMs: number;
  cacheHit: boolean;
}

export interface LoreQueryMetrics {
  lastQueryMs: number;
  avgQueryMs: number;
  totalQueries: number;
  cacheHits: number;
  cacheMisses: number;
  cacheEntryCount: number;
  cacheMaxEntries: number;
  estimatedMemoryKb: number;
}

export interface LoreBackupSnapshot {
  backupVersion: number;
  createdAt: string;
  checksum: string;
  globalCatalog: GlobalLoreCatalogState;
  sharedStore: SharedLoreStore;
  personalStore?: PersonalLoreStore;
}
