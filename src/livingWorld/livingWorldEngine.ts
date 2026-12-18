import type { AIManager } from '../ai/aiManager';
import { GAME_CONFIG } from '../config/systemConfig';
import type { NPCManager } from '../npc/npcManager';
import type { RelationshipManager } from '../relationship/relationshipManager';
import type { DataManager } from '../storage/dataManager';
import type { StorageAdapter } from '../storage/storageAdapter';
import type { EventEngine } from '../story/eventEngine';
import { IntegrityTransactionGuard } from '../story/integrityTransactionGuard';
import type { WizardCharacter } from '../types/character';
import {
  LIVING_WORLD_SCHEMA_VERSION,
  type AcademyOperationalStatus,
  type ChangeOriginKind,
  type ChangeProvenanceRecord,
  type GroupRelationStanding,
  type GroupStatus,
  type LivingGroupRecord,
  type LivingLocationState,
  type LivingRumorRecord,
  type LocationActivityLevel,
  type LocationSafetyLevel,
  type PersonalLivingWorldStore,
  type PublicLivingWorldView,
  type ReputationScopeKey,
  type SharedLivingWorldStore,
  type WorldChronicleEntry,
  type WorldNewsItem,
} from '../types/livingWorld';
import type { StorageOperationResult } from '../types/worldEngine';
import type { WorldManager } from '../world/worldManager';
import type { LivingLocationOverrideMap } from '../world/worldRouting';
import { getLocationById } from '../world/worldCatalog';
import {
  createInitialGroups,
  createInitialInstitutionalState,
  createInitialLocationsState,
  createInitialScopedReputation,
} from './livingWorldCatalog';
import { LivingWorldNarrator } from './livingWorldNarrator';
import {
  appendBoundedChronicle,
  appendBoundedNews,
  appendBoundedNpcEvolution,
  appendBoundedProvenance,
  checkEventChainCycle,
  clampScore,
  computeEnvironmentSnapshot,
  computeOfflineSimulationMilestones,
  evolveGroupsStep,
  evolveLocationsStep,
  LIVING_WORLD_BOUNDS,
  propagateRumorsStep,
  recordLocationChange,
} from './livingWorldRules';

const SHARED_LIVING_WORLD_KEY = 'wizarding_legacy_shared_living_world_v1';

function getPersonalLivingWorldDomainKey(characterId: string): string {
  return `char_living_world_v1:${characterId}`;
}

function getFullScopedStorageKey(playerId: string, domainKey: string): string {
  return `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:${playerId}:${domainKey}`;
}

export interface LivingWorldEngineOptions {
  dataManager: DataManager;
  storageAdapter: StorageAdapter;
  aiManager: AIManager;
  worldManager: WorldManager;
  npcManager: NPCManager;
  relationshipManager: RelationshipManager;
  eventEngine: EventEngine;
}

export class LivingWorldEngine {
  private readonly dataManager: DataManager;
  private readonly storageAdapter: StorageAdapter;
  private readonly worldManager: WorldManager;
  private readonly npcManager: NPCManager;
  private readonly relationshipManager: RelationshipManager;
  private readonly eventEngine: EventEngine;
  private readonly narrator: LivingWorldNarrator;
  private readonly txGuard: IntegrityTransactionGuard;

  private readonly locks = new Map<string, Promise<unknown>>();
  private sharedCache: SharedLivingWorldStore | null = null;
  private recoveryNotice: string | null = null;

  constructor(options: LivingWorldEngineOptions) {
    this.dataManager = options.dataManager;
    this.storageAdapter = options.storageAdapter;
    this.worldManager = options.worldManager;
    this.npcManager = options.npcManager;
    this.relationshipManager = options.relationshipManager;
    this.eventEngine = options.eventEngine;
    this.narrator = new LivingWorldNarrator(options.aiManager);
    this.txGuard = new IntegrityTransactionGuard(options.storageAdapter);
  }

  getRecoveryNotice(): string | null {
    return this.recoveryNotice;
  }

