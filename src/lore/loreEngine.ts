import type { AIManager } from '../ai/aiManager';
import { GAME_CONFIG } from '../config/systemConfig';
import { createInitialGroups } from '../livingWorld/livingWorldCatalog';
import type { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import type { NPCManager } from '../npc/npcManager';
import type { ProgressionManager } from '../progression/progressionManager';
import type { RelationshipManager } from '../relationship/relationshipManager';
import { makeDirectionalKey } from '../relationship/relationshipRules';
import type { DataManager } from '../storage/dataManager';
import type { StorageAdapter } from '../storage/storageAdapter';
import type { EventEngine } from '../story/eventEngine';
import { IntegrityTransactionGuard } from '../story/integrityTransactionGuard';
import type { WizardCharacter } from '../types/character';
import type { LivingGroupRecord } from '../types/livingWorld';
import {
  LORE_SCHEMA_VERSION,
  type DiscoveryMethod,
  type EraCategory,
  type GlobalLoreCatalogState,
  type HistoricalBranchKind,
  type HistoricalEra,
  type HistoricalEventRecord,
  type HistoricalRevisionRecord,
  type LoreActorRole,
  type LoreAuditEntry,
  type LoreBackupSnapshot,
  type LoreEntityCategory,
  type LoreEntryRecord,
  type LoreGraphSubgraph,
  type LoreQueryMetrics,
  type LoreRelationEdge,
  type LoreRelationType,
  type LoreSecretTier,
  type LoreTruthState,
  type LoreVerificationStatus,
  type NPCLoreAnswer,
  type PaginatedResult,
  type PastLivesArchiveStub,
  type PersonalLegacyOverview,
  type PersonalLoreStore,
  type PlayerDiscoveryState,
  type PlayerLoreKnowledgeEntry,
  type PublicHistoricalEventView,
  type PublicLoreEntryView,
  type SharedLoreStore,
} from '../types/lore';
import type { NPCStaticProfile } from '../types/npc';
import type { StorageOperationResult } from '../types/worldEngine';
import type { WorldLocation } from '../types/worldMap';
import { WORLD_LOCATIONS, getLocationById } from '../world/worldCatalog';
import type { WorldManager } from '../world/worldManager';
import {
  INITIAL_ERAS,
  INITIAL_HISTORICAL_EVENTS,
  INITIAL_LORE_ENTRIES,
  INITIAL_LORE_RELATIONS,
} from './loreCatalog';
import {
  findDirectRelationPaths,
  getRelationTypeLabel,
  isSecretUnlockedForPlayer,
  queryBoundedSubgraph,
  type LoreGraphLookupContext,
} from './loreGraph';
import { LoreNarrator, type LoreNarrationResponse } from './loreNarrator';
import { evaluateNpcLoreQuery } from './loreNpcKnowledge';

const LORE_GLOBAL_CATALOG_KEY = 'wizarding_legacy_lore_global_v2';
const LORE_SHARED_STORE_KEY = 'wizarding_legacy_lore_shared_v2';
const LEGACY_V1_LORE_KEY = 'wizarding_legacy_lore_v1';
const MAX_CACHE_ENTRIES = 40;
const MAX_AUDIT_LOG_ENTRIES = 120;
const MAX_REVISIONS_PER_SCOPE = 150;

function getPersonalLoreDomainKey(characterId: string): string {
  return `char_lore_discovery_v2:${characterId}`;
}

function getFullScopedStorageKey(playerId: string, domainKey: string): string {
  return `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:${playerId}:${domainKey}`;
}

export function computeSimpleChecksum(raw: string): string {
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function estimateObjectBytes(obj: unknown): number {
  try {
    return JSON.stringify(obj).length * 2;
  } catch {
    return 0;
  }
}

export interface LoreEngineOptions {
  dataManager: DataManager;
  storageAdapter: StorageAdapter;
  aiManager: AIManager;
  worldManager: WorldManager;
  npcManager: NPCManager;
  relationshipManager: RelationshipManager;
  progressionManager?: ProgressionManager;
  eventEngine?: EventEngine;
  livingWorldEngine?: LivingWorldEngine;
}

export class LoreEngine {
  private readonly dataManager: DataManager;
  private readonly storageAdapter: StorageAdapter;
  private readonly worldManager: WorldManager;
  private readonly npcManager: NPCManager;
  private readonly relationshipManager: RelationshipManager;
  private readonly progressionManager?: ProgressionManager;
  private readonly eventEngine?: EventEngine;
  private readonly livingWorldEngine?: LivingWorldEngine;
  private readonly narrator: LoreNarrator;
  private readonly txGuard: IntegrityTransactionGuard;

  private readonly locks = new Map<string, Promise<unknown>>();
  private globalCache: GlobalLoreCatalogState | null = null;
  private sharedCache: SharedLoreStore | null = null;
  private readonly queryCache = new Map<string, { value: unknown; touchedAt: number }>();
  private recoveryNotice: string | null = null;
  private metrics: LoreQueryMetrics = {
    lastQueryMs: 0,
    avgQueryMs: 0,
    totalQueries: 0,
    cacheHits: 0,
    cacheMisses: 0,
    cacheEntryCount: 0,
    cacheMaxEntries: MAX_CACHE_ENTRIES,
    estimatedMemoryKb: 0,
  };

  constructor(options: LoreEngineOptions) {
    this.dataManager = options.dataManager;
    this.storageAdapter = options.storageAdapter;
    this.worldManager = options.worldManager;
    this.npcManager = options.npcManager;
    this.relationshipManager = options.relationshipManager;
    this.progressionManager = options.progressionManager;
    this.eventEngine = options.eventEngine;
    this.livingWorldEngine = options.livingWorldEngine;
    this.narrator = new LoreNarrator(options.aiManager);
    this.txGuard = new IntegrityTransactionGuard(options.storageAdapter);
  }

  getRecoveryNotice(): string | null {
    return this.recoveryNotice;
  }

  getMetrics(): LoreQueryMetrics {
    return {
      ...this.metrics,
      cacheEntryCount: this.queryCache.size,
      estimatedMemoryKb: Math.round(
        (estimateObjectBytes(this.globalCache) +
          estimateObjectBytes(this.sharedCache) +
          estimateObjectBytes(Array.from(this.queryCache.values()))) /
          1024
      ),
    };
  }

  invalidateQueryCache(): void {
    this.queryCache.clear();
    this.metrics.cacheEntryCount = 0;
  }

  clearAllCachesForTest(): void {
    this.globalCache = null;
    this.sharedCache = null;
    this.invalidateQueryCache();
  }

  private getCached<T>(key: string): T | null {
    const hit = this.queryCache.get(key);
    if (!hit) {
      return null;
    }
    this.queryCache.delete(key);
    this.queryCache.set(key, { value: hit.value, touchedAt: Date.now() });
    return hit.value as T;
  }

  private setCached(key: string, value: unknown): void {
    if (this.queryCache.has(key)) {
      this.queryCache.delete(key);
    } else if (this.queryCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.queryCache.keys().next().value;
      if (oldestKey) {
        this.queryCache.delete(oldestKey);
      }
    }
    this.queryCache.set(key, { value, touchedAt: Date.now() });
    this.metrics.cacheEntryCount = this.queryCache.size;
  }

  private recordTiming(startedAtMs: number, cacheHit: boolean): number {
    const elapsed = Math.max(0, Date.now() - startedAtMs);
    this.metrics.totalQueries += 1;
    this.metrics.lastQueryMs = elapsed;
    if (cacheHit) {
      this.metrics.cacheHits += 1;
    } else {
      this.metrics.cacheMisses += 1;
    }
    const n = this.metrics.totalQueries;
    this.metrics.avgQueryMs = Number(
      (((this.metrics.avgQueryMs * (n - 1)) + elapsed) / n).toFixed(2)
    );
    return elapsed;
  }

  async runWithLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(lockKey) ?? Promise.resolve();
    const run = prev.then(
      () => task(),
      () => task()
    );
    this.locks.set(lockKey, run);
    try {
      return await run;
    } finally {
      if (this.locks.get(lockKey) === run) {
        this.locks.delete(lockKey);
      }
    }
  }

  private createDefaultGlobalCatalog(): GlobalLoreCatalogState {
    const erasById: Record<string, HistoricalEra> = {};
    for (const era of INITIAL_ERAS) {
      erasById[era.eraId] = { ...era };
    }
    const entriesById: Record<string, LoreEntryRecord> = {};
    for (const entry of INITIAL_LORE_ENTRIES) {
      entriesById[entry.entityId] = {
        ...entry,
        perspectives: entry.perspectives.map((p) => ({ ...p })),
        relatedEntityIds: [...entry.relatedEntityIds],
        tags: [...entry.tags],
      };
    }
    const eventsById: Record<string, HistoricalEventRecord> = {};
    for (const ev of INITIAL_HISTORICAL_EVENTS) {
      eventsById[ev.eventId] = {
        ...ev,
        participantEntityIds: [...ev.participantEntityIds],
        organizationIds: [...ev.organizationIds],
        perspectives: ev.perspectives.map((p) => ({ ...p })),
      };
    }
    const relationsById: Record<string, LoreRelationEdge> = {};
    for (const rel of INITIAL_LORE_RELATIONS) {
      relationsById[rel.relationId] = { ...rel };
    }
    return {
      schemaVersion: LORE_SCHEMA_VERSION,
      version: 1,
      erasById,
      entriesById,
      eventsById,
      relationsById,
      customRelationLabels: {},
      updatedAt: new Date().toISOString(),
    };
  }

  private createDefaultSharedStore(): SharedLoreStore {
    return {
      schemaVersion: LORE_SCHEMA_VERSION,
      version: 1,
      revisions: [],
      sharedDiscoveriesByEntityId: {},
      processedIdempotencyKeys: [],
      auditLog: [],
      updatedAt: new Date().toISOString(),
    };
  }

  private createDefaultPersonalStore(characterId: string, ownerPlayerId: string): PersonalLoreStore {
    return {
      schemaVersion: LORE_SCHEMA_VERSION,
      characterId,
      ownerPlayerId,
      knowledgeByEntityId: {
        // Tân học viên mới nhập học biết các tri thức nền công khai cơ bản của học viện
        lore_loc_academy_moonshadow: {
          entityId: 'lore_loc_academy_moonshadow',
          knowledgeState: 'known',
          discoveredVia: ['read_book'],
          consultedSourceIds: ['Thư nhập học Học Viện'],
          verificationScore: 60,
          notes: ['Biết lịch sử tổng quan khi nhận thư nhập học.'],
          sharedToAccountIds: [],
          firstDiscoveredAtGameMinutes: 0,
          updatedAt: new Date().toISOString(),
        },
        lore_term_world_clock_cycle: {
          entityId: 'lore_term_world_clock_cycle',
          knowledgeState: 'verified',
          discoveredVia: ['read_book'],
          consultedSourceIds: ['Niên giám Học viện'],
          verificationScore: 100,
          notes: ['Khái niệm lịch chuẩn Kỷ Nguyên Nguyệt Ảnh.'],
          sharedToAccountIds: [],
          firstDiscoveredAtGameMinutes: 0,
          updatedAt: new Date().toISOString(),
        },
      },
      exploredEraIds: INITIAL_ERAS.filter((e) => e.isExploredByDefault).map((e) => e.eraId),
      personalRevisions: [],
      alternateBranches: {},
      processedIdempotencyKeys: [],
      auditLog: [],
      updatedAt: new Date().toISOString(),
    };
  }

  private appendAudit(
    log: LoreAuditEntry[],
    entry: Omit<LoreAuditEntry, 'auditId' | 'timestamp'>
  ): LoreAuditEntry[] {
    const next: LoreAuditEntry[] = [
      ...log,
      {
        ...entry,
        auditId: `laud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
      },
    ];
    return next.slice(-MAX_AUDIT_LOG_ENTRIES);
  }

  /**
   * Tự động di chuyển dữ liệu v1 cũ (nếu có) sang v2 tách lớp an toàn, giữ nguyên dữ liệu đã mở khóa.
   */
  async migrateLegacyStoresIfNeeded(): Promise<boolean> {
    const v1Res = await this.storageAdapter.getItem(LEGACY_V1_LORE_KEY);
    if (!v1Res.ok || !v1Res.data) {
      return false;
    }

    try {
      const parsed = JSON.parse(v1Res.data) as {
        schemaVersion?: number;
        entriesById?: Record<string, LoreEntryRecord>;
        revisions?: HistoricalRevisionRecord[];
      };
      const globalCatalog = await this.ensureGlobalCatalogLoaded();
      const sharedStore = await this.ensureSharedStoreLoaded();

      if (parsed.entriesById && typeof parsed.entriesById === 'object') {
        for (const [id, item] of Object.entries(parsed.entriesById)) {
          if (item && item.entityId && !globalCatalog.entriesById[id]) {
            globalCatalog.entriesById[id] = { ...item, schemaVersion: LORE_SCHEMA_VERSION };
          }
        }
      }
      if (Array.isArray(parsed.revisions)) {
        for (const rev of parsed.revisions) {
          if (rev && rev.revisionId && !sharedStore.revisions.some((r) => r.revisionId === rev.revisionId)) {
            sharedStore.revisions.push(rev);
          }
        }
      }

      sharedStore.auditLog = this.appendAudit(sharedStore.auditLog, {
        gameMinutes: 0,
        actorId: 'system_migration',
        actorRole: 'system_internal',
        action: 'migrate_lore_v1_to_v2',
        targetId: LEGACY_V1_LORE_KEY,
        status: 'migrated',
        detail: 'Di chuyển an toàn dữ liệu Lore v1 sang kiến trúc tách lớp v2.',
      });

      await this.txGuard.executeAtomicWrites([
        { key: LORE_GLOBAL_CATALOG_KEY, value: JSON.stringify(globalCatalog) },
        { key: LORE_SHARED_STORE_KEY, value: JSON.stringify(sharedStore) },
      ]);
      await this.storageAdapter.removeItem(LEGACY_V1_LORE_KEY);
      this.globalCache = globalCatalog;
      this.sharedCache = sharedStore;
      this.invalidateQueryCache();
      return true;
    } catch {
      this.recoveryNotice = 'Dữ liệu Lore cũ (v1) bị sai định dạng; hệ thống đã giữ nguyên kho chuẩn v2.';
      return false;
    }
  }

  async ensureGlobalCatalogLoaded(): Promise<GlobalLoreCatalogState> {
    if (this.globalCache) {
      return this.globalCache;
    }
    const res = await this.storageAdapter.getItem(LORE_GLOBAL_CATALOG_KEY);
    if (res.ok && res.data) {
      try {
        const parsed = JSON.parse(res.data) as Partial<GlobalLoreCatalogState>;
        if (parsed && parsed.erasById && parsed.entriesById && parsed.eventsById && parsed.relationsById) {
          const base = this.createDefaultGlobalCatalog();
          this.globalCache = {
            schemaVersion: LORE_SCHEMA_VERSION,
            version: typeof parsed.version === 'number' ? parsed.version : 1,
            erasById: { ...base.erasById, ...parsed.erasById },
            entriesById: { ...base.entriesById, ...parsed.entriesById },
            eventsById: { ...base.eventsById, ...parsed.eventsById },
            relationsById: { ...base.relationsById, ...parsed.relationsById },
            customRelationLabels: parsed.customRelationLabels ?? {},
            updatedAt: parsed.updatedAt ?? new Date().toISOString(),
          };
          return this.globalCache;
        }
      } catch {
        this.recoveryNotice = 'Kho tri thức Lore gốc bị lỗi JSON và đã tự động khôi phục từ chuẩn.';
      }
    }

    const fresh = this.createDefaultGlobalCatalog();
    this.globalCache = fresh;
    await this.storageAdapter.setItem(LORE_GLOBAL_CATALOG_KEY, JSON.stringify(fresh));
    return fresh;
  }

  async ensureSharedStoreLoaded(): Promise<SharedLoreStore> {
    if (this.sharedCache) {
      return this.sharedCache;
    }
    const res = await this.storageAdapter.getItem(LORE_SHARED_STORE_KEY);
    if (res.ok && res.data) {
      try {
        const parsed = JSON.parse(res.data) as Partial<SharedLoreStore>;
        if (parsed && Array.isArray(parsed.revisions)) {
          this.sharedCache = {
            schemaVersion: LORE_SCHEMA_VERSION,
            version: typeof parsed.version === 'number' ? parsed.version : 1,
            revisions: parsed.revisions.slice(-MAX_REVISIONS_PER_SCOPE),
            sharedDiscoveriesByEntityId: parsed.sharedDiscoveriesByEntityId ?? {},
            processedIdempotencyKeys: Array.isArray(parsed.processedIdempotencyKeys)
              ? parsed.processedIdempotencyKeys.slice(-200)
              : [],
            auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog.slice(-MAX_AUDIT_LOG_ENTRIES) : [],
            updatedAt: parsed.updatedAt ?? new Date().toISOString(),
          };
          return this.sharedCache;
        }
      } catch {
        this.recoveryNotice = 'Kho lịch sử chia sẻ gặp lỗi định dạng và đã được khôi phục an toàn.';
      }
    }

    const fresh = this.createDefaultSharedStore();
    this.sharedCache = fresh;
    await this.storageAdapter.setItem(LORE_SHARED_STORE_KEY, JSON.stringify(fresh));
    return fresh;
  }

  async loadPersonalLoreStore(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string
  ): Promise<StorageOperationResult<PersonalLoreStore>> {
    if (!actorPlayerId || actorPlayerId !== targetOwnerId) {
      return {
        ok: false,
        error: 'Từ chối truy cập Nhật Ký Tri Thức & Khám Phá của người chơi khác.',
      };
    }

    const res = await this.dataManager.loadScopedData<PersonalLoreStore>(
      actorPlayerId,
      targetOwnerId,
      getPersonalLoreDomainKey(characterId)
    );

    if (res.ok && res.data && typeof res.data === 'object' && res.data.knowledgeByEntityId) {
      const base = this.createDefaultPersonalStore(characterId, targetOwnerId);
      return {
        ok: true,
        data: {
          schemaVersion: LORE_SCHEMA_VERSION,
          characterId,
          ownerPlayerId: targetOwnerId,
          knowledgeByEntityId: { ...base.knowledgeByEntityId, ...res.data.knowledgeByEntityId },
          exploredEraIds: Array.isArray(res.data.exploredEraIds)
            ? Array.from(new Set([...base.exploredEraIds, ...res.data.exploredEraIds]))
            : base.exploredEraIds,
          personalRevisions: Array.isArray(res.data.personalRevisions)
            ? res.data.personalRevisions.slice(-MAX_REVISIONS_PER_SCOPE)
            : [],
          alternateBranches:
            res.data.alternateBranches && typeof res.data.alternateBranches === 'object'
              ? res.data.alternateBranches
              : {},
          processedIdempotencyKeys: Array.isArray(res.data.processedIdempotencyKeys)
            ? res.data.processedIdempotencyKeys.slice(-200)
            : [],
          auditLog: Array.isArray(res.data.auditLog)
            ? res.data.auditLog.slice(-MAX_AUDIT_LOG_ENTRIES)
            : [],
          updatedAt: res.data.updatedAt ?? new Date().toISOString(),
        },
      };
    }

    const fresh = this.createDefaultPersonalStore(characterId, targetOwnerId);
    await this.savePersonalLoreStore(fresh);
    return { ok: true, data: fresh };
  }

  private async savePersonalLoreStore(store: PersonalLoreStore): Promise<StorageOperationResult<void>> {
    store.updatedAt = new Date().toISOString();
    return this.dataManager.saveScopedData(
      store.ownerPlayerId,
      store.ownerPlayerId,
      getPersonalLoreDomainKey(store.characterId),
      store
    );
  }

  private getEffectiveEventWithBranch(
    rawEvent: HistoricalEventRecord,
    sharedStore: SharedLoreStore,
    personalStore: PersonalLoreStore | null
  ): {
    effective: HistoricalEventRecord;
    isRevisedFromOriginal: boolean;
    originalOutcomeSummary: string | null;
  } {
    let effective = { ...rawEvent };
    let isRevised = false;

    const matchingShared = sharedStore.revisions.filter(
      (r) =>
        r.targetType === 'event' &&
        r.targetId === rawEvent.eventId &&
        (r.branchKind === 'shared_multiplayer' || r.branchKind === 'current_world')
    );
    const matchingPersonal = personalStore
      ? personalStore.personalRevisions.filter(
          (r) => r.targetType === 'event' && r.targetId === rawEvent.eventId
        )
      : [];

    const combined = [...matchingShared, ...matchingPersonal];
    for (const rev of combined) {
      try {
        const patch = JSON.parse(rev.newStateJson) as Partial<HistoricalEventRecord>;
        effective = { ...effective, ...patch };
        isRevised = true;
      } catch {
        // Ignore malformed historical patch
      }
    }

    return {
      effective,
      isRevisedFromOriginal: isRevised,
      originalOutcomeSummary: isRevised ? rawEvent.outcome : null,
    };
  }

  private async buildGraphLookupContext(
    actorPlayerId: string,
    character: WizardCharacter | null,
    actorRole: LoreActorRole
  ): Promise<LoreGraphLookupContext> {
    const global = await this.ensureGlobalCatalogLoaded();
    let knowledgeByEntityId: Record<string, PlayerLoreKnowledgeEntry> = {};
    if (character && actorPlayerId === character.identity.ownerPlayerId) {
      const pRes = await this.loadPersonalLoreStore(
        actorPlayerId,
        character.identity.ownerPlayerId,
        character.identity.characterId
      );
      if (pRes.ok && pRes.data) {
        knowledgeByEntityId = pRes.data.knowledgeByEntityId;
      }
    }

    const npcs = await this.npcManager.listStaticProfiles();
    const npcsById: Record<string, NPCStaticProfile> = {};
    for (const n of npcs) npcsById[n.npcId] = n;

    const locationsById: Record<string, WorldLocation> = {};
    for (const l of WORLD_LOCATIONS) locationsById[l.locationId] = l;

    const groupsById: Record<string, LivingGroupRecord> = createInitialGroups();

    return {
      entriesById: global.entriesById,
      eventsById: global.eventsById,
      relationsById: global.relationsById,
      customRelationLabels: global.customRelationLabels,
      npcsById,
      locationsById,
      groupsById,
      knowledgeByEntityId,
      actorRole,
    };
  }

  // ============================================================================
  // PUBLIC QUERIES (LAZY LOADING + PAGINATION + LRU CACHE + ZERO AI CALLS)
  // ============================================================================

  async queryEras(input: {
    actorPlayerId: string;
    character: WizardCharacter | null;
    actorRole?: LoreActorRole;
  }): Promise<HistoricalEra[]> {
    const startedAt = Date.now();
    await this.migrateLegacyStoresIfNeeded();
    const global = await this.ensureGlobalCatalogLoaded();
    const role = input.actorRole ?? 'player';

    let exploredIds = new Set<string>(
      Object.values(global.erasById)
        .filter((e) => e.isExploredByDefault)
        .map((e) => e.eraId)
    );
    if (input.character && input.actorPlayerId === input.character.identity.ownerPlayerId) {
      const pRes = await this.loadPersonalLoreStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId
      );
      if (pRes.ok && pRes.data) {
        exploredIds = new Set([...exploredIds, ...pRes.data.exploredEraIds]);
      }
    }

    const result = Object.values(global.erasById)
      .filter((e) => role === 'admin' || role === 'system_internal' || e.eraCategory !== 'undiscovered' || exploredIds.has(e.eraId))
      .sort((a, b) => a.orderIndex - b.orderIndex);
    this.recordTiming(startedAt, false);
    return result;
  }

  async queryTimelineEvents(input: {
    actorPlayerId: string;
    character: WizardCharacter | null;
    eraId?: string;
    searchQuery?: string;
    verificationFilter?: LoreVerificationStatus | 'all';
    page?: number;
    pageSize?: number;
    actorRole?: LoreActorRole;
  }): Promise<PaginatedResult<PublicHistoricalEventView>> {
    const startedAt = Date.now();
    const role = input.actorRole ?? 'player';
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.max(1, Math.min(20, input.pageSize ?? 6));
    const charKey = input.character?.identity.characterId ?? 'anon';
    const cacheKey = `tl:${charKey}:${role}:${input.eraId ?? 'all'}:${input.verificationFilter ?? 'all'}:${(input.searchQuery ?? '').trim().toLowerCase()}:${page}:${pageSize}`;

    const cached = this.getCached<PaginatedResult<PublicHistoricalEventView>>(cacheKey);
    if (cached) {
      const qMs = this.recordTiming(startedAt, true);
      return { ...cached, cacheHit: true, queryTimeMs: qMs };
    }

    const global = await this.ensureGlobalCatalogLoaded();
    const shared = await this.ensureSharedStoreLoaded();
    let personalStore: PersonalLoreStore | null = null;
    if (input.character && input.actorPlayerId === input.character.identity.ownerPlayerId) {
      const pRes = await this.loadPersonalLoreStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId
      );
      personalStore = pRes.ok ? (pRes.data ?? null) : null;
    }

    const knowledge = personalStore?.knowledgeByEntityId ?? {};
    const q = (input.searchQuery ?? '').trim().toLowerCase();

    const matched: PublicHistoricalEventView[] = [];
    for (const rawEv of Object.values(global.eventsById)) {
      if (input.eraId && rawEv.eraId !== input.eraId) continue;

      const { effective, isRevisedFromOriginal, originalOutcomeSummary } =
        this.getEffectiveEventWithBranch(rawEv, shared, personalStore);

      if (
        input.verificationFilter &&
        input.verificationFilter !== 'all' &&
        effective.verificationStatus !== input.verificationFilter
      ) {
        continue;
      }

      const secretUnlocked = isSecretUnlockedForPlayer(
        effective.eventId,
        effective.secretTier,
        knowledge,
        role
      );

      // Sự kiện thuộc kỷ nguyên undiscovered mà chưa mở khóa chỉ hiển thị nếu là admin/system hoặc đã khám phá
      const era = global.erasById[effective.eraId];
      if (
        era?.eraCategory === 'undiscovered' &&
        !secretUnlocked &&
        role !== 'admin' &&
        role !== 'system_internal' &&
        !personalStore?.exploredEraIds.includes(era.eraId)
      ) {
        continue;
      }

      if (q) {
        const hay = `${effective.title} ${effective.summary} ${effective.cause} ${effective.outcome} ${effective.occurredTimeLabel}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const locName = getLocationById(effective.locationId)?.name ?? effective.locationId;
      matched.push({
        eventId: effective.eventId,
        eraId: effective.eraId,
        eraName: era?.name ?? effective.eraId,
        title: effective.title,
        summary: effective.summary,
        occurredTimeLabel: effective.occurredTimeLabel,
        worldMinutes: effective.worldMinutes,
        durationLabel: effective.durationLabel,
        locationId: effective.locationId,
        locationName: locName,
        participantEntityIds: [...effective.participantEntityIds],
        organizationIds: [...effective.organizationIds],
        cause: effective.cause,
        recordedProgression: effective.recordedProgression,
        outcome: effective.outcome,
        longTermConsequences: effective.longTermConsequences,
        sourceInfo: effective.sourceInfo,
        perspectives: effective.perspectives,
        verificationStatus: effective.verificationStatus,
        truthState: effective.truthState,
        secretTier: effective.secretTier,
        secretUnlocked,
        secretDetail: secretUnlocked ? (effective.secretDetail ?? null) : null,
        isRevisedFromOriginal,
        originalOutcomeSummary,
        version: effective.version,
        updatedAt: effective.updatedAt,
      });
    }

    matched.sort((a, b) => a.worldMinutes - b.worldMinutes);

    const totalItems = matched.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    const items = matched.slice(start, start + pageSize);

    const elapsed = this.recordTiming(startedAt, false);
    const out: PaginatedResult<PublicHistoricalEventView> = {
      items,
      page: safePage,
      pageSize,
      totalItems,
      totalPages,
      hasMore: safePage < totalPages,
      queryTimeMs: elapsed,
      cacheHit: false,
    };
    this.setCached(cacheKey, out);
    return out;
  }

  private toPublicEntryView(
    entry: LoreEntryRecord,
    global: GlobalLoreCatalogState,
    shared: SharedLoreStore,
    personal: PersonalLoreStore | null,
    role: LoreActorRole
  ): PublicLoreEntryView {
    const knowledge = personal?.knowledgeByEntityId ?? {};
    const unlocked = isSecretUnlockedForPlayer(entry.entityId, entry.secretTier, knowledge, role);

    const hasDyn =
      shared.revisions.some((r) => r.targetId === entry.entityId) ||
      Boolean(personal?.personalRevisions.some((r) => r.targetId === entry.entityId));

    // Áp dụng các revision gần nhất lên entry hiển thị nếu có (giữ nguyên bản gốc trong catalog)
    let effectiveBody = entry.body;
    let effectiveStatus = entry.verificationStatus;
    const allRevs = [
      ...shared.revisions.filter((r) => r.targetType === 'lore_entry' && r.targetId === entry.entityId),
      ...(personal?.personalRevisions.filter(
        (r) => r.targetType === 'lore_entry' && r.targetId === entry.entityId
      ) ?? []),
    ];
    for (const rev of allRevs) {
      try {
        const patch = JSON.parse(rev.newStateJson) as Partial<LoreEntryRecord>;
        if (typeof patch.body === 'string') effectiveBody = patch.body;
        if (patch.verificationStatus) effectiveStatus = patch.verificationStatus;
      } catch {
        // Ignore invalid patch
      }
    }

    const hiddenSecretStub = entry.secretTier === 'secret' && !unlocked && entry.verificationStatus === 'UNKNOWN';
    return {
      entityId: entry.entityId,
      category: entry.category,
      subType: entry.subType,
      title: hiddenSecretStub ? 'Hồ sơ bí ẩn chưa được giải mã' : entry.title,
      shortSummary: hiddenSecretStub
        ? 'Hãy điều tra thêm tại hiện trường hoặc hỏi nhân vật liên quan để mở khóa.'
        : entry.shortSummary,
      body: hiddenSecretStub
        ? 'Tư liệu này chưa từng được công bố trong sử sách chính thống.'
        : effectiveBody,
      secretUnlocked: unlocked,
      secretContent: unlocked ? (entry.secretContent ?? null) : null,
      secretTier: entry.secretTier,
      eraId: entry.eraId,
      eraName: global.erasById[entry.eraId]?.name ?? entry.eraId,
      timeLabel: entry.timeLabel,
      originSource: entry.originSource,
      verificationStatus: effectiveStatus,
      worldScope: entry.worldScope,
      linkedLocationId: entry.linkedLocationId,
      linkedNpcId: entry.linkedNpcId,
      linkedGroupId: entry.linkedGroupId,
      linkedStoryEventId: entry.linkedStoryEventId,
      perspectives: entry.perspectives,
      relatedEntityIds: [...entry.relatedEntityIds],
      tags: [...entry.tags],
      investigationHint: unlocked ? null : (entry.discoveryRequirement?.investigationHint ?? null),
      playerKnowledge: knowledge[entry.entityId] ?? null,
      hasDynamicRevisions: hasDyn,
      version: entry.version,
      updatedAt: entry.updatedAt,
    };
  }

  async queryEncyclopedia(input: {
    actorPlayerId: string;
    character: WizardCharacter | null;
    category?: LoreEntityCategory | 'all';
    eraId?: string | 'all';
    verificationStatus?: LoreVerificationStatus | 'all';
    discoveryFilter?: 'all' | 'discovered' | 'undiscovered' | 'verified';
    searchQuery?: string;
    page?: number;
    pageSize?: number;
    actorRole?: LoreActorRole;
  }): Promise<PaginatedResult<PublicLoreEntryView>> {
    const startedAt = Date.now();
    const role = input.actorRole ?? 'player';
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.max(1, Math.min(20, input.pageSize ?? 6));
    const charKey = input.character?.identity.characterId ?? 'anon';
    const q = (input.searchQuery ?? '').trim().toLowerCase();

    const cacheKey = `enc:${charKey}:${role}:${input.category ?? 'all'}:${input.eraId ?? 'all'}:${input.verificationStatus ?? 'all'}:${input.discoveryFilter ?? 'all'}:${q}:${page}:${pageSize}`;
    const cached = this.getCached<PaginatedResult<PublicLoreEntryView>>(cacheKey);
    if (cached) {
      const qMs = this.recordTiming(startedAt, true);
      return { ...cached, cacheHit: true, queryTimeMs: qMs };
    }

    const global = await this.ensureGlobalCatalogLoaded();
    const shared = await this.ensureSharedStoreLoaded();
    let personal: PersonalLoreStore | null = null;
    if (input.character && input.actorPlayerId === input.character.identity.ownerPlayerId) {
      const pRes = await this.loadPersonalLoreStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId
      );
      personal = pRes.ok ? (pRes.data ?? null) : null;
    }

    const itemsAll: PublicLoreEntryView[] = [];
    for (const raw of Object.values(global.entriesById)) {
      if (input.category && input.category !== 'all' && raw.category !== input.category) continue;
      if (input.eraId && input.eraId !== 'all' && raw.eraId !== input.eraId) continue;
      if (
        input.verificationStatus &&
        input.verificationStatus !== 'all' &&
        raw.verificationStatus !== input.verificationStatus
      ) {
        continue;
      }

      const view = this.toPublicEntryView(raw, global, shared, personal, role);
      const isDiscovered = Boolean(view.playerKnowledge && view.playerKnowledge.knowledgeState !== 'unseen');

      if (input.discoveryFilter === 'discovered' && !isDiscovered) continue;
      if (input.discoveryFilter === 'undiscovered' && isDiscovered) continue;
      if (
        input.discoveryFilter === 'verified' &&
        view.playerKnowledge?.knowledgeState !== 'verified' &&
        view.playerKnowledge?.knowledgeState !== 'discovered_suppressed'
      ) {
        continue;
      }

      if (q) {
        const hay = `${view.title} ${view.shortSummary} ${view.body} ${view.tags.join(' ')} ${view.eraName}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      itemsAll.push(view);
    }

    itemsAll.sort((a, b) => a.title.localeCompare(b.title, 'vi'));
    const totalItems = itemsAll.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;

    const elapsed = this.recordTiming(startedAt, false);
    const out: PaginatedResult<PublicLoreEntryView> = {
      items: itemsAll.slice(start, start + pageSize),
      page: safePage,
      pageSize,
      totalItems,
      totalPages,
      hasMore: safePage < totalPages,
      queryTimeMs: elapsed,
      cacheHit: false,
    };
    this.setCached(cacheKey, out);
    return out;
  }

  async getEntryDetail(input: {
    actorPlayerId: string;
    character: WizardCharacter | null;
    entityId: string;
    actorRole?: LoreActorRole;
  }): Promise<StorageOperationResult<PublicLoreEntryView>> {
    const startedAt = Date.now();
    const global = await this.ensureGlobalCatalogLoaded();
    const raw = global.entriesById[input.entityId];
    if (!raw) {
      return { ok: false, error: `Không tìm thấy mục tri thức "${input.entityId}".` };
    }
    const shared = await this.ensureSharedStoreLoaded();
    let personal: PersonalLoreStore | null = null;
    if (input.character && input.actorPlayerId === input.character.identity.ownerPlayerId) {
      const pRes = await this.loadPersonalLoreStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId
      );
      personal = pRes.ok ? (pRes.data ?? null) : null;
    }
    const view = this.toPublicEntryView(raw, global, shared, personal, input.actorRole ?? 'player');
    this.recordTiming(startedAt, false);
    return { ok: true, data: view };
  }

  async queryNeighbors(input: {
    actorPlayerId: string;
    character: WizardCharacter | null;
    rootEntityId: string;
    maxDepth?: number;
    maxNodes?: number;
    relationTypeFilter?: string;
    actorRole?: LoreActorRole;
  }): Promise<LoreGraphSubgraph> {
    const startedAt = Date.now();
    const role = input.actorRole ?? 'player';
    const charKey = input.character?.identity.characterId ?? 'anon';
    const cacheKey = `graph:${charKey}:${role}:${input.rootEntityId}:${input.maxDepth ?? 2}:${input.maxNodes ?? 18}:${input.relationTypeFilter ?? 'all'}`;
    const cached = this.getCached<LoreGraphSubgraph>(cacheKey);
    if (cached) {
      this.recordTiming(startedAt, true);
      return cached;
    }

    const ctx = await this.buildGraphLookupContext(input.actorPlayerId, input.character, role);
    const subgraph = queryBoundedSubgraph({
      rootEntityId: input.rootEntityId,
      maxDepth: input.maxDepth,
      maxNodes: input.maxNodes,
      relationTypeFilter: input.relationTypeFilter,
      ctx,
    });
    this.setCached(cacheKey, subgraph);
    this.recordTiming(startedAt, false);
    return subgraph;
  }

  async findConnectionPath(input: {
    actorPlayerId: string;
    character: WizardCharacter | null;
    fromEntityId: string;
    toEntityId: string;
    actorRole?: LoreActorRole;
  }): Promise<Array<{ relationId: string; relationLabel: string; sourceEntityId: string; targetEntityId: string }> | null> {
    const ctx = await this.buildGraphLookupContext(
      input.actorPlayerId,
      input.character,
      input.actorRole ?? 'player'
    );
    const path = findDirectRelationPaths({
      fromEntityId: input.fromEntityId,
      toEntityId: input.toEntityId,
      ctx,
    });
    if (!path) return null;
    return path.map((edge) => ({
      relationId: edge.relationId,
      relationLabel: getRelationTypeLabel(edge.relationType, ctx.customRelationLabels),
      sourceEntityId: edge.sourceEntityId,
      targetEntityId: edge.targetEntityId,
    }));
  }

  async getDiscoveryJournal(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    stateFilter?: PlayerDiscoveryState | 'all';
    page?: number;
    pageSize?: number;
  }): Promise<
    StorageOperationResult<
      PaginatedResult<{
        knowledge: PlayerLoreKnowledgeEntry;
        title: string;
        category: string;
        verificationStatus: LoreVerificationStatus;
      }>
    >
  > {
    const startedAt = Date.now();
    const pRes = await this.loadPersonalLoreStore(
      input.actorPlayerId,
      input.character.identity.ownerPlayerId,
      input.character.identity.characterId
    );
    if (!pRes.ok || !pRes.data) {
      return { ok: false, error: pRes.error };
    }

    const global = await this.ensureGlobalCatalogLoaded();
    const list = Object.values(pRes.data.knowledgeByEntityId)
      .filter((k) => (input.stateFilter && input.stateFilter !== 'all' ? k.knowledgeState === input.stateFilter : k.knowledgeState !== 'unseen'))
      .map((k) => {
        const entry = global.entriesById[k.entityId];
        const evt = global.eventsById[k.entityId];
        return {
          knowledge: k,
          title: entry?.title ?? evt?.title ?? k.entityId,
          category: entry?.category ?? (evt ? 'historical_event' : 'unknown'),
          verificationStatus: entry?.verificationStatus ?? evt?.verificationStatus ?? 'UNKNOWN',
        };
      })
      .sort((a, b) => b.knowledge.updatedAt.localeCompare(a.knowledge.updatedAt));

    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.max(1, Math.min(20, input.pageSize ?? 8));
    const totalItems = list.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;

    const elapsed = this.recordTiming(startedAt, false);
    return {
      ok: true,
      data: {
        items: list.slice(start, start + pageSize),
        page: safePage,
        pageSize,
        totalItems,
        totalPages,
        hasMore: safePage < totalPages,
        queryTimeMs: elapsed,
        cacheHit: false,
      },
    };
  }

  // ============================================================================
  // DISCOVERY ENGINE (§6) — ZERO AUTO-VERIFY FOR RUMORS, MULTI-SOURCE CHECK
  // ============================================================================

  async discoverLore(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    entityId: string;
    method: DiscoveryMethod;
    sourceId: string;
    note?: string;
    idempotencyKey?: string;
    bypassConditionsForStory?: boolean;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ knowledge: PlayerLoreKnowledgeEntry; newlyUnlockedSecret: boolean }>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không được phép ghi nhận khám phá thay người chơi khác.' };
    }
    const charId = input.character.identity.characterId;

    return this.runWithLock(`lore_personal:${charId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const global = await this.ensureGlobalCatalogLoaded();
      const targetEntry = global.entriesById[input.entityId];
      const targetEvent = global.eventsById[input.entityId];

      if (!targetEntry && !targetEvent) {
        return { ok: false, error: `Thực thể lore "${input.entityId}" không tồn tại.` };
      }

      const pRes = await this.loadPersonalLoreStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId
      );
      if (!pRes.ok || !pRes.data) {
        return { ok: false, error: pRes.error };
      }
      const store = pRes.data;

      if (input.idempotencyKey && store.processedIdempotencyKeys.includes(input.idempotencyKey)) {
        const existing = store.knowledgeByEntityId[input.entityId];
        if (existing) {
          return { ok: true, data: { knowledge: existing, newlyUnlockedSecret: false } };
        }
      }

      const req = targetEntry?.discoveryRequirement;
      if (req && !input.bypassConditionsForStory) {
        if (!req.allowedMethods.includes(input.method)) {
          store.auditLog = this.appendAudit(store.auditLog, {
            gameMinutes: worldTime.totalGameMinutes,
            actorId: input.actorPlayerId,
            actorRole: 'player',
            action: 'discover_lore',
            targetId: input.entityId,
            status: 'rejected',
            detail: `Phương thức "${input.method}" chưa phù hợp để mở khóa mục này.`,
          });
          await this.savePersonalLoreStore(store);
          return {
            ok: false,
            error: `Phương thức điều tra chưa phù hợp. Gợi ý: ${req.investigationHint}`,
          };
        }

        if (req.minObservation || req.minOverallLevel) {
          const progRes = this.progressionManager
            ? await this.progressionManager.loadProgression(
                input.actorPlayerId,
                input.character.identity.ownerPlayerId,
                charId
              )
            : null;
          const prog = progRes?.ok ? progRes.data : null;
          if (req.minOverallLevel && (prog?.overallLevel ?? 1) < req.minOverallLevel) {
            return {
              ok: false,
              error: `Cần đạt cấp phù thủy >= ${req.minOverallLevel} để tiếp cận bí mật này.`,
            };
          }
          if (
            req.minObservation &&
            (prog?.attributes.observation.currentValue ?? 0) < req.minObservation
          ) {
            return {
              ok: false,
              error: `Cần chỉ số Quan sát >= ${req.minObservation} để giải mã dấu vết tại đây.`,
            };
          }
        }

        if (req.requiredNpcId && req.requiredMinTrust) {
          const relRes = await this.relationshipManager.loadCharacterRelationshipStore(
            input.actorPlayerId,
            input.character.identity.ownerPlayerId,
            charId,
            worldTime.totalGameMinutes
          );
          const relKey = makeDirectionalKey(req.requiredNpcId, charId);
          const trust =
            relRes.ok && relRes.data ? (relRes.data.relationshipsByKey[relKey]?.metrics.trust ?? 0) : 0;
          if (trust < req.requiredMinTrust) {
            return {
              ok: false,
              error: `Cần độ Tin cậy >= ${req.requiredMinTrust} với nhân vật nắm giữ bí mật (hiện tại ${trust}).`,
            };
          }
        }
      }

      const prev = store.knowledgeByEntityId[input.entityId];
      const verificationStatus =
        targetEntry?.verificationStatus ?? targetEvent?.verificationStatus ?? 'UNKNOWN';
      const secretTier: LoreSecretTier =
        targetEntry?.secretTier ?? targetEvent?.secretTier ?? 'public';

      const prevWasUnlocked = isSecretUnlockedForPlayer(
        input.entityId,
        secretTier,
        store.knowledgeByEntityId,
        'player'
      );

      const methods = Array.from(new Set([...(prev?.discoveredVia ?? []), input.method]));
      const sources = Array.from(new Set([...(prev?.consultedSourceIds ?? []), input.sourceId]));
      const notes = prev?.notes ? [...prev.notes] : [];
      if (input.note && input.note.trim()) {
        notes.push(input.note.trim().slice(0, 220));
      }

      // Quy tắc xác thực chặt chẽ (§5, §6): tin đồn / truyền thuyết không thể thành VERIFIED chỉ sau 1 nguồn!
      let nextState: PlayerDiscoveryState = prev?.knowledgeState ?? 'known';
      let score = prev?.verificationScore ?? 35;

      if (verificationStatus === 'RUMORED' || verificationStatus === 'LEGENDARY') {
        nextState =
          input.method === 'cross_check_sources' && sources.length >= 2
            ? 'doubted'
            : input.method === 'read_book' || input.method === 'research_doc'
              ? 'read_unverified'
              : 'known';
        score = Math.min(55, Math.max(score, 25 + sources.length * 10));
      } else if (verificationStatus === 'SUPPRESSED') {
        if (
          input.method === 'complete_investigation' ||
          input.method === 'explore_secret_loc' ||
          input.method === 'cross_check_sources' ||
          input.bypassConditionsForStory ||
          sources.length >= 2
        ) {
          nextState = 'discovered_suppressed';
          score = 88;
        } else {
          nextState = 'read_unverified';
          score = 55;
        }
      } else if (
        (input.method === 'cross_check_sources' || input.method === 'complete_investigation') &&
        sources.length >= 2
      ) {
        nextState = 'verified';
        score = 95;
      } else if (verificationStatus === 'VERIFIED' && (input.method === 'explore_secret_loc' || input.method === 'join_event' || sources.length >= 2)) {
        nextState = 'verified';
        score = 90;
      } else if (input.method === 'read_book' || input.method === 'research_doc') {
        nextState = prev?.knowledgeState === 'verified' ? 'verified' : 'read_unverified';
        score = Math.max(score, 60);
      } else {
        nextState = prev?.knowledgeState === 'verified' ? 'verified' : 'known';
        score = Math.max(score, 50);
      }

      const nextKnowledge: PlayerLoreKnowledgeEntry = {
        entityId: input.entityId,
        knowledgeState: nextState,
        discoveredVia: methods,
        consultedSourceIds: sources,
        verificationScore: score,
        notes: notes.slice(-12),
        sharedToAccountIds: prev?.sharedToAccountIds ?? [],
        firstDiscoveredAtGameMinutes: prev?.firstDiscoveredAtGameMinutes ?? worldTime.totalGameMinutes,
        updatedAt: new Date(nowMs).toISOString(),
      };

      store.knowledgeByEntityId[input.entityId] = nextKnowledge;
      const eraId = targetEntry?.eraId ?? targetEvent?.eraId;
      if (eraId && !store.exploredEraIds.includes(eraId)) {
        store.exploredEraIds.push(eraId);
      }
      if (input.idempotencyKey) {
        store.processedIdempotencyKeys.push(input.idempotencyKey);
        if (store.processedIdempotencyKeys.length > 200) {
          store.processedIdempotencyKeys = store.processedIdempotencyKeys.slice(-200);
        }
      }
      store.auditLog = this.appendAudit(store.auditLog, {
        gameMinutes: worldTime.totalGameMinutes,
        actorId: input.actorPlayerId,
        actorRole: 'player',
        action: 'discover_lore',
        targetId: input.entityId,
        status: 'allowed',
        detail: `Mở khóa tri thức qua ${input.method} -> ${nextState}`,
      });

      const saveRes = await this.savePersonalLoreStore(store);
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }

      this.invalidateQueryCache();
      const nowUnlocked = isSecretUnlockedForPlayer(
        input.entityId,
        secretTier,
        store.knowledgeByEntityId,
        'player'
      );
      return {
        ok: true,
        data: {
          knowledge: nextKnowledge,
          newlyUnlockedSecret: !prevWasUnlocked && nowUnlocked && secretTier !== 'public',
        },
      };
    });
  }

  async markLoreDoubtedOrShared(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    entityId: string;
    action: 'doubt' | 'share';
    shareToAccountId?: string;
  }): Promise<StorageOperationResult<PlayerLoreKnowledgeEntry>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền sửa nhật ký khám phá của người chơi khác.' };
    }
    const charId = input.character.identity.characterId;
    return this.runWithLock(`lore_personal:${charId}`, async () => {
      const pRes = await this.loadPersonalLoreStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId
      );
      if (!pRes.ok || !pRes.data) return { ok: false, error: pRes.error };
      const store = pRes.data;
      const cur = store.knowledgeByEntityId[input.entityId];
      if (!cur) {
        return { ok: false, error: 'Bạn chưa khám phá mục tri thức này để đánh dấu.' };
      }

      if (input.action === 'doubt') {
        cur.knowledgeState = 'doubted';
        cur.notes.push('Đánh dấu nghi ngờ cần đối chiếu thêm nguồn gốc.');
      } else {
        cur.knowledgeState = 'shared_with_others';
        const peer = input.shareToAccountId?.trim() || 'academy_fellows';
        if (!cur.sharedToAccountIds.includes(peer)) {
          cur.sharedToAccountIds.push(peer);
        }
        const shared = await this.ensureSharedStoreLoaded();
        if (!shared.sharedDiscoveriesByEntityId[input.entityId]) {
          shared.sharedDiscoveriesByEntityId[input.entityId] = {
            firstDiscoveredByAccountId: input.actorPlayerId,
            firstDiscoveredByName: input.character.identity.fullName,
            discovererAccountIds: [input.actorPlayerId],
            sharedAt: new Date().toISOString(),
          };
        } else if (
          !shared.sharedDiscoveriesByEntityId[input.entityId].discovererAccountIds.includes(
            input.actorPlayerId
          )
        ) {
          shared.sharedDiscoveriesByEntityId[input.entityId].discovererAccountIds.push(
            input.actorPlayerId
          );
        }
        shared.version += 1;
        shared.updatedAt = new Date().toISOString();
        await this.storageAdapter.setItem(LORE_SHARED_STORE_KEY, JSON.stringify(shared));
        this.sharedCache = shared;
      }

      cur.updatedAt = new Date().toISOString();
      store.knowledgeByEntityId[input.entityId] = cur;
      await this.savePersonalLoreStore(store);
      this.invalidateQueryCache();
      return { ok: true, data: cur };
    });
  }

  // ============================================================================
  // NPC HISTORICAL KNOWLEDGE QUERY (§8)
  // ============================================================================

  async askNpcAboutLore(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    npcId: string;
    entityOrEventId: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<NPCLoreAnswer>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không được phép hỏi NPC bằng nhân vật của người chơi khác.' };
    }
    const nowMs = input.nowMs ?? Date.now();
    const worldTime = await this.worldManager.getWorldTime(nowMs);
    const profiles = await this.npcManager.listStaticProfiles();
    const npc = profiles.find((n) => n.npcId === input.npcId);
    if (!npc) {
      return { ok: false, error: `Không tìm thấy NPC "${input.npcId}".` };
    }

    const global = await this.ensureGlobalCatalogLoaded();
    const targetEntry = global.entriesById[input.entityOrEventId];
    const targetEvent = global.eventsById[input.entityOrEventId];
    if (!targetEntry && !targetEvent) {
      return { ok: false, error: `Không tìm thấy đối tượng lore "${input.entityOrEventId}".` };
    }

    const memory = await this.npcManager.loadNpcMemory(npc.npcId, nowMs);
    const relRes = await this.relationshipManager.loadCharacterRelationshipStore(
      input.actorPlayerId,
      input.character.identity.ownerPlayerId,
      input.character.identity.characterId,
      worldTime.totalGameMinutes
    );
    const relKey = makeDirectionalKey(npc.npcId, input.character.identity.characterId);
    const trustScore =
      relRes.ok && relRes.data ? (relRes.data.relationshipsByKey[relKey]?.metrics.trust ?? 0) : 0;

    const answer = evaluateNpcLoreQuery({
      npc,
      memory,
      trustScore,
      targetEntry,
      targetEvent,
    });

    if (answer.knowsAboutSubject && answer.reliability !== 'withheld_secret') {
      await this.discoverLore({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        entityId: input.entityOrEventId,
        method: 'talk_npc',
        sourceId: npc.fullName,
        note: `Hỏi ${npc.fullName} (${answer.reliability})`,
        bypassConditionsForStory: answer.reliability === 'authoritative',
        nowMs,
      });
    }

    return { ok: true, data: answer };
  }

  // ============================================================================
  // DYNAMIC HISTORY, IMMUTABLE ORIGINAL RECORD, RBAC & STORY SYNC (§7, §9, §14)
  // ============================================================================

  async applyDynamicHistoryChange(input: {
    actorId: string;
    actorRole: LoreActorRole;
    actorName: string;
    character: WizardCharacter;
    branchKind: HistoricalBranchKind;
    targetType: 'event' | 'lore_entry';
    targetId: string;
    cause: string;
    newOutcomeOrBody: string;
    newVerificationStatus?: LoreVerificationStatus;
    newTruthState?: LoreTruthState;
    impactScope: HistoricalRevisionRecord['impactScope'];
    directConsequence: string;
    longTermConsequence: string;
    linkedStoryEventId?: string;
    idempotencyKey?: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ revision: HistoricalRevisionRecord; duplicateIdempotent?: boolean }>> {
    const charId = input.character.identity.characterId;

    // 1. Bảo vệ phân quyền (RBAC §14): Hồ sơ lịch sử gốc bất biến; người chơi thường không tự sửa Shared History
    if (input.branchKind === 'original') {
      return {
        ok: false,
        error: 'Hồ sơ lịch sử gốc (Original Historical Record) là bất biến, không được ghi đè.',
      };
    }

    if (
      (input.branchKind === 'shared_multiplayer' || input.branchKind === 'current_world') &&
      input.actorRole === 'player' &&
      !input.linkedStoryEventId
    ) {
      const shared = await this.ensureSharedStoreLoaded();
      shared.auditLog = this.appendAudit(shared.auditLog, {
        gameMinutes: 0,
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: 'apply_dynamic_history',
        targetId: input.targetId,
        status: 'rejected',
        detail: 'Người chơi thường bị từ chối sửa trực tiếp lịch sử thế giới chung không qua sự kiện hợp lệ.',
      });
      await this.storageAdapter.setItem(LORE_SHARED_STORE_KEY, JSON.stringify(shared));
      this.sharedCache = shared;
      return {
        ok: false,
        error: 'Từ chối phân quyền: Người chơi không thể sửa trực tiếp Lịch sử Thế giới Chung ngoài mạch sự kiện được xác thực.',
      };
    }

    if (
      input.actorId !== input.character.identity.ownerPlayerId &&
      input.actorRole !== 'admin' &&
      input.actorRole !== 'system_internal'
    ) {
      return { ok: false, error: 'Không có quyền ghi lịch sử cho nhân vật khác.' };
    }

    const isSharedWrite = input.branchKind === 'shared_multiplayer' || input.branchKind === 'current_world';

    const exec = async (): Promise<
      StorageOperationResult<{ revision: HistoricalRevisionRecord; duplicateIdempotent?: boolean }>
    > => {
      const nowMs = input.nowMs ?? Date.now();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const global = await this.ensureGlobalCatalogLoaded();
      const shared = await this.ensureSharedStoreLoaded();
      const pRes = await this.loadPersonalLoreStore(
        input.character.identity.ownerPlayerId,
        input.character.identity.ownerPlayerId,
        charId
      );
      if (!pRes.ok || !pRes.data) {
        return { ok: false, error: pRes.error };
      }
      const personal = pRes.data;

      if (
        input.idempotencyKey &&
        (personal.processedIdempotencyKeys.includes(input.idempotencyKey) ||
          shared.processedIdempotencyKeys.includes(input.idempotencyKey))
      ) {
        const existingRev =
          shared.revisions.find((r) => r.targetId === input.targetId) ??
          personal.personalRevisions.find((r) => r.targetId === input.targetId);
        if (existingRev) {
          return { ok: true, data: { revision: existingRev, duplicateIdempotent: true } };
        }
      }

      const rawEvent = input.targetType === 'event' ? global.eventsById[input.targetId] : undefined;
      const rawEntry = input.targetType === 'lore_entry' ? global.entriesById[input.targetId] : undefined;
      if (!rawEvent && !rawEntry) {
        return { ok: false, error: `Không tìm thấy mục lịch sử "${input.targetId}" để cập nhật.` };
      }

      const previousStateJson = rawEvent
        ? JSON.stringify({
            outcome: rawEvent.outcome,
            verificationStatus: rawEvent.verificationStatus,
            truthState: rawEvent.truthState,
          })
        : JSON.stringify({
            body: rawEntry!.body,
            verificationStatus: rawEntry!.verificationStatus,
          });

      const newStateJson = rawEvent
        ? JSON.stringify({
            outcome: input.newOutcomeOrBody,
            verificationStatus: input.newVerificationStatus ?? rawEvent.verificationStatus,
            truthState: input.newTruthState ?? rawEvent.truthState,
          })
        : JSON.stringify({
            body: input.newOutcomeOrBody,
            verificationStatus: input.newVerificationStatus ?? rawEntry!.verificationStatus,
          });

      const revision: HistoricalRevisionRecord = {
        revisionId: `hrev_${worldTime.totalGameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
        branchId: isSharedWrite ? 'branch_shared_world' : `branch_${input.branchKind}_${charId}`,
        branchKind: input.branchKind,
        targetType: input.targetType,
        targetId: input.targetId,
        cause: input.cause,
        actorId: input.actorId,
        actorType: input.actorRole === 'system_internal' ? 'system' : 'player',
        actorName: input.actorName,
        gameMinutes: worldTime.totalGameMinutes,
        timestamp: new Date(nowMs).toISOString(),
        impactScope: input.impactScope,
        previousStateJson,
        newStateJson,
        directConsequence: input.directConsequence,
        longTermConsequence: input.longTermConsequence,
        provenanceId: `prov_hist_${worldTime.totalGameMinutes}`,
        linkedStoryEventId: input.linkedStoryEventId,
        version: isSharedWrite ? shared.version + 1 : personal.personalRevisions.length + 1,
      };

      const writes: Array<{ key: string; value: string }> = [];

      if (input.branchKind === 'alternate') {
        const list = personal.alternateBranches[revision.branchId] ?? [];
        personal.alternateBranches[revision.branchId] = [...list, revision].slice(-50);
      } else if (isSharedWrite) {
        shared.revisions = [...shared.revisions, revision].slice(-MAX_REVISIONS_PER_SCOPE);
        shared.version += 1;
        shared.updatedAt = new Date(nowMs).toISOString();
        if (input.idempotencyKey) {
          shared.processedIdempotencyKeys = [
            ...shared.processedIdempotencyKeys,
            input.idempotencyKey,
          ].slice(-200);
        }
        shared.auditLog = this.appendAudit(shared.auditLog, {
          gameMinutes: worldTime.totalGameMinutes,
          actorId: input.actorId,
          actorRole: input.actorRole,
          action: 'dynamic_history_shared_revision',
          targetId: input.targetId,
          status: 'allowed',
          detail: `${input.actorName}: ${input.directConsequence}`,
        });
        writes.push({ key: LORE_SHARED_STORE_KEY, value: JSON.stringify(shared) });
      } else {
        personal.personalRevisions = [...personal.personalRevisions, revision].slice(
          -MAX_REVISIONS_PER_SCOPE
        );
      }

      if (input.idempotencyKey) {
        personal.processedIdempotencyKeys = [
          ...personal.processedIdempotencyKeys,
          input.idempotencyKey,
        ].slice(-200);
      }
      personal.auditLog = this.appendAudit(personal.auditLog, {
        gameMinutes: worldTime.totalGameMinutes,
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: 'dynamic_history_revision',
        targetId: input.targetId,
        status: 'allowed',
        detail: `${input.branchKind}: ${input.directConsequence}`,
      });
      personal.updatedAt = new Date(nowMs).toISOString();

      const personalKey = getFullScopedStorageKey(
        personal.ownerPlayerId,
        getPersonalLoreDomainKey(charId)
      );
      writes.push({ key: personalKey, value: JSON.stringify(personal) });

      const txRes = await this.txGuard.executeAtomicWrites(writes);
      if (!txRes.ok) {
        return { ok: false, error: txRes.error };
      }

      if (isSharedWrite) {
        this.sharedCache = shared;
      }
      this.invalidateQueryCache();

      return { ok: true, data: { revision } };
    };

    if (isSharedWrite) {
      return this.runWithLock('lore_shared', () => this.runWithLock(`lore_personal:${charId}`, exec));
    }
    return this.runWithLock(`lore_personal:${charId}`, exec);
  }

  /**
   * Đối chiếu Nguyên bản (Original Historical Record) với trạng thái hiện tại sau các nhánh biến đổi.
   */
  async getOriginalVsCurrentComparison(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    eventId: string;
  }): Promise<
    StorageOperationResult<{
      originalRecord: HistoricalEventRecord;
      currentOutcome: string;
      revisions: HistoricalRevisionRecord[];
    }>
  > {
    const global = await this.ensureGlobalCatalogLoaded();
    const raw = global.eventsById[input.eventId];
    if (!raw) {
      return { ok: false, error: `Không tìm thấy sự kiện "${input.eventId}".` };
    }
    const shared = await this.ensureSharedStoreLoaded();
    const pRes = await this.loadPersonalLoreStore(
      input.actorPlayerId,
      input.character.identity.ownerPlayerId,
      input.character.identity.characterId
    );
    const personal = pRes.ok ? (pRes.data ?? null) : null;
    const { effective } = this.getEffectiveEventWithBranch(raw, shared, personal);

    const revisions = [
      ...shared.revisions.filter((r) => r.targetId === input.eventId),
      ...(personal?.personalRevisions.filter((r) => r.targetId === input.eventId) ?? []),
    ].sort((a, b) => a.gameMinutes - b.gameMinutes);

    return {
      ok: true,
      data: {
        originalRecord: raw,
        currentOutcome: effective.outcome,
        revisions,
      },
    };
  }

  /**
   * Tự động kết nối lựa chọn từ EventEngine (Prompt 08) sang Lịch sử động & Khám phá (Prompt 11).
   */
  async onStoryDecisionSubmitted(payload: {
    actorPlayerId: string;
    character: WizardCharacter;
    eventId: string;
    choiceId: string;
    scope: 'personal' | 'shared_world';
    locationId: string;
    participants: string[];
    summary: string;
    gameMinutes: number;
    nowMs: number;
  }): Promise<void> {
    const global = await this.ensureGlobalCatalogLoaded();

    // 1. Mở khóa các Lore Entry gắn trực tiếp với StoryEvent hoặc Location này
    for (const entry of Object.values(global.entriesById)) {
      if (entry.linkedStoryEventId === payload.eventId) {
        await this.discoverLore({
          actorPlayerId: payload.actorPlayerId,
          character: payload.character,
          entityId: entry.entityId,
          method: 'join_event',
          sourceId: payload.eventId,
          note: `Khám phá từ lựa chọn sự kiện (${payload.choiceId})`,
          idempotencyKey: `story_disc_${entry.entityId}_${payload.eventId}_${payload.choiceId}`,
          bypassConditionsForStory: true,
          nowMs: payload.nowMs,
        });
      }
    }

    // 2. Tạo bản ghi lịch sử động cho HistoricalEvent liên kết
    const linkedHistEvents = Object.values(global.eventsById).filter(
      (ev) => ev.linkedStoryEventId === payload.eventId
    );
    for (const histEv of linkedHistEvents) {
      await this.applyDynamicHistoryChange({
        actorId: payload.actorPlayerId,
        actorRole: payload.scope === 'shared_world' ? 'system_internal' : 'player',
        actorName: payload.character.identity.fullName,
        character: payload.character,
        branchKind: payload.scope === 'shared_world' ? 'shared_multiplayer' : 'personal',
        targetType: 'event',
        targetId: histEv.eventId,
        cause: `Người chơi quyết định "${payload.choiceId}" trong sự kiện ${payload.eventId}.`,
        newOutcomeOrBody: `${payload.summary} (Đã ghi vào trang sử bởi ${payload.character.identity.fullName}).`,
        newVerificationStatus: 'VERIFIED',
        newTruthState: 'confirmed',
        impactScope: payload.scope === 'shared_world' ? 'shared_world' : 'academy',
        directConsequence: payload.summary,
        longTermConsequence: `Biến đổi mạch lịch sử từ ${histEv.title}.`,
        linkedStoryEventId: payload.eventId,
        idempotencyKey: `story_rev_${histEv.eventId}_${payload.choiceId}_${payload.character.identity.characterId}`,
        nowMs: payload.nowMs,
      });
    }
  }

  // ============================================================================
  // AUTHORED WORLD EXPANSION (ADMIN / SYSTEM_INTERNAL) & CUSTOM GRAPH LINKS (§4, §14)
  // ============================================================================

  async createHistoricalEra(input: {
    actorId: string;
    actorRole: LoreActorRole;
    eraId: string;
    name: string;
    eraCategory: EraCategory;
    orderIndex: number;
    startTimeLabel: string;
    endTimeLabel: string;
    startYearApprox: number;
    endYearApprox: number | null;
    socialContext: string;
    magicClimate: string;
  }): Promise<StorageOperationResult<HistoricalEra>> {
    if (input.actorRole !== 'admin' && input.actorRole !== 'system_internal') {
      return { ok: false, error: 'Chỉ quản trị hệ thống mới có quyền tạo kỷ nguyên lịch sử chuẩn.' };
    }
    return this.runWithLock('lore_global', async () => {
      const global = await this.ensureGlobalCatalogLoaded();
      if (global.erasById[input.eraId]) {
        return { ok: false, error: `Kỷ nguyên "${input.eraId}" đã tồn tại.` };
      }
      const era: HistoricalEra = {
        eraId: input.eraId,
        schemaVersion: LORE_SCHEMA_VERSION,
        orderIndex: input.orderIndex,
        name: input.name,
        eraCategory: input.eraCategory,
        startTimeLabel: input.startTimeLabel,
        endTimeLabel: input.endTimeLabel,
        startYearApprox: input.startYearApprox,
        endYearApprox: input.endYearApprox,
        startWorldMinutes: 0,
        endWorldMinutes: null,
        socialContext: input.socialContext,
        magicClimate: input.magicClimate,
        influentialOrgIds: [],
        keyCharacterIds: [],
        majorEventIds: [],
        lastingConsequences: [],
        isExploredByDefault: input.eraCategory !== 'undiscovered',
        version: 1,
      };
      global.erasById[era.eraId] = era;
      global.version += 1;
      global.updatedAt = new Date().toISOString();
      await this.storageAdapter.setItem(LORE_GLOBAL_CATALOG_KEY, JSON.stringify(global));
      this.globalCache = global;
      this.invalidateQueryCache();
      return { ok: true, data: era };
    });
  }

  async createHistoricalEvent(input: {
    actorId: string;
    actorRole: LoreActorRole;
    event: HistoricalEventRecord;
  }): Promise<StorageOperationResult<HistoricalEventRecord>> {
    if (input.actorRole !== 'admin' && input.actorRole !== 'system_internal') {
      return { ok: false, error: 'Chỉ quản trị hệ thống mới được thêm sự kiện chuẩn vào kho toàn cục.' };
    }
    return this.runWithLock('lore_global', async () => {
      const global = await this.ensureGlobalCatalogLoaded();
      if (!global.erasById[input.event.eraId]) {
        return { ok: false, error: `Kỷ nguyên "${input.event.eraId}" không tồn tại.` };
      }
      if (global.eventsById[input.event.eventId]) {
        return { ok: false, error: `Sự kiện "${input.event.eventId}" đã tồn tại.` };
      }
      global.eventsById[input.event.eventId] = { ...input.event, schemaVersion: LORE_SCHEMA_VERSION };
      global.version += 1;
      global.updatedAt = new Date().toISOString();
      await this.storageAdapter.setItem(LORE_GLOBAL_CATALOG_KEY, JSON.stringify(global));
      this.globalCache = global;
      this.invalidateQueryCache();
      return { ok: true, data: global.eventsById[input.event.eventId] };
    });
  }

  async linkHistoricalEntities(input: {
    actorId: string;
    actorRole: LoreActorRole;
    relationId: string;
    sourceEntityId: string;
    targetEntityId: string;
    relationType: LoreRelationType;
    customRelationLabel?: string;
    verificationSource: string;
    trustStatus: LoreVerificationStatus;
    secretTier: LoreSecretTier;
  }): Promise<StorageOperationResult<LoreRelationEdge>> {
    if (input.actorRole !== 'admin' && input.actorRole !== 'system_internal' && input.actorRole !== 'group_leader') {
      return { ok: false, error: 'Không có quyền thêm liên kết đồ thị chuẩn toàn cục.' };
    }
    return this.runWithLock('lore_global', async () => {
      const global = await this.ensureGlobalCatalogLoaded();
      const edge: LoreRelationEdge = {
        relationId: input.relationId,
        sourceEntityId: input.sourceEntityId,
        targetEntityId: input.targetEntityId,
        relationType: input.relationType,
        verificationSource: input.verificationSource,
        trustStatus: input.trustStatus,
        secretTier: input.secretTier,
        worldScope: 'global',
      };
      global.relationsById[edge.relationId] = edge;
      if (input.customRelationLabel && input.customRelationLabel.trim()) {
        global.customRelationLabels[input.relationType] = input.customRelationLabel.trim();
      }
      global.version += 1;
      global.updatedAt = new Date().toISOString();
      await this.storageAdapter.setItem(LORE_GLOBAL_CATALOG_KEY, JSON.stringify(global));
      this.globalCache = global;
      this.invalidateQueryCache();
      return { ok: true, data: edge };
    });
  }

  // ============================================================================
  // PERSONAL LEGACY & PROMPT 14 PAST-LIVES BRIDGE (§9, §18) — NO DUPLICATE JOURNALS
  // ============================================================================

  async getPersonalLegacyOverview(input: {
    actorPlayerId: string;
    character: WizardCharacter;
  }): Promise<StorageOperationResult<PersonalLegacyOverview>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Từ chối truy cập Di Sản Lịch Sử của nhân vật khác.' };
    }
    const charId = input.character.identity.characterId;
    const pRes = await this.loadPersonalLoreStore(
      input.actorPlayerId,
      input.character.identity.ownerPlayerId,
      charId
    );
    if (!pRes.ok || !pRes.data) {
      return { ok: false, error: pRes.error };
    }
    const loreStore = pRes.data;

    let totalDecisionsLogged = 0;
    if (this.eventEngine) {
      const stSnap = await this.eventEngine.getPublicWorkspaceSnapshot({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        decisionPage: 1,
        decisionPageSize: 12,
      });
      if (stSnap.ok && stSnap.data) {
        totalDecisionsLogged = stSnap.data.decisions.length;
      }
    }

    let totalWorldChronicleEntries = 0;
    let leftBehindArtifactsOrNotes: string[] = [];
    if (this.livingWorldEngine) {
      const lwSnap = await this.livingWorldEngine.getPublicLivingWorldView({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        chroniclePage: 1,
        chroniclePageSize: 10,
      });
      if (lwSnap.ok && lwSnap.data) {
        totalWorldChronicleEntries = lwSnap.data.totalChronicleCount;
        leftBehindArtifactsOrNotes = lwSnap.data.personalLegacyNotes.slice(0, 8);
      }
    }

    // Tổng hợp NPC nhớ về người chơi từ RelationshipManager / NPCManager
    const influencedNpcNames: string[] = [];
    const npcStoriesAboutPlayer: string[] = [];
    const profiles = await this.npcManager.listStaticProfiles();
    for (const npc of profiles.slice(0, 10)) {
      const mem = await this.npcManager.loadNpcMemory(npc.npcId);
      const aboutPlayer = mem.episodic.find(
        (e) => e.summary.includes(input.character.identity.fullName) || e.subjectIds.includes(charId)
      );
      if (aboutPlayer) {
        influencedNpcNames.push(npc.fullName);
        npcStoriesAboutPlayer.push(`${npc.fullName} ghi nhớ: "${aboutPlayer.summary}"`);
      }
    }

    const knowledgeValues = Object.values(loreStore.knowledgeByEntityId);
    const discoveredVerifiedCount = knowledgeValues.filter(
      (k) => k.knowledgeState === 'verified' || k.knowledgeState === 'discovered_suppressed'
    ).length;
    const discoveredSecretCount = knowledgeValues.filter(
      (k) => k.knowledgeState === 'discovered_suppressed'
    ).length;

    const notableTitles = loreStore.personalRevisions.map((r) => r.directConsequence).slice(0, 5);
    const pastLivesStub: PastLivesArchiveStub = {
      schemaVersion: LORE_SCHEMA_VERSION,
      characterId: charId,
      characterName: input.character.identity.fullName,
      lineageTag: input.character.background.magicLineage,
      historicalFootprintCount:
        loreStore.personalRevisions.length + totalDecisionsLogged + totalWorldChronicleEntries,
      verifiedSecretCount: discoveredSecretCount,
      notableTitles,
      inheritedSeedsForPrompt14: [
        `lineage:${input.character.background.magicLineage}`,
        ...knowledgeValues
          .filter((k) => k.knowledgeState === 'discovered_suppressed')
          .map((k) => `secret_echo:${k.entityId}`),
      ],
    };

    return {
      ok: true,
      data: {
        characterId: charId,
        characterName: input.character.identity.fullName,
        totalDecisionsLogged,
        totalWorldChronicleEntries,
        personalRevisions: [...loreStore.personalRevisions].reverse(),
        discoveredVerifiedCount,
        discoveredSecretCount,
        influencedNpcNames,
        leftBehindArtifactsOrNotes,
        npcStoriesAboutPlayer,
        pastLivesStub,
      },
    };
  }

  // ============================================================================
  // AI CHRONICLE POLISH (OPTIONAL, STRICT VALIDATION & OFFLINE FALLBACK)
  // ============================================================================

  async narrateEntryWithOptionalAI(input: {
    actorPlayerId: string;
    character: WizardCharacter | null;
    entityId: string;
    allowAICall: boolean;
  }): Promise<StorageOperationResult<LoreNarrationResponse>> {
    const detail = await this.getEntryDetail({
      actorPlayerId: input.actorPlayerId,
      character: input.character,
      entityId: input.entityId,
    });
    if (!detail.ok || !detail.data) {
      return { ok: false, error: detail.error };
    }
    const global = await this.ensureGlobalCatalogLoaded();
    const rawEntry = global.entriesById[input.entityId];
    if (!rawEntry) {
      return { ok: false, error: 'Không tìm thấy bản ghi gốc.' };
    }
    const res = await this.narrator.enrichLorePresentation({
      playerId: input.actorPlayerId,
      entryView: detail.data,
      rawEntry,
      allowAICall: input.allowAICall,
    });
    return { ok: true, data: res };
  }

  // ============================================================================
  // BACKUP & RESTORE WITH CHECKSUM (§12)
  // ============================================================================

  async exportLoreBackup(input: {
    actorPlayerId: string;
    character?: WizardCharacter | null;
  }): Promise<LoreBackupSnapshot> {
    const globalCatalog = await this.ensureGlobalCatalogLoaded();
    const sharedStore = await this.ensureSharedStoreLoaded();
    let personalStore: PersonalLoreStore | undefined;
    if (input.character && input.actorPlayerId === input.character.identity.ownerPlayerId) {
      const pRes = await this.loadPersonalLoreStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId
      );
      if (pRes.ok && pRes.data) {
        personalStore = pRes.data;
      }
    }
    const payloadStr = JSON.stringify({ globalCatalog, sharedStore, personalStore });
    return {
      backupVersion: LORE_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      checksum: computeSimpleChecksum(payloadStr),
      globalCatalog,
      sharedStore,
      personalStore,
    };
  }

  async restoreLoreBackup(input: {
    actorId: string;
    actorRole: LoreActorRole;
    snapshot: LoreBackupSnapshot;
  }): Promise<StorageOperationResult<void>> {
    if (input.actorRole !== 'admin' && input.actorRole !== 'system_internal') {
      return { ok: false, error: 'Chỉ quản trị hệ thống mới có quyền khôi phục bản sao lưu toàn cục.' };
    }
    const expected = computeSimpleChecksum(
      JSON.stringify({
        globalCatalog: input.snapshot.globalCatalog,
        sharedStore: input.snapshot.sharedStore,
        personalStore: input.snapshot.personalStore,
      })
    );
    if (expected !== input.snapshot.checksum) {
      return { ok: false, error: 'Checksum bản sao lưu không khớp — từ chối khôi phục dữ liệu hỏng.' };
    }

    const nextShared: SharedLoreStore = {
      ...input.snapshot.sharedStore,
      auditLog: this.appendAudit(input.snapshot.sharedStore.auditLog ?? [], {
        gameMinutes: 0,
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: 'restore_lore_backup',
        targetId: 'global_and_shared_lore',
        status: 'restored',
        detail: `Khôi phục thành công từ bản sao lưu lúc ${input.snapshot.createdAt}`,
      }),
    };

    const writes: Array<{ key: string; value: string }> = [
      { key: LORE_GLOBAL_CATALOG_KEY, value: JSON.stringify(input.snapshot.globalCatalog) },
      { key: LORE_SHARED_STORE_KEY, value: JSON.stringify(nextShared) },
    ];
    if (input.snapshot.personalStore) {
      const pk = getFullScopedStorageKey(
        input.snapshot.personalStore.ownerPlayerId,
        getPersonalLoreDomainKey(input.snapshot.personalStore.characterId)
      );
      writes.push({ key: pk, value: JSON.stringify(input.snapshot.personalStore) });
    }

    const txRes = await this.txGuard.executeAtomicWrites(writes);
    if (!txRes.ok) {
      return { ok: false, error: txRes.error };
    }
    this.globalCache = input.snapshot.globalCatalog;
    this.sharedCache = nextShared;
    this.invalidateQueryCache();
    return { ok: true };
  }
}