  clearSharedCacheForTest(): void {
    this.sharedCache = null;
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

  private async createEmptyPersonalStore(
    characterId: string,
    ownerPlayerId: string,
    nowMs: number = Date.now()
  ): Promise<PersonalLivingWorldStore> {
    const worldTime = await this.worldManager.getWorldTime(nowMs);
    const runtime = await this.worldManager.ensureRuntimeLoaded(nowMs);
    const environment = computeEnvironmentSnapshot(worldTime, runtime.weatherOverridesByRegion);
    return {
      schemaVersion: LIVING_WORLD_SCHEMA_VERSION,
      characterId,
      ownerPlayerId,
      checkpoint: {
        lastSimulatedGameMinutes: worldTime.totalGameMinutes,
        lastBatchId: null,
        status: 'idle',
        inProgressBatchKey: null,
        processedBatchKeys: [],
        deadLetterBatches: [],
        lastRunLatencyMs: 0,
        totalBatchesProcessed: 0,
      },
      environment,
      locationsById: createInitialLocationsState(),
      institutional: createInitialInstitutionalState(),
      groupsById: createInitialGroups(),
      reputation: createInitialScopedReputation(),
      rumorsById: {},
      npcEvolutionHistory: [],
      chronicle: [
        {
          chronicleId: `chr_init_${characterId}`,
          scope: 'personal',
          eventId: 'world_genesis',
          gameMinutes: worldTime.totalGameMinutes,
          timestamp: new Date(nowMs).toISOString(),
          locationId: 'loc_acad_courtyard',
          involvedEntityIds: [characterId],
          summary: 'Bước vào Học Viện Ánh Trăng Đen trong tiết Thu khai giảng.',
          impactSummary: 'Thế giới xung quanh bắt đầu vận hành theo dòng thời gian thực tế.',
          verificationState: 'verified',
          visibilityScope: 'owner_only',
        },
      ],
      provenance: [],
      newsFeed: [
        {
          newsId: `news_init_${characterId}`,
          title: 'Chào Mừng Niên Khóa Phép Thuật Mới',
          body: 'Học viện Ánh Trăng Đen và Phố Đèn Hổ Phách đón các học viên mới giữa tiết trời thu dịu nhẹ.',
          aiNarration: null,
          usedAI: false,
          scope: 'personal',
          category: 'institution',
          gameMinutes: worldTime.totalGameMinutes,
          timestamp: new Date(nowMs).toISOString(),
        },
      ],
      personalLegacyNotes: ['Khởi đầu hành trình phù thủy tại Học Viện Ánh Trăng Đen.'],
      executedEventChainKeys: [],
      processedActionIds: [],
      updatedAt: new Date(nowMs).toISOString(),
    };
  }

  private async sanitizePersonalStore(
    raw: Partial<PersonalLivingWorldStore>,
    characterId: string,
    ownerPlayerId: string,
    nowMs: number
  ): Promise<PersonalLivingWorldStore> {
    const base = await this.createEmptyPersonalStore(characterId, ownerPlayerId, nowMs);
    const initialLocs = base.locationsById;
    const rawLocs = raw.locationsById && typeof raw.locationsById === 'object' ? raw.locationsById : {};
    const mergedLocs: Record<string, LivingLocationState> = { ...initialLocs };
    for (const [k, v] of Object.entries(rawLocs)) {
      if (v && v.locationId && initialLocs[k]) {
        mergedLocs[k] = {
          ...initialLocs[k],
          ...v,
          history: Array.isArray(v.history)
            ? v.history.slice(-LIVING_WORLD_BOUNDS.MAX_LOCATION_HISTORY)
            : [],
          permanentChanges: Array.isArray(v.permanentChanges) ? v.permanentChanges : [],
          recentEvents: Array.isArray(v.recentEvents) ? v.recentEvents.slice(-8) : [],
        };
      }
    }

    const rawGroups = raw.groupsById && typeof raw.groupsById === 'object' ? raw.groupsById : {};
    const mergedGroups: Record<string, LivingGroupRecord> = { ...base.groupsById };
    for (const [gid, g] of Object.entries(rawGroups)) {
      if (g && g.groupId && mergedGroups[gid]) {
        mergedGroups[gid] = {
          ...mergedGroups[gid],
          ...g,
          activityHistory: Array.isArray(g.activityHistory)
            ? g.activityHistory.slice(-LIVING_WORLD_BOUNDS.MAX_GROUP_HISTORY)
            : mergedGroups[gid].activityHistory,
        };
      }
    }

    const cp = raw.checkpoint;
    return {
      schemaVersion: LIVING_WORLD_SCHEMA_VERSION,
      characterId,
      ownerPlayerId,
      checkpoint: cp && typeof cp === 'object'
        ? {
            lastSimulatedGameMinutes:
              typeof cp.lastSimulatedGameMinutes === 'number'
                ? cp.lastSimulatedGameMinutes
                : base.checkpoint.lastSimulatedGameMinutes,
            lastBatchId: cp.lastBatchId ?? null,
            status: cp.status ?? 'idle',
            inProgressBatchKey: cp.inProgressBatchKey ?? null,
            processedBatchKeys: Array.isArray(cp.processedBatchKeys)
              ? cp.processedBatchKeys.slice(-LIVING_WORLD_BOUNDS.MAX_PROCESSED_BATCH_KEYS)
              : [],
            deadLetterBatches: Array.isArray(cp.deadLetterBatches)
              ? cp.deadLetterBatches.slice(-20)
              : [],
            lastRunLatencyMs: typeof cp.lastRunLatencyMs === 'number' ? cp.lastRunLatencyMs : 0,
            totalBatchesProcessed:
              typeof cp.totalBatchesProcessed === 'number' ? cp.totalBatchesProcessed : 0,
          }
        : base.checkpoint,
      environment:
        raw.environment && raw.environment.weatherByRegion ? raw.environment : base.environment,
      locationsById: mergedLocs,
      institutional:
        raw.institutional && raw.institutional.academyStatus
          ? raw.institutional
          : base.institutional,
      groupsById: mergedGroups,
      reputation:
        raw.reputation && raw.reputation.scopes
          ? {
              scopes: { ...base.reputation.scopes, ...raw.reputation.scopes },
              byNpcId: raw.reputation.byNpcId ?? {},
              history: Array.isArray(raw.reputation.history) ? raw.reputation.history.slice(-60) : [],
            }
          : base.reputation,
      rumorsById: raw.rumorsById && typeof raw.rumorsById === 'object' ? raw.rumorsById : {},
      npcEvolutionHistory: Array.isArray(raw.npcEvolutionHistory)
        ? raw.npcEvolutionHistory.slice(-LIVING_WORLD_BOUNDS.MAX_NPC_EVOLUTION_ENTRIES)
        : [],
      chronicle: Array.isArray(raw.chronicle)
        ? raw.chronicle.slice(-LIVING_WORLD_BOUNDS.MAX_CHRONICLE_ENTRIES)
        : base.chronicle,
      provenance: Array.isArray(raw.provenance)
        ? raw.provenance.slice(-LIVING_WORLD_BOUNDS.MAX_PROVENANCE_ENTRIES)
        : [],
      newsFeed: Array.isArray(raw.newsFeed)
        ? raw.newsFeed.slice(-LIVING_WORLD_BOUNDS.MAX_NEWS_ENTRIES)
        : base.newsFeed,
      personalLegacyNotes: Array.isArray(raw.personalLegacyNotes)
        ? raw.personalLegacyNotes.slice(-30)
        : base.personalLegacyNotes,
      executedEventChainKeys: Array.isArray(raw.executedEventChainKeys)
        ? raw.executedEventChainKeys.slice(-LIVING_WORLD_BOUNDS.MAX_EXECUTED_CHAIN_KEYS)
        : [],
      processedActionIds: Array.isArray(raw.processedActionIds)
        ? raw.processedActionIds.slice(-LIVING_WORLD_BOUNDS.MAX_PROCESSED_ACTION_IDS)
        : [],
      updatedAt: raw.updatedAt ?? new Date(nowMs).toISOString(),
    };
  }

  private async loadPersonalStoreUnlocked(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<PersonalLivingWorldStore>> {
    if (!actorPlayerId || actorPlayerId !== targetOwnerId) {
      return {
        ok: false,
        error: 'Từ chối truy cập Thế Giới Cá Nhân của người chơi khác.',
      };
    }

    const res = await this.dataManager.loadScopedData<PersonalLivingWorldStore>(
      actorPlayerId,
      targetOwnerId,
      getPersonalLivingWorldDomainKey(characterId)
    );

    if (res.ok && res.data && typeof res.data === 'object') {
      const sanitized = await this.sanitizePersonalStore(
        res.data,
        characterId,
        targetOwnerId,
        nowMs
      );
      return { ok: true, data: sanitized };
    }

    if (!res.ok && res.error) {
      this.recoveryNotice = `Dữ liệu Thế Giới Sống cá nhân bị lỗi định dạng và đã khôi phục an toàn (${res.error}).`;
    }

    const fresh = await this.createEmptyPersonalStore(characterId, targetOwnerId, nowMs);
    await this.savePersonalStoreUnlocked(fresh, nowMs);
    return { ok: true, data: fresh };
  }

  private async savePersonalStoreUnlocked(
    store: PersonalLivingWorldStore,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<void>> {
    store.updatedAt = new Date(nowMs).toISOString();
    return this.dataManager.saveScopedData(
      store.ownerPlayerId,
      store.ownerPlayerId,
      getPersonalLivingWorldDomainKey(store.characterId),
      store
    );
  }

  async loadSharedLivingWorldStore(nowMs: number = Date.now()): Promise<SharedLivingWorldStore> {
    if (this.sharedCache) {
      return this.sharedCache;
    }

    const worldTime = await this.worldManager.getWorldTime(nowMs);
    const runtime = await this.worldManager.ensureRuntimeLoaded(nowMs);
    const env = computeEnvironmentSnapshot(worldTime, runtime.weatherOverridesByRegion);

    const res = await this.storageAdapter.getItem(SHARED_LIVING_WORLD_KEY);
    if (res.ok && res.data) {
      try {
        const parsed = JSON.parse(res.data) as Partial<SharedLivingWorldStore>;
        if (parsed && typeof parsed === 'object' && parsed.locationsById && parsed.groupsById) {
          this.sharedCache = {
            schemaVersion: LIVING_WORLD_SCHEMA_VERSION,
            version: typeof parsed.version === 'number' ? parsed.version : 1,
            checkpoint: parsed.checkpoint ?? {
              lastSimulatedGameMinutes: worldTime.totalGameMinutes,
              lastBatchId: null,
              status: 'idle',
              inProgressBatchKey: null,
              processedBatchKeys: [],
              deadLetterBatches: [],
              lastRunLatencyMs: 0,
              totalBatchesProcessed: 0,
            },
            environment: parsed.environment ?? env,
            locationsById: { ...createInitialLocationsState(), ...parsed.locationsById },
            institutional: parsed.institutional ?? createInitialInstitutionalState(),
            groupsById: { ...createInitialGroups(), ...parsed.groupsById },
            sharedRumorsById: parsed.sharedRumorsById ?? {},
            chronicle: Array.isArray(parsed.chronicle)
              ? parsed.chronicle.slice(-LIVING_WORLD_BOUNDS.MAX_CHRONICLE_ENTRIES)
              : [],
            provenance: Array.isArray(parsed.provenance)
              ? parsed.provenance.slice(-LIVING_WORLD_BOUNDS.MAX_PROVENANCE_ENTRIES)
              : [],
            sharedNewsFeed: Array.isArray(parsed.sharedNewsFeed)
              ? parsed.sharedNewsFeed.slice(-LIVING_WORLD_BOUNDS.MAX_NEWS_ENTRIES)
              : [],
            processedActionIds: Array.isArray(parsed.processedActionIds)
              ? parsed.processedActionIds.slice(-LIVING_WORLD_BOUNDS.MAX_PROCESSED_ACTION_IDS)
              : [],
            updatedAt: parsed.updatedAt ?? new Date(nowMs).toISOString(),
          };
          return this.sharedCache;
        }
        this.recoveryNotice =
          'Dữ liệu Thế Giới Chung bị sai cấu trúc; hệ thống đã khôi phục bản mặc định.';
      } catch {
        this.recoveryNotice =
          'Không đọc được dữ liệu Thế Giới Chung (JSON hỏng); hệ thống đã tự khôi phục an toàn.';
      }
    }

    const fresh: SharedLivingWorldStore = {
      schemaVersion: LIVING_WORLD_SCHEMA_VERSION,
      version: 1,
      checkpoint: {
        lastSimulatedGameMinutes: worldTime.totalGameMinutes,
        lastBatchId: null,
        status: 'idle',
        inProgressBatchKey: null,
        processedBatchKeys: [],
        deadLetterBatches: [],
        lastRunLatencyMs: 0,
        totalBatchesProcessed: 0,
      },
      environment: env,
      locationsById: createInitialLocationsState(),
      institutional: createInitialInstitutionalState(),
      groupsById: createInitialGroups(),
      sharedRumorsById: {},
      chronicle: [
        {
          chronicleId: 'chr_shared_genesis',
          scope: 'world',
          eventId: 'world_genesis',
          gameMinutes: worldTime.totalGameMinutes,
          timestamp: new Date(nowMs).toISOString(),
          locationId: 'loc_acad_great_hall',
          involvedEntityIds: ['npc_hp_dumbledore', 'npc_hp_mcgonagall'],
          summary: 'Niên khóa mới chính thức mở màn tại Học Viện Ánh Trăng Đen.',
          impactSummary: 'Các khu vực Học viện và Phố Đèn Hổ Phách bước vào chu kỳ hoạt động chung.',
          verificationState: 'verified',
          visibilityScope: 'public',
        },
      ],
      provenance: [],
      sharedNewsFeed: [
        {
          newsId: 'snews_genesis',
          title: 'Biên Niên Thế Giới Chung Khởi Động',
          body: 'Các biến cố cộng đồng và thay đổi môi trường chung sẽ được lưu lại cho toàn bộ phù thủy.',
          aiNarration: null,
          usedAI: false,
          scope: 'shared',
          category: 'chronicle',
          gameMinutes: worldTime.totalGameMinutes,
          timestamp: new Date(nowMs).toISOString(),
        },
      ],
      processedActionIds: [],
      updatedAt: new Date(nowMs).toISOString(),
    };
    this.sharedCache = fresh;
    await this.storageAdapter.setItem(SHARED_LIVING_WORLD_KEY, JSON.stringify(fresh));
    return fresh;
  }

  /**
   * Cung cấp override địa điểm hiện hành cho WorldRouting (0 khóa lồng nhau).
   */
  async getLivingLocationOverrides(
    actorPlayerId: string,
    characterId: string,
    nowMs: number = Date.now()
  ): Promise<LivingLocationOverrideMap> {
    const res = await this.loadPersonalStoreUnlocked(actorPlayerId, actorPlayerId, characterId, nowMs);
    const shared = await this.loadSharedLivingWorldStore(nowMs);
    const map: LivingLocationOverrideMap = {};
    const personalLocs = res.ok && res.data ? res.data.locationsById : {};

    for (const locId of Object.keys(shared.locationsById)) {
      const sLoc = shared.locationsById[locId];
      const pLoc = personalLocs[locId];
      // Đóng cửa từ shared hoặc personal đều chặn đường đi an toàn
      const isClosed = sLoc?.isOpenOverride === false || pLoc?.isOpenOverride === false;
      const isSpecialOpen =
        !isClosed && (pLoc?.isOpenOverride === true || sLoc?.isOpenOverride === true);
      map[locId] = {
        isOpenOverride: isClosed ? false : isSpecialOpen ? true : null,
        closedOverrideReason:
          pLoc?.isOpenOverride === false
            ? pLoc.closedOverrideReason
            : sLoc?.isOpenOverride === false
              ? sLoc.closedOverrideReason
              : null,
        safetyLevel: pLoc?.safetyLevel ?? sLoc?.safetyLevel,
      };
    }
    return map;
  }

  /**
   * Khôi phục checkpoint bị gián đoạn (crash/reload khi batch đang `in_progress`) mà không chạy trùng lặp.
   */
  private async resumeInterruptedSimulationIfNeededUnlocked(
    store: PersonalLivingWorldStore,
    nowMs: number
  ): Promise<boolean> {
    if (store.checkpoint.status !== 'in_progress') {
      return false;
    }

    const stuckBatch = store.checkpoint.inProgressBatchKey;
    if (stuckBatch && !store.checkpoint.processedBatchKeys.includes(stuckBatch)) {
      store.checkpoint.processedBatchKeys.push(stuckBatch);
      if (
        store.checkpoint.processedBatchKeys.length >
        LIVING_WORLD_BOUNDS.MAX_PROCESSED_BATCH_KEYS
      ) {
        store.checkpoint.processedBatchKeys = store.checkpoint.processedBatchKeys.slice(
          -LIVING_WORLD_BOUNDS.MAX_PROCESSED_BATCH_KEYS
        );
      }
      store.checkpoint.totalBatchesProcessed += 1;
      store.chronicle = appendBoundedChronicle(store.chronicle, {
        chronicleId: `chr_rec_${nowMs}`,
        scope: 'personal',
        eventId: 'checkpoint_recovery',
        gameMinutes: store.checkpoint.lastSimulatedGameMinutes,
        timestamp: new Date(nowMs).toISOString(),
        locationId: 'loc_acad_courtyard',
        involvedEntityIds: [],
        summary: `Khôi phục phiên mô phỏng bị gián đoạn (${stuckBatch}).`,
        impactSummary: 'Trạng thái thế giới được nối tiếp an toàn không lặp dữ liệu.',
        verificationState: 'verified',
        visibilityScope: 'owner_only',
      });
    }

    store.checkpoint.status = 'recovered';
    store.checkpoint.inProgressBatchKey = null;
    await this.savePersonalStoreUnlocked(store, nowMs);
    return true;
  }

  /**
   * Mô phỏng Thế Giới Sống & Offline Catch-Up (§4, §15, §20):
   * - Dùng batch milestone (tối đa 8 batch) khi người chơi offline nhiều ngày/tuần.
   * - Kiểm tra Checkpoint & Idempotency `processedBatchKeys` để không xử lý trùng.
   * - Phối hợp WorldClock, NPCManager, RelationshipManager, EventEngine (0 lượt gọi AI).
   */
  async runWorldSimulationTick(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    nowMs?: number;
    actionId?: string;
  }): Promise<
    StorageOperationResult<{
      batchesExecuted: number;
      skippedDuplicateBatches: number;
      recoveredFromInterrupt: boolean;
      relayedRumorsCount: number;
      changedLocationIds: string[];
      changedGroupIds: string[];
      currentGameMinutes: number;
    }>
  > {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền chạy mô phỏng cho nhân vật khác.' };
    }

    const charId = input.character.identity.characterId;
    return this.runWithLock(`living:${charId}`, async () => {
      const startedAt = Date.now();
      const nowMs = input.nowMs ?? Date.now();
      const storeRes = await this.loadPersonalStoreUnlocked(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        nowMs
      );
      if (!storeRes.ok || !storeRes.data) {
        return { ok: false, error: storeRes.error };
      }

      const store = storeRes.data;
      if (input.actionId && store.processedActionIds.includes(input.actionId)) {
        return {
          ok: true,
          data: {
            batchesExecuted: 0,
            skippedDuplicateBatches: 1,
            recoveredFromInterrupt: false,
            relayedRumorsCount: 0,
            changedLocationIds: [],
            changedGroupIds: [],
            currentGameMinutes: store.checkpoint.lastSimulatedGameMinutes,
          },
        };
      }

      const recoveredFromInterrupt = await this.resumeInterruptedSimulationIfNeededUnlocked(
        store,
        nowMs
      );

      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const runtime = await this.worldManager.ensureRuntimeLoaded(nowMs);
      const worldStateRes = await this.worldManager.loadCharacterWorldState(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId
      );
      const playerLocId =
        worldStateRes.ok && worldStateRes.data
          ? worldStateRes.data.currentLocationId
          : 'loc_acad_courtyard';

      // Đồng bộ NPC lịch trình, Quan hệ & Sự kiện động (đều là 0 lượt gọi AI)
      await this.npcManager.simulateWorldTick({
        playerLocationId: playerLocId,
        nowMs,
      });
      const npcProfiles = await this.npcManager.listStaticProfiles();
      await this.relationshipManager.stepRelationshipWorldTick({
        actorPlayerId: input.actorPlayerId,
        ownerPlayerId: input.character.identity.ownerPlayerId,
        character: input.character,
        npcs: npcProfiles,
        currentGameMinutes: worldTime.totalGameMinutes,
      });
      await this.eventEngine.evaluateEventsAndCatchUp({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        nowMs,
      });

      const batches = computeOfflineSimulationMilestones(
        store.checkpoint.lastSimulatedGameMinutes,
        worldTime.totalGameMinutes
      );

      let batchesExecuted = 0;
      let skippedDuplicateBatches = 0;
      let relayedRumorsCount = 0;
      const changedLocationSet = new Set<string>();
      const changedGroupSet = new Set<string>();

      const npcStates = await this.npcManager.getAllDynamicStatesSnapshot(nowMs);
      const socialGraph = await this.relationshipManager.ensureNpcSocialGraphLoaded(
        worldTime.totalGameMinutes
      );

      if (batches.length === 0) {
        // Vẫn cập nhật môi trường & thử lan truyền tin đồn 1 bước nếu đủ thời gian trôi qua
        store.environment = computeEnvironmentSnapshot(worldTime, runtime.weatherOverridesByRegion);
        const rumorStep = propagateRumorsStep({
          rumorsById: store.rumorsById,
          npcProfiles,
          npcStatesById: npcStates,
          socialGraph,
          groupsById: store.groupsById,
          gameMinutes: worldTime.totalGameMinutes,
        });
        store.rumorsById = rumorStep.rumorsById;
        relayedRumorsCount += rumorStep.relayedCount;
      } else {
        for (const batch of batches) {
          if (store.checkpoint.processedBatchKeys.includes(batch.batchKey)) {
            skippedDuplicateBatches += 1;
            continue;
          }

          // Ghi trạng thái in_progress xuống storage trước khi xử lý batch (checkpoint resilience §20)
          store.checkpoint.status = 'in_progress';
          store.checkpoint.inProgressBatchKey = batch.batchKey;
          await this.savePersonalStoreUnlocked(store, nowMs);

          try {
            const nowIso = new Date(nowMs).toISOString();
            const envSnap = computeEnvironmentSnapshot(worldTime, runtime.weatherOverridesByRegion);
            store.environment = envSnap;

            const locStep = evolveLocationsStep({
              locationsById: store.locationsById,
              environment: envSnap,
              institutional: store.institutional,
              worldTime,
              gameMinutes: batch.toGameMinutes,
              nowIso,
              visibilityScope: 'personal',
              provenanceList: store.provenance,
            });
            store.locationsById = locStep.locationsById;
            store.provenance = locStep.provenanceList;
            locStep.changedLocationIds.forEach((id) => changedLocationSet.add(id));

            const grpStep = evolveGroupsStep({
              groupsById: store.groupsById,
              institutionalStatus: store.institutional.academyStatus,
              worldTime,
              gameMinutes: batch.toGameMinutes,
              nowIso,
              scope: 'personal',
              provenanceList: store.provenance,
            });
            store.groupsById = grpStep.groupsById;
            store.provenance = grpStep.provenanceList;
            grpStep.changedGroupIds.forEach((id) => changedGroupSet.add(id));

            const rumorStep = propagateRumorsStep({
              rumorsById: store.rumorsById,
              npcProfiles,
              npcStatesById: npcStates,
              socialGraph,
              groupsById: store.groupsById,
              gameMinutes: batch.toGameMinutes,
            });
            store.rumorsById = rumorStep.rumorsById;
            relayedRumorsCount += rumorStep.relayedCount;

            store.checkpoint.lastSimulatedGameMinutes = batch.toGameMinutes;
            store.checkpoint.lastBatchId = batch.batchKey;
            store.checkpoint.inProgressBatchKey = null;
            store.checkpoint.processedBatchKeys.push(batch.batchKey);
            if (
              store.checkpoint.processedBatchKeys.length >
              LIVING_WORLD_BOUNDS.MAX_PROCESSED_BATCH_KEYS
            ) {
              store.checkpoint.processedBatchKeys = store.checkpoint.processedBatchKeys.slice(
                -LIVING_WORLD_BOUNDS.MAX_PROCESSED_BATCH_KEYS
              );
            }
            store.checkpoint.totalBatchesProcessed += 1;
            batchesExecuted += 1;
          } catch (err) {
            store.checkpoint.deadLetterBatches.push({
              batchKey: batch.batchKey,
              error: err instanceof Error ? err.message : 'Lỗi mô phỏng batch không xác định',
              failedAt: new Date(nowMs).toISOString(),
            });
            if (store.checkpoint.deadLetterBatches.length > 20) {
              store.checkpoint.deadLetterBatches = store.checkpoint.deadLetterBatches.slice(-20);
            }
            store.checkpoint.inProgressBatchKey = null;
            store.checkpoint.status = 'completed';
          }
        }
      }

      if (changedLocationSet.size > 0 || changedGroupSet.size > 0) {
        const locNames = Array.from(changedLocationSet)
          .slice(0, 2)
          .map((id) => getLocationById(id)?.name || id);
        const grpNames = Array.from(changedGroupSet)
          .slice(0, 2)
          .map((id) => store.groupsById[id]?.name || id);
        const summaryParts: string[] = [];
        if (locNames.length > 0) summaryParts.push(`Biến động tại ${locNames.join(', ')}`);
        if (grpNames.length > 0) summaryParts.push(`Hoạt động của ${grpNames.join(', ')}`);
        store.chronicle = appendBoundedChronicle(store.chronicle, {
          chronicleId: `chr_sim_${worldTime.totalGameMinutes}`,
          scope: 'world',
          eventId: 'world_simulation_tick',
          gameMinutes: worldTime.totalGameMinutes,
          timestamp: new Date(nowMs).toISOString(),
          locationId: Array.from(changedLocationSet)[0] ?? 'loc_acad_courtyard',
          involvedEntityIds: Array.from(changedGroupSet),
          summary: summaryParts.join(' · '),
          impactSummary: 'Thế giới tự vận hành và ghi nhận chuyển biến theo thời gian.',
          verificationState: 'verified',
          visibilityScope: 'public',
        });
      }

      if (input.actionId) {
        store.processedActionIds.push(input.actionId);
        if (store.processedActionIds.length > LIVING_WORLD_BOUNDS.MAX_PROCESSED_ACTION_IDS) {
          store.processedActionIds = store.processedActionIds.slice(
            -LIVING_WORLD_BOUNDS.MAX_PROCESSED_ACTION_IDS
          );
        }
      }

      store.checkpoint.status = 'completed';
      store.checkpoint.lastRunLatencyMs = Math.max(0, Date.now() - startedAt);
      const saveRes = await this.savePersonalStoreUnlocked(store, nowMs);
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }

      return {
        ok: true,
        data: {
          batchesExecuted,
          skippedDuplicateBatches,
          recoveredFromInterrupt,
          relayedRumorsCount,
          changedLocationIds: Array.from(changedLocationSet),
          changedGroupIds: Array.from(changedGroupSet),
          currentGameMinutes: worldTime.totalGameMinutes,
        },
      };
    });
  }

  /**
   * Phản ánh hậu quả từ sự kiện cốt truyện (Prompt 08) sang Thế Giới Sống (0 lượt gọi AI).
   */
  async applyStoryDecisionImpact(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    eventId: string;
    choiceId: string;
    scope: 'personal' | 'shared_world';
    locationId: string;
    participants: string[];
    summary: string;
    reputationDelta: number;
    gameMinutes: number;
    nowMs?: number;
  }): Promise<StorageOperationResult<void>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không được phép tác động Thế Giới Sống thay người chơi khác.' };
    }

    const charId = input.character.identity.characterId;
    const execCore = async (): Promise<StorageOperationResult<void>> => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const res = await this.loadPersonalStoreUnlocked(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        nowMs
      );
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error };
      }
      const store = res.data;
      const shared = await this.loadSharedLivingWorldStore(nowMs);
      const actionKey = `story:${input.eventId}:${input.choiceId}`;
      if (store.processedActionIds.includes(actionKey)) {
        return { ok: true };
      }

      // 1. Scoped Reputation update
      if (input.reputationDelta !== 0) {
        const repScopes: ReputationScopeKey[] =
          input.choiceId.includes('yard') || input.choiceId.includes('hagrid')
            ? ['courage_deeds', 'friend_circle']
            : input.choiceId.includes('comm')
              ? ['town_community', 'courage_deeds']
              : ['academy', 'academic_deeds'];
        for (const sc of repScopes) {
          const prevVal = store.reputation.scopes[sc] ?? 0;
          const nextVal = clampScore(prevVal + input.reputationDelta, -100, 100);
          store.reputation.scopes[sc] = nextVal;
          store.reputation.history.push({
            entryId: `rep_${input.gameMinutes}_${sc}`,
            scope: sc,
            delta: input.reputationDelta,
            sourceEventId: input.eventId,
            reason: input.summary,
            witnessedByNpcIds: input.participants,
            gameMinutes: input.gameMinutes,
            timestamp: nowIso,
          });
          store.provenance = appendBoundedProvenance(store.provenance, {
            provenanceId: `prov_rep_${input.gameMinutes}_${sc}`,
            targetType: 'reputation',
            targetId: sc,
            fieldOrAspect: 'score',
            previousValue: String(prevVal),
            newValue: String(nextVal),
            cause: input.summary,
            triggerEventId: input.eventId,
            involvedEntityIds: [charId, ...input.participants],
            scope: 'personal',
            gameMinutes: input.gameMinutes,
            timestamp: nowIso,
            reversible: true,
            changeOrigin: 'player_action',
          });
        }
        store.reputation.history = store.reputation.history.slice(-60);
      }

      // 2. Choice-specific Living World evolution
      if (input.choiceId === 'choice_bell_report_dumbledore') {
        const prevInst = store.institutional.academyStatus;
        store.institutional.academyStatus = 'heightened_security';
        store.institutional.recentInstitutionalChanges.push({
          changeId: `inst_${input.gameMinutes}`,
          summary: 'Giáo sư Dumbledore tăng cường tuần tra sau báo cáo Tiếng Chuông Bạc.',
          triggerEventId: input.eventId,
          gameMinutes: input.gameMinutes,
        });
        store.provenance = appendBoundedProvenance(store.provenance, {
          provenanceId: `prov_inst_${input.gameMinutes}`,
          targetType: 'institution',
          targetId: 'academy_council',
          fieldOrAspect: 'academyStatus',
          previousValue: prevInst,
          newValue: 'heightened_security',
          cause: 'Học viên báo cáo trung thực mảnh bụi Chuông Bạc.',
          triggerEventId: input.eventId,
          involvedEntityIds: [charId, 'npc_hp_dumbledore'],
          scope: 'personal',
          gameMinutes: input.gameMinutes,
          timestamp: nowIso,
          reversible: true,
          changeOrigin: 'player_action',
        });
      } else if (input.choiceId === 'choice_bell_quiet_with_hermione') {
        store.reputation.scopes.secrecy_deeds = clampScore(
          store.reputation.scopes.secrecy_deeds + 10,
          -100,
          100
        );
        // Tin đồn/thông tin CHỈ nằm trong nhóm chứng kiến trực tiếp (Hermione & Minh Nhật)
        const rumorId = `rum_bell_secret_${charId}`;
        store.rumorsById[rumorId] = {
          infoId: rumorId,
          content: `${input.character.identity.fullName} giữ mẫu bụi ánh bạc từ Đỉnh Chuông Bạc để tự nghiên cứu.`,
          originalFact: 'Thu thập bụi Chuông Bạc cùng Hermione & Minh Nhật.',
          sourceEventId: input.eventId,
          originEntityId: charId,
          originEntityName: input.character.identity.fullName,
          truthStatus: 'true',
          verificationState: 'unverified',
          credibility: 78,
          prominence: 48,
          knownByNpcIds: ['npc_hp_hermione', 'npc_orig_minh_nhat'],
          believedByNpcIds: ['npc_hp_hermione', 'npc_orig_minh_nhat'],
          doubtedByNpcIds: [],
          relayedByNpcIds: [],
          lastRelayedAtGameMinutes: input.gameMinutes,
          createdAtGameMinutes: input.gameMinutes,
          locationId: input.locationId,
          visibilityScope: 'personal',
        };
      } else if (input.choiceId === 'choice_verdict_seal_mirror') {
        const vault = store.locationsById['loc_sec_mirror_vault'];
        if (vault) {
          const chg = recordLocationChange({
            location: vault,
            newSafety: 'safe',
            newActivity: 'restricted',
            newOpenOverride: null,
            triggerEventId: input.eventId,
            reason: 'Hầm Gương Thời Gian đã được phong ấn vĩnh viễn để bảo vệ học viện.',
            gameMinutes: input.gameMinutes,
            nowIso,
            visibilityScope: 'personal',
            changeOrigin: 'player_action',
            permanentNote: 'Hầm Gương được phong ấn vĩnh viễn.',
            provenanceList: store.provenance,
            involvedEntityIds: [charId, 'npc_hp_dumbledore', 'npc_hp_snape'],
          });
          store.locationsById['loc_sec_mirror_vault'] = chg.location;
          store.provenance = chg.provenance;
        }
        store.institutional.academyStatus = 'open';
        store.personalLegacyNotes.push('Người Bảo Hộ: Chủ động phong ấn Hầm Gương Thời Gian.');
      } else if (input.choiceId === 'choice_yard_defend_harry') {
        const gryff = store.groupsById['grp_gryffindor_circle'];
        const slyth = store.groupsById['grp_slytherin_ambition'];
        if (gryff && slyth) {
          gryff.influence = clampScore(gryff.influence + 4, 0, 100);
          gryff.relationsByGroupId['grp_slytherin_ambition'] = 'hostile';
          slyth.relationsByGroupId['grp_gryffindor_circle'] = 'hostile';
          gryff.activityHistory.push({
            logId: `glog_${input.gameMinutes}_yard`,
            gameMinutes: input.gameMinutes,
            timestamp: nowIso,
            summary: `${input.character.identity.fullName} đứng ra bảo vệ Harry & Ron trước Draco tại Sân Tập.`,
            triggerEventId: input.eventId,
            statusAfter: 'growing',
          });
          gryff.status = 'growing';
          gryff.updatedAtGameMinutes = input.gameMinutes;
        }
        const rumorId = `rum_yard_duel_${charId}`;
        store.rumorsById[rumorId] = {
          infoId: rumorId,
          content: `${input.character.identity.fullName} đã đối đầu trực diện với Draco để bảo vệ Harry và Ron tại Sân Tập.`,
          originalFact: 'Va chạm tại Sân Tập Đũa Phép.',
          sourceEventId: input.eventId,
          originEntityId: charId,
          originEntityName: input.character.identity.fullName,
          truthStatus: 'true',
          verificationState: 'verified',
          credibility: 88,
          prominence: 65,
          knownByNpcIds: ['npc_hp_harry', 'npc_hp_ron', 'npc_hp_draco', 'npc_hp_cedric'],
          believedByNpcIds: ['npc_hp_harry', 'npc_hp_ron', 'npc_hp_cedric'],
          doubtedByNpcIds: [],
          relayedByNpcIds: [],
          lastRelayedAtGameMinutes: input.gameMinutes,
          createdAtGameMinutes: input.gameMinutes,
          locationId: input.locationId,
          visibilityScope: 'personal',
        };
      } else if (input.choiceId === 'choice_comm_channel_ward') {
        // Đóng góp thế giới chung -> cập nhật cả SharedLivingWorldStore một cách nguyên tử!
        const sq = shared.locationsById['loc_town_square'];
        if (sq) {
          const chg = recordLocationChange({
            location: sq,
            newSafety: 'safe',
            newActivity: 'bustling',
            triggerEventId: input.eventId,
            reason: `${input.character.identity.fullName} góp ma lực gia cố kết giới Quảng Trường Đồng Hồ Đá.`,
            gameMinutes: input.gameMinutes,
            nowIso,
            visibilityScope: 'shared',
            changeOrigin: 'player_action',
            provenanceList: shared.provenance,
            involvedEntityIds: [charId],
          });
          shared.locationsById['loc_town_square'] = chg.location;
          shared.provenance = chg.provenance;
        }
        const guild = shared.groupsById['grp_amber_guild'];
        if (guild) {
          guild.resources = clampScore(guild.resources + 3, 0, 100);
          guild.influence = clampScore(guild.influence + 2, 0, 100);
          guild.activityHistory.push({
            logId: `sglog_${input.gameMinutes}`,
            gameMinutes: input.gameMinutes,
            timestamp: nowIso,
            summary: `${input.character.identity.fullName} hỗ trợ gia cố kết giới cộng đồng tại Phố Đèn Hổ Phách.`,
            triggerEventId: input.eventId,
            statusAfter: guild.status,
          });
        }
        shared.chronicle = appendBoundedChronicle(shared.chronicle, {
          chronicleId: `schr_${input.gameMinutes}_${charId.slice(-4)}`,
          scope: 'shared',
          eventId: input.eventId,
          gameMinutes: input.gameMinutes,
          timestamp: nowIso,
          locationId: input.locationId,
          involvedEntityIds: [charId],
          summary: `${input.character.identity.fullName} tiếp sức cho Kết Giới Quảng Trường Đồng Hồ Đá.`,
          impactSummary: 'Kết giới cộng đồng tại Phố Đèn Hổ Phách được củng cố vững chắc hơn.',
          verificationState: 'verified',
          visibilityScope: 'public',
        });
        shared.version += 1;
        shared.updatedAt = nowIso;
      }

      // 3. Personal Chronicle entry
      store.chronicle = appendBoundedChronicle(store.chronicle, {
        chronicleId: `chr_dec_${input.gameMinutes}_${input.choiceId.slice(-6)}`,
        scope: input.scope === 'shared_world' ? 'shared' : 'personal',
        eventId: input.eventId,
        gameMinutes: input.gameMinutes,
        timestamp: nowIso,
        locationId: input.locationId,
        involvedEntityIds: [charId, ...input.participants],
        summary: input.summary,
        impactSummary: `Lựa chọn đã để lại dấu ấn lâu dài (${input.choiceId}).`,
        verificationState: 'verified',
        visibilityScope: input.scope === 'shared_world' ? 'public' : 'owner_only',
      });

      store.processedActionIds.push(actionKey);
      if (store.processedActionIds.length > LIVING_WORLD_BOUNDS.MAX_PROCESSED_ACTION_IDS) {
        store.processedActionIds = store.processedActionIds.slice(
          -LIVING_WORLD_BOUNDS.MAX_PROCESSED_ACTION_IDS
        );
      }

      // 4. Atomic Commit (Personal + Shared nếu là shared_world)
      const personalKey = getFullScopedStorageKey(
        store.ownerPlayerId,
        getPersonalLivingWorldDomainKey(store.characterId)
      );
      store.updatedAt = nowIso;
      const writes = [{ key: personalKey, value: JSON.stringify(store) }];
      if (input.scope === 'shared_world') {
        writes.push({ key: SHARED_LIVING_WORLD_KEY, value: JSON.stringify(shared) });
      }
      const txRes = await this.txGuard.executeAtomicWrites(writes);
      if (!txRes.ok) {
        return { ok: false, error: txRes.error };
      }
      if (input.scope === 'shared_world') {
        this.sharedCache = shared;
      }
      return { ok: true };
    };

    if (input.scope === 'shared_world') {
      return this.runWithLock('living_shared', () =>
        this.runWithLock(`living:${charId}`, execCore)
      );
    }
    return this.runWithLock(`living:${charId}`, execCore);
  }

  /**
   * Cập nhật trạng thái một địa điểm cụ thể với Transaction + Provenance + Điều hướng an toàn (§10, §13, §18).
   */
  async applyLocationStatusChange(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    locationId: string;
    newSafety?: LocationSafetyLevel;
    newActivity?: LocationActivityLevel;
    newOpenOverride?: boolean | null;
    closedOverrideReason?: string | null;
    triggerEventId: string;
    reason: string;
    permanentNote?: string;
    scope?: 'personal' | 'shared';
    changeOrigin?: ChangeOriginKind;
    nowMs?: number;
  }): Promise<StorageOperationResult<LivingLocationState>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền sửa đổi trạng thái địa điểm của nhân vật khác.' };
    }
    const scope = input.scope ?? 'personal';
    const charId = input.character.identity.characterId;

    const runCore = async (): Promise<StorageOperationResult<LivingLocationState>> => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const res = await this.loadPersonalStoreUnlocked(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        nowMs
      );
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error };
      }
      const store = res.data;
      const current = store.locationsById[input.locationId];
      if (!current) {
        return { ok: false, error: `Địa điểm "${input.locationId}" không tồn tại trong hệ thống.` };
      }

      const chg = recordLocationChange({
        location: current,
        newSafety: input.newSafety,
        newActivity: input.newActivity,
        newOpenOverride: input.newOpenOverride,
        closedOverrideReason: input.closedOverrideReason,
        triggerEventId: input.triggerEventId,
        reason: input.reason,
        gameMinutes: worldTime.totalGameMinutes,
        nowIso,
        visibilityScope: scope,
        changeOrigin: input.changeOrigin ?? 'simulation',
        permanentNote: input.permanentNote,
        provenanceList: store.provenance,
        involvedEntityIds: [charId],
      });
      store.locationsById[input.locationId] = chg.location;
      store.provenance = chg.provenance;

      if (scope === 'shared') {
        const shared = await this.loadSharedLivingWorldStore(nowMs);
        const sCur = shared.locationsById[input.locationId] ?? current;
        const sChg = recordLocationChange({
          location: sCur,
          newSafety: input.newSafety,
          newActivity: input.newActivity,
          newOpenOverride: input.newOpenOverride,
          closedOverrideReason: input.closedOverrideReason,
          triggerEventId: input.triggerEventId,
          reason: input.reason,
          gameMinutes: worldTime.totalGameMinutes,
          nowIso,
          visibilityScope: 'shared',
          changeOrigin: input.changeOrigin ?? 'simulation',
          permanentNote: input.permanentNote,
          provenanceList: shared.provenance,
          involvedEntityIds: [charId],
        });
        shared.locationsById[input.locationId] = sChg.location;
        shared.provenance = sChg.provenance;
        shared.version += 1;
        shared.updatedAt = nowIso;

        const personalKey = getFullScopedStorageKey(
          store.ownerPlayerId,
          getPersonalLivingWorldDomainKey(charId)
        );
        const txRes = await this.txGuard.executeAtomicWrites([
          { key: personalKey, value: JSON.stringify(store) },
          { key: SHARED_LIVING_WORLD_KEY, value: JSON.stringify(shared) },
        ]);
        if (!txRes.ok) {
          return { ok: false, error: txRes.error };
        }
        this.sharedCache = shared;
      } else {
        const saveRes = await this.savePersonalStoreUnlocked(store, nowMs);
        if (!saveRes.ok) {
          return { ok: false, error: saveRes.error };
        }
      }

      return { ok: true, data: chg.location };
    };

    if (scope === 'shared') {
      return this.runWithLock('living_shared', () =>
        this.runWithLock(`living:${charId}`, runCore)
      );
    }
    return this.runWithLock(`living:${charId}`, runCore);
  }

  /**
   * Đổi chính sách vận hành Học Viện (mở / tăng cường an ninh / lễ hội / giới nghiêm).
   */
  async applyInstitutionalPolicyChange(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    newStatus: AcademyOperationalStatus;
    summary: string;
    triggerEventId: string;
    scope?: 'personal' | 'shared';
    nowMs?: number;
  }): Promise<StorageOperationResult<AcademyOperationalStatus>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền thay đổi quy chế cho nhân vật khác.' };
    }
    const scope = input.scope ?? 'personal';
    const charId = input.character.identity.characterId;

    const runCore = async (): Promise<StorageOperationResult<AcademyOperationalStatus>> => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const res = await this.loadPersonalStoreUnlocked(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        nowMs
      );
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error };
      }
      const store = res.data;
      const prevStatus = store.institutional.academyStatus;
      store.institutional.academyStatus = input.newStatus;
      store.institutional.recentInstitutionalChanges.push({
        changeId: `inst_${worldTime.totalGameMinutes}_${Math.random().toString(36).slice(2, 5)}`,
        summary: input.summary,
        triggerEventId: input.triggerEventId,
        gameMinutes: worldTime.totalGameMinutes,
      });
      store.provenance = appendBoundedProvenance(store.provenance, {
        provenanceId: `prov_inst_${worldTime.totalGameMinutes}`,
        targetType: 'institution',
        targetId: 'academy_council',
        fieldOrAspect: 'academyStatus',
        previousValue: prevStatus,
        newValue: input.newStatus,
        cause: input.summary,
        triggerEventId: input.triggerEventId,
        involvedEntityIds: ['npc_hp_dumbledore', 'npc_hp_mcgonagall'],
        scope,
        gameMinutes: worldTime.totalGameMinutes,
        timestamp: nowIso,
        reversible: true,
        changeOrigin: 'simulation',
      });

      const locStep = evolveLocationsStep({
        locationsById: store.locationsById,
        environment: store.environment,
        institutional: store.institutional,
        worldTime,
        gameMinutes: worldTime.totalGameMinutes,
        nowIso,
        visibilityScope: scope,
        provenanceList: store.provenance,
      });
      store.locationsById = locStep.locationsById;
      store.provenance = locStep.provenanceList;

      await this.savePersonalStoreUnlocked(store, nowMs);
      return { ok: true, data: input.newStatus };
    };

    return this.runWithLock(`living:${charId}`, runCore);
  }

  /**
   * Tiến hóa Nhóm / Phe phái có nguyên nhân & nhật ký minh bạch (§7).
   */
  async updateGroupStandingWithCause(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    groupId: string;
    resourcesDelta?: number;
    influenceDelta?: number;
    newStatus?: GroupStatus;
    relationShift?: { targetGroupId: string; standing: GroupRelationStanding };
    cause: string;
    triggerEventId: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<LivingGroupRecord>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Từ chối cập nhật nhóm cho nhân vật khác.' };
    }
    const charId = input.character.identity.characterId;

    return this.runWithLock(`living:${charId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const res = await this.loadPersonalStoreUnlocked(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        nowMs
      );
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error };
      }
      const store = res.data;
      const g = store.groupsById[input.groupId];
      if (!g) {
        return { ok: false, error: `Không tìm thấy nhóm "${input.groupId}".` };
      }

      const prevSnap = `res=${g.resources},inf=${g.influence},st=${g.status}`;
      const nextRes = clampScore(g.resources + (input.resourcesDelta ?? 0), 0, 100);
      const nextInf = clampScore(g.influence + (input.influenceDelta ?? 0), 0, 100);
      const nextStatus: GroupStatus = input.newStatus ?? g.status;
      const nextRel = { ...g.relationsByGroupId };
      if (input.relationShift) {
        nextRel[input.relationShift.targetGroupId] = input.relationShift.standing;
      }

      const updated: LivingGroupRecord = {
        ...g,
        resources: nextRes,
        influence: nextInf,
        status: nextStatus,
        relationsByGroupId: nextRel,
        activityHistory: [
          ...g.activityHistory,
          {
            logId: `glog_${worldTime.totalGameMinutes}_${Math.random().toString(36).slice(2, 5)}`,
            gameMinutes: worldTime.totalGameMinutes,
            timestamp: nowIso,
            summary: input.cause,
            triggerEventId: input.triggerEventId,
            statusAfter: nextStatus,
          },
        ].slice(-LIVING_WORLD_BOUNDS.MAX_GROUP_HISTORY),
        updatedAtGameMinutes: worldTime.totalGameMinutes,
      };
      store.groupsById[input.groupId] = updated;
      store.provenance = appendBoundedProvenance(store.provenance, {
        provenanceId: `prov_grp_${worldTime.totalGameMinutes}_${input.groupId.slice(-4)}`,
        targetType: 'social_group',
        targetId: input.groupId,
        fieldOrAspect: 'group_evolution',
        previousValue: prevSnap,
        newValue: `res=${nextRes},inf=${nextInf},st=${nextStatus}`,
        cause: input.cause,
        triggerEventId: input.triggerEventId,
        involvedEntityIds: g.memberNpcIds,
        scope: 'personal',
        gameMinutes: worldTime.totalGameMinutes,
        timestamp: nowIso,
        reversible: true,
        changeOrigin: 'player_action',
      });
      await this.savePersonalStoreUnlocked(store, nowMs);
      return { ok: true, data: updated };
    });
  }

  /**
   * Tiến hóa mục tiêu / kỹ năng NPC có nguyên nhân cụ thể và ghi log vào Thế Giới Sống (§6).
   */
  async triggerNpcEvolutionWithCause(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    npcId: string;
    kind: 'goal_shift' | 'skill_growth' | 'habit_shift' | 'perspective_shift';
    cause: string;
    triggerEventId: string;
    goalTitle?: string;
    goalProgressDelta?: number;
    levelBoost?: number;
    habitNote?: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<void>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền đồng bộ tiến hóa NPC cho nhân vật khác.' };
    }
    const charId = input.character.identity.characterId;

    return this.runWithLock(`living:${charId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const res = await this.loadPersonalStoreUnlocked(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        nowMs
      );
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error };
      }

      const evo = await this.npcManager.applyLivingWorldEvolutionToNpc({
        npcId: input.npcId,
        kind: input.kind,
        cause: input.cause,
        goalTitle: input.goalTitle,
        goalProgressDelta: input.goalProgressDelta,
        levelBoost: input.levelBoost,
        habitNote: input.habitNote,
        gameMinutes: worldTime.totalGameMinutes,
      });
      if (!evo.ok) {
        return { ok: false, error: `Không tìm thấy NPC "${input.npcId}".` };
      }

      const store = res.data;
      store.npcEvolutionHistory = appendBoundedNpcEvolution(store.npcEvolutionHistory, {
        evolutionId: `npcevo_${worldTime.totalGameMinutes}_${Math.random().toString(36).slice(2, 5)}`,
        npcId: input.npcId,
        npcName: evo.npcName || input.npcId,
        kind: input.kind,
        previousState: evo.previousState || '',
        newState: evo.newState || '',
        cause: input.cause,
        triggerEventId: input.triggerEventId,
        gameMinutes: worldTime.totalGameMinutes,
        timestamp: nowIso,
      });
      store.provenance = appendBoundedProvenance(store.provenance, {
        provenanceId: `prov_npc_${worldTime.totalGameMinutes}_${input.npcId.slice(-4)}`,
        targetType: 'npc_evolution',
        targetId: input.npcId,
        fieldOrAspect: input.kind,
        previousValue: evo.previousState || '',
        newValue: evo.newState || '',
        cause: input.cause,
        triggerEventId: input.triggerEventId,
        involvedEntityIds: [input.npcId],
        scope: 'personal',
        gameMinutes: worldTime.totalGameMinutes,
        timestamp: nowIso,
        reversible: true,
        changeOrigin: 'npc_autonomous',
      });

      await this.savePersonalStoreUnlocked(store, nowMs);
      return { ok: true };
    });
  }

  /**
   * Khởi tạo tin đồn có nguồn gốc cụ thể (CHỐNG toàn tri) & lan truyền từng bước qua simulate/propagate (§9).
   */
  async seedRumor(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    infoId: string;
    content: string;
    originalFact: string;
    sourceEventId: string;
    originEntityId: string;
    originEntityName: string;
    truthStatus: LivingRumorRecord['truthStatus'];
    credibility: number;
    prominence: number;
    initialKnownByNpcIds: string[];
    locationId: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<LivingRumorRecord>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền ghi tin đồn vào thế giới của nhân vật khác.' };
    }
    const charId = input.character.identity.characterId;

    return this.runWithLock(`living:${charId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const res = await this.loadPersonalStoreUnlocked(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        nowMs
      );
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error };
      }

      const store = res.data;
      const rumor: LivingRumorRecord = {
        infoId: input.infoId,
        content: input.content,
        originalFact: input.originalFact,
        sourceEventId: input.sourceEventId,
        originEntityId: input.originEntityId,
        originEntityName: input.originEntityName,
        truthStatus: input.truthStatus,
        verificationState: input.truthStatus === 'true' && input.credibility >= 75 ? 'verified' : 'unverified',
        credibility: clampScore(input.credibility, 0, 100),
        prominence: clampScore(input.prominence, 1, 100),
        knownByNpcIds: [...input.initialKnownByNpcIds],
        believedByNpcIds: [...input.initialKnownByNpcIds],
        doubtedByNpcIds: [],
        relayedByNpcIds: [],
        lastRelayedAtGameMinutes: worldTime.totalGameMinutes - 100, // sẵn sàng truyền 1 hop ở nhịp kế
        createdAtGameMinutes: worldTime.totalGameMinutes,
        locationId: input.locationId,
        visibilityScope: 'personal',
      };
      store.rumorsById[rumor.infoId] = rumor;
      await this.savePersonalStoreUnlocked(store, nowMs);
      return { ok: true, data: rumor };
    });
  }

  /**
   * Cập nhật Danh tiếng theo phạm vi tách bạch + Danh sách nhân chứng (§8).
   */
  async applyScopedReputationDelta(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    scope: ReputationScopeKey;
    delta: number;
    sourceEventId: string;
    reason: string;
    witnessedByNpcIds: string[];
    nowMs?: number;
  }): Promise<StorageOperationResult<number>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền sửa đổi danh tiếng của nhân vật khác.' };
    }
    const charId = input.character.identity.characterId;

    return this.runWithLock(`living:${charId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const res = await this.loadPersonalStoreUnlocked(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        nowMs
      );
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error };
      }

      const store = res.data;
      const prev = store.reputation.scopes[input.scope] ?? 0;
      const next = clampScore(prev + input.delta, -100, 100);
      store.reputation.scopes[input.scope] = next;
      for (const npcId of input.witnessedByNpcIds) {
        store.reputation.byNpcId[npcId] = clampScore(
          (store.reputation.byNpcId[npcId] ?? 0) + Math.round(input.delta * 0.6),
          -100,
          100
        );
      }
      store.reputation.history.push({
        entryId: `rep_${worldTime.totalGameMinutes}_${Math.random().toString(36).slice(2, 5)}`,
        scope: input.scope,
        delta: input.delta,
        sourceEventId: input.sourceEventId,
        reason: input.reason,
        witnessedByNpcIds: [...input.witnessedByNpcIds],
        gameMinutes: worldTime.totalGameMinutes,
        timestamp: nowIso,
      });
      store.reputation.history = store.reputation.history.slice(-60);
      store.provenance = appendBoundedProvenance(store.provenance, {
        provenanceId: `prov_rep_${worldTime.totalGameMinutes}_${input.scope}`,
        targetType: 'reputation',
        targetId: input.scope,
        fieldOrAspect: 'score',
        previousValue: String(prev),
        newValue: String(next),
        cause: input.reason,
        triggerEventId: input.sourceEventId,
        involvedEntityIds: [charId, ...input.witnessedByNpcIds],
        scope: 'personal',
        gameMinutes: worldTime.totalGameMinutes,
        timestamp: nowIso,
        reversible: true,
        changeOrigin: 'player_action',
      });
      await this.savePersonalStoreUnlocked(store, nowMs);
      return { ok: true, data: next };
    });
  }

  /**
   * Thực thi chuỗi sự kiện dài hạn với cơ chế phát hiện & chặn vòng lặp vô hạn (§11).
   */
  async executeEventChainStep(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    chainKey: string;
    steps: Array<{
      eventId: string;
      summary: string;
      locationId: string;
      impactSummary: string;
    }>;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ executedSteps: number; blockedReason?: string }>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền chạy chuỗi sự kiện cho nhân vật khác.' };
    }
    const charId = input.character.identity.characterId;

    return this.runWithLock(`living:${charId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const res = await this.loadPersonalStoreUnlocked(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        nowMs
      );
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error };
      }

      const store = res.data;
      const guard = checkEventChainCycle(store.executedEventChainKeys, input.chainKey);
      if (!guard.allowed) {
        return { ok: true, data: { executedSteps: 0, blockedReason: guard.reason } };
      }

      store.executedEventChainKeys.push(input.chainKey);
      if (store.executedEventChainKeys.length > LIVING_WORLD_BOUNDS.MAX_EXECUTED_CHAIN_KEYS) {
        store.executedEventChainKeys = store.executedEventChainKeys.slice(
          -LIVING_WORLD_BOUNDS.MAX_EXECUTED_CHAIN_KEYS
        );
      }

      const cappedSteps = input.steps.slice(0, 6);
      for (let i = 0; i < cappedSteps.length; i++) {
        const s = cappedSteps[i];
        store.chronicle = appendBoundedChronicle(store.chronicle, {
          chronicleId: `chr_chain_${worldTime.totalGameMinutes}_${i}`,
          scope: 'world',
          eventId: s.eventId,
          gameMinutes: worldTime.totalGameMinutes + i,
          timestamp: nowIso,
          locationId: s.locationId,
          involvedEntityIds: [charId],
          summary: s.summary,
          impactSummary: s.impactSummary,
          verificationState: 'verified',
          visibilityScope: 'public',
        });
      }
      store.provenance = appendBoundedProvenance(store.provenance, {
        provenanceId: `prov_chain_${worldTime.totalGameMinutes}`,
        targetType: 'event_chain',
        targetId: input.chainKey,
        fieldOrAspect: 'chain_execution',
        previousValue: 'pending',
        newValue: `executed_${cappedSteps.length}_steps`,
        cause: `Thực thi chuỗi sự kiện dài hạn "${input.chainKey}"`,
        triggerEventId: cappedSteps[0]?.eventId ?? input.chainKey,
        involvedEntityIds: [charId],
        scope: 'personal',
        gameMinutes: worldTime.totalGameMinutes,
        timestamp: nowIso,
        reversible: false,
        changeOrigin: 'simulation',
      });

      await this.savePersonalStoreUnlocked(store, nowMs);
      return { ok: true, data: { executedSteps: cappedSteps.length } };
    });
  }

  /**
   * Cập nhật Thế Giới Chung với kiểm tra phiên bản (Optimistic Locking) & phân tách quyền (§14, §18, §19).
   */
  async updateSharedWorldWithOptimisticLock(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    expectedVersion: number;
    locationId: string;
    reason: string;
    newActivity?: LocationActivityLevel;
    nowMs?: number;
  }): Promise<StorageOperationResult<SharedLivingWorldStore>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return {
        ok: false,
        error: 'Từ chối cập nhật Thế Giới Chung bằng danh nghĩa nhân vật không thuộc quyền sở hữu.',
      };
    }

    return this.runWithLock('living_shared', async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const shared = await this.loadSharedLivingWorldStore(nowMs);

      if (shared.version !== input.expectedVersion) {
        return {
          ok: false,
          error: `Xung đột phiên bản Thế Giới Chung (dự kiến v${input.expectedVersion}, thực tế v${shared.version}). Đã từ chối ghi đè dữ liệu.`,
        };
      }

      const loc = shared.locationsById[input.locationId];
      if (!loc) {
        return { ok: false, error: `Không tìm thấy địa điểm "${input.locationId}" trong Thế Giới Chung.` };
      }

      const chg = recordLocationChange({
        location: loc,
        newActivity: input.newActivity ?? 'bustling',
        triggerEventId: 'shared_world_action',
        reason: input.reason,
        gameMinutes: worldTime.totalGameMinutes,
        nowIso,
        visibilityScope: 'shared',
        changeOrigin: 'player_action',
        provenanceList: shared.provenance,
        involvedEntityIds: [input.character.identity.characterId],
      });
      shared.locationsById[input.locationId] = chg.location;
      shared.provenance = chg.provenance;
      shared.chronicle = appendBoundedChronicle(shared.chronicle, {
        chronicleId: `schr_opt_${worldTime.totalGameMinutes}`,
        scope: 'shared',
        eventId: 'shared_world_action',
        gameMinutes: worldTime.totalGameMinutes,
        timestamp: nowIso,
        locationId: input.locationId,
        involvedEntityIds: [input.character.identity.characterId],
        summary: input.reason,
        impactSummary: `Cập nhật Thế Giới Chung thành công (v${shared.version + 1}).`,
        verificationState: 'verified',
        visibilityScope: 'public',
      });
      shared.version += 1;
      shared.updatedAt = nowIso;

      const saveRes = await this.storageAdapter.setItem(
        SHARED_LIVING_WORLD_KEY,
        JSON.stringify(shared)
      );
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }
      this.sharedCache = shared;
      return { ok: true, data: shared };
    });
  }

  /**
   * Tạo Bản Tin Thế Giới (có tùy chọn gọi Gemini hoặc chạy offline fallback ngay lập tức khi AI lỗi/503/429).
   */
  async generateWorldNewsDigest(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    allowAICall: boolean;
    nowMs?: number;
  }): Promise<StorageOperationResult<WorldNewsItem>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền tạo bản tin cho nhân vật khác.' };
    }
    const charId = input.character.identity.characterId;

    return this.runWithLock(`living:${charId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const res = await this.loadPersonalStoreUnlocked(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        nowMs
      );
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error };
      }
      const store = res.data;
      const digest = await this.narrator.narrateWorldDigest({
        playerId: input.actorPlayerId,
        environment: store.environment,
        institutional: store.institutional,
        recentChronicle: store.chronicle,
        allowAICall: input.allowAICall,
      });

      const newsItem: WorldNewsItem = {
        newsId: `news_${worldTime.totalGameMinutes}_${Math.random().toString(36).slice(2, 5)}`,
        title: digest.headline,
        body: digest.summary,
        aiNarration: digest.usedAI ? digest.summary : null,
        usedAI: digest.usedAI,
        scope: 'personal',
        category: 'chronicle',
        gameMinutes: worldTime.totalGameMinutes,
        timestamp: new Date(nowMs).toISOString(),
      };
      store.newsFeed = appendBoundedNews(store.newsFeed, newsItem);
      await this.savePersonalStoreUnlocked(store, nowMs);
      return { ok: true, data: newsItem };
    });
  }

  /**
   * Trả góc nhìn công khai & phân trang cho UI (tối ưu hiệu năng cho Android 2GB, tôn trọng phân tách dữ liệu §14, §17).
   */
  async getPublicLivingWorldView(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    chroniclePage?: number;
    chroniclePageSize?: number;
    provenancePage?: number;
    provenancePageSize?: number;
    chronicleScopeFilter?: 'all' | 'personal' | 'npc' | 'shared' | 'world';
    nowMs?: number;
  }): Promise<StorageOperationResult<PublicLivingWorldView>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return {
        ok: false,
        error: 'Từ chối đọc Thế Giới Cá Nhân của người chơi khác.',
      };
    }

    const nowMs = input.nowMs ?? Date.now();
    const res = await this.loadPersonalStoreUnlocked(
      input.actorPlayerId,
      input.character.identity.ownerPlayerId,
      input.character.identity.characterId,
      nowMs
    );
    if (!res.ok || !res.data) {
      return { ok: false, error: res.error };
    }

    const store = res.data;
    const shared = await this.loadSharedLivingWorldStore(nowMs);

    const chrFilter = input.chronicleScopeFilter ?? 'all';
    const filteredChronicle = [...store.chronicle]
      .reverse()
      .filter((c) => (chrFilter === 'all' ? true : c.scope === chrFilter));
    const chrPage = Math.max(1, input.chroniclePage ?? 1);
    const chrSize = Math.max(1, input.chroniclePageSize ?? 8);
    const chrStart = (chrPage - 1) * chrSize;
    const chroniclePage = filteredChronicle.slice(chrStart, chrStart + chrSize);

    const reversedProv = [...store.provenance].reverse();
    const provPage = Math.max(1, input.provenancePage ?? 1);
    const provSize = Math.max(1, input.provenancePageSize ?? 8);
    const provStart = (provPage - 1) * provSize;
    const provenancePage = reversedProv.slice(provStart, provStart + provSize);

    return {
      ok: true,
      data: {
        characterId: input.character.identity.characterId,
        characterName: input.character.identity.fullName,
        checkpoint: { ...store.checkpoint },
        environment: { ...store.environment },
        institutional: { ...store.institutional },
        locations: Object.values(store.locationsById),
        groups: Object.values(store.groupsById),
        reputation: store.reputation,
        visibleRumors: Object.values(store.rumorsById),
        npcEvolutionHistory: [...store.npcEvolutionHistory].reverse().slice(0, 12),
        chroniclePage,
        totalChronicleCount: filteredChronicle.length,
        provenancePage,
        totalProvenanceCount: reversedProv.length,
        newsFeed: [...store.newsFeed].reverse().slice(0, 10),
        personalLegacyNotes: [...store.personalLegacyNotes].reverse(),
        sharedHighlights: {
          version: shared.version,
          academyStatus: shared.institutional.academyStatus,
          recentChronicle: [...shared.chronicle].reverse().slice(0, 5),
          recentNews: [...shared.sharedNewsFeed].reverse().slice(0, 5),
        },
      },
    };
  }
}
