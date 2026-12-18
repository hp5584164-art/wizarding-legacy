import { GAME_CONFIG } from '../config/systemConfig';
import type { AIManager } from '../ai/aiManager';
import type { NPCManager } from '../npc/npcManager';
import type { ProgressionManager } from '../progression/progressionManager';
import type { RelationshipManager } from '../relationship/relationshipManager';
import type { DataManager } from '../storage/dataManager';
import type { StorageAdapter } from '../storage/storageAdapter';
import type { WizardCharacter } from '../types/character';
import type { NPCMemoryContainer, NPCStaticProfile } from '../types/npc';
import type { DirectionalRelationshipRecord } from '../types/relationship';
import {
  STORY_EVENT_SCHEMA_VERSION,
  type ConsequencePayload,
  type DecisionJournalRecord,
  type EventLifecycleState,
  type EventNotificationItem,
  type PendingConsequenceRecord,
  type PersonalStoryStore,
  type PublicDecisionJournalView,
  type PublicStoryWorkspaceSnapshot,
  type QuestTemplate,
  type RuntimeQuestRecord,
  type RuntimeStoryEvent,
  type SharedWorldStoryStore,
  type StoryArcSummary,
  type StoryEventTemplate,
} from '../types/storyEvent';
import type { StorageOperationResult } from '../types/worldEngine';
import type { WorldManager } from '../world/worldManager';
import { getLocationById } from '../world/worldCatalog';
import {
  evaluateQuestObjectivesCompleted,
  evaluateTriggerCondition,
  sanitizeDecisionAuditText,
  transitionEventState,
  type ConditionEvaluationContext,
} from './eventRules';
import { IntegrityTransactionGuard } from './integrityTransactionGuard';
import { QUEST_CATALOG, STORY_ARCS_CATALOG, STORY_EVENT_CATALOG } from './storyCatalog';
import { StoryNarrator } from './storyNarrator';

const SHARED_WORLD_STORY_KEY = 'wizarding_legacy_shared_world_story_v1';
const MAX_ACTIVE_PERSONAL_EVENTS = 6;
const COMMUNITY_TARGET_SCORE = 100;

function getPersonalStoryDomainKey(characterId: string): string {
  return `char_story_events_v1:${characterId}`;
}

function getFullScopedStorageKey(playerId: string, domainKey: string): string {
  return `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:${playerId}:${domainKey}`;
}

export interface EventEngineOptions {
  dataManager: DataManager;
  storageAdapter: StorageAdapter;
  aiManager: AIManager;
  worldManager: WorldManager;
  progressionManager: ProgressionManager;
  npcManager: NPCManager;
  relationshipManager: RelationshipManager;
  eventCatalog?: StoryEventTemplate[];
  questCatalog?: QuestTemplate[];
  storyArcsCatalog?: StoryArcSummary[];
}

export interface SubmitChoiceInput {
  actorPlayerId: string;
  character: WizardCharacter;
  eventId: string;
  choiceId: string;
  idempotencyKey?: string;
  nowMs?: number;
  /** Cố tình truyền để kiểm tra lớp bảo mật chặn payload hậu quả từ client */
  clientCustomConsequences?: unknown;
}

export interface SubmitChoiceResult {
  ok: boolean;
  error?: string;
  duplicateIdempotent?: boolean;
  decision?: DecisionJournalRecord;
  eventAfter?: RuntimeStoryEvent;
  immediateOutcomes: string[];
  scheduledPendingCount: number;
}

export class EventEngine {
  private readonly dataManager: DataManager;
  private readonly storageAdapter: StorageAdapter;
  private readonly worldManager: WorldManager;
  private readonly progressionManager: ProgressionManager;
  private readonly npcManager: NPCManager;
  private readonly relationshipManager: RelationshipManager;
  private readonly narrator: StoryNarrator;
  private readonly txGuard: IntegrityTransactionGuard;

  private readonly eventTemplates: StoryEventTemplate[];
  private readonly questTemplates: QuestTemplate[];
  private readonly arcTemplates: StoryArcSummary[];

  private readonly locks = new Map<string, Promise<unknown>>();
  private sharedCache: SharedWorldStoryStore | null = null;
  private recoveryNotice: string | null = null;
  private onChoiceSubmittedCallback:
    | ((payload: {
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
        nowMs: number;
      }) => Promise<void>)
    | null = null;

  constructor(options: EventEngineOptions) {
    this.dataManager = options.dataManager;
    this.storageAdapter = options.storageAdapter;
    this.worldManager = options.worldManager;
    this.progressionManager = options.progressionManager;
    this.npcManager = options.npcManager;
    this.relationshipManager = options.relationshipManager;
    this.narrator = new StoryNarrator(options.aiManager);
    this.txGuard = new IntegrityTransactionGuard(options.storageAdapter);

    this.eventTemplates = options.eventCatalog ?? STORY_EVENT_CATALOG;
    this.questTemplates = options.questCatalog ?? QUEST_CATALOG;
    this.arcTemplates = options.storyArcsCatalog ?? STORY_ARCS_CATALOG;
  }

  setOnChoiceSubmittedCallback(
    cb: (payload: {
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
      nowMs: number;
    }) => Promise<void>
  ): void {
    this.onChoiceSubmittedCallback = cb;
  }

  getRecoveryNotice(): string | null {
    return this.recoveryNotice;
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

  private createEmptyPersonalStore(
    characterId: string,
    ownerPlayerId: string,
    gameMinutes: number
  ): PersonalStoryStore {
    const storyArcsById: Record<string, StoryArcSummary> = {};
    for (const arc of this.arcTemplates) {
      storyArcsById[arc.arcId] = {
        ...arc,
        discoveredNodes: [],
      };
    }

    const questsById: Record<string, RuntimeQuestRecord> = {};
    for (const qt of this.questTemplates) {
      questsById[qt.questId] = {
        questId: qt.questId,
        category: qt.category,
        title: qt.title,
        description: qt.description,
        giverNpcId: qt.giverNpcId,
        status: 'locked',
        completedObjectiveIds: [],
        objectives: qt.objectives.map((o) => ({ ...o })),
        startedAtGameMinutes: null,
        deadlineGameMinutes: null,
        resolvedAtGameMinutes: null,
        resolutionWay: null,
        rewardSummary: qt.rewardSummary,
        failureConsequenceSummary: qt.failureConsequenceSummary,
        progressHistory: [],
      };
    }

    return {
      schemaVersion: STORY_EVENT_SCHEMA_VERSION,
      characterId,
      ownerPlayerId,
      lastEvaluatedGameMinutes: gameMinutes,
      reputation: 0,
      inventoryItems: [],
      playerFlags: {},
      personalWorldFlags: {},
      locationStatusOverrides: {},
      eventsById: {},
      scheduledEventTriggers: [],
      questsById,
      pendingConsequences: [],
      decisionJournal: [],
      storyArcsById,
      notifications: [],
      processedIdempotencyKeys: [],
      auditLog: [],
      updatedAt: new Date().toISOString(),
    };
  }

  private sanitizePersonalStore(
    raw: Partial<PersonalStoryStore>,
    characterId: string,
    ownerPlayerId: string,
    gameMinutes: number
  ): PersonalStoryStore {
    const base = this.createEmptyPersonalStore(characterId, ownerPlayerId, gameMinutes);
    return {
      ...base,
      lastEvaluatedGameMinutes:
        typeof raw.lastEvaluatedGameMinutes === 'number'
          ? raw.lastEvaluatedGameMinutes
          : gameMinutes,
      reputation: typeof raw.reputation === 'number' ? raw.reputation : 0,
      inventoryItems: Array.isArray(raw.inventoryItems) ? raw.inventoryItems : [],
      playerFlags: raw.playerFlags && typeof raw.playerFlags === 'object' ? raw.playerFlags : {},
      personalWorldFlags:
        raw.personalWorldFlags && typeof raw.personalWorldFlags === 'object'
          ? raw.personalWorldFlags
          : {},
      locationStatusOverrides:
        raw.locationStatusOverrides && typeof raw.locationStatusOverrides === 'object'
          ? raw.locationStatusOverrides
          : {},
      eventsById: raw.eventsById && typeof raw.eventsById === 'object' ? raw.eventsById : {},
      scheduledEventTriggers: Array.isArray(raw.scheduledEventTriggers)
        ? raw.scheduledEventTriggers
        : [],
      questsById: {
        ...base.questsById,
        ...(raw.questsById && typeof raw.questsById === 'object' ? raw.questsById : {}),
      },
      pendingConsequences: Array.isArray(raw.pendingConsequences) ? raw.pendingConsequences : [],
      decisionJournal: Array.isArray(raw.decisionJournal) ? raw.decisionJournal : [],
      storyArcsById: {
        ...base.storyArcsById,
        ...(raw.storyArcsById && typeof raw.storyArcsById === 'object' ? raw.storyArcsById : {}),
      },
      notifications: Array.isArray(raw.notifications) ? raw.notifications.slice(-30) : [],
      processedIdempotencyKeys: Array.isArray(raw.processedIdempotencyKeys)
        ? raw.processedIdempotencyKeys.slice(-120)
        : [],
      auditLog: Array.isArray(raw.auditLog) ? raw.auditLog.slice(-80) : [],
      updatedAt: raw.updatedAt ?? new Date().toISOString(),
    };
  }

  async loadPersonalStoryStore(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string,
    currentGameMinutes: number = 0
  ): Promise<StorageOperationResult<PersonalStoryStore>> {
    if (!actorPlayerId || actorPlayerId !== targetOwnerId) {
      return {
        ok: false,
        error: 'Từ chối truy cập dữ liệu cốt truyện & lựa chọn riêng tư của người chơi khác.',
      };
    }

    const res = await this.dataManager.loadScopedData<PersonalStoryStore>(
      actorPlayerId,
      targetOwnerId,
      getPersonalStoryDomainKey(characterId)
    );

    if (res.ok && res.data && typeof res.data === 'object') {
      return {
        ok: true,
        data: this.sanitizePersonalStore(res.data, characterId, targetOwnerId, currentGameMinutes),
      };
    }

    if (!res.ok && res.error) {
      this.recoveryNotice = `Dữ liệu sự kiện của nhân vật gặp lỗi định dạng và đã được khôi phục an toàn (${res.error}).`;
    }

    const fresh = this.createEmptyPersonalStore(characterId, targetOwnerId, currentGameMinutes);
    await this.savePersonalStoryStore(fresh);
    return { ok: true, data: fresh };
  }

  private async savePersonalStoryStore(store: PersonalStoryStore): Promise<StorageOperationResult<void>> {
    store.updatedAt = new Date().toISOString();
    return this.dataManager.saveScopedData(
      store.ownerPlayerId,
      store.ownerPlayerId,
      getPersonalStoryDomainKey(store.characterId),
      store
    );
  }

  async savePersonalStoryStoreDirect(
    store: PersonalStoryStore
  ): Promise<StorageOperationResult<void>> {
    return this.savePersonalStoryStore(store);
  }

  async loadSharedWorldStore(gameMinutes: number = 0): Promise<SharedWorldStoryStore> {
    if (this.sharedCache) {
      return this.sharedCache;
    }

    const res = await this.storageAdapter.getItem(SHARED_WORLD_STORY_KEY);
    if (res.ok && res.data) {
      try {
        const parsed = JSON.parse(res.data) as Partial<SharedWorldStoryStore>;
        if (parsed && typeof parsed === 'object' && parsed.communityEventsById) {
          this.sharedCache = {
            schemaVersion: parsed.schemaVersion ?? STORY_EVENT_SCHEMA_VERSION,
            version: typeof parsed.version === 'number' ? parsed.version : 1,
            sharedFlags: parsed.sharedFlags ?? {},
            sharedLocationStatus: parsed.sharedLocationStatus ?? {},
            communityEventsById: parsed.communityEventsById,
            communityProgressByEventId: parsed.communityProgressByEventId ?? {},
            processedIdempotencyKeys: Array.isArray(parsed.processedIdempotencyKeys)
              ? parsed.processedIdempotencyKeys.slice(-150)
              : [],
            auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog.slice(-80) : [],
            updatedAt: parsed.updatedAt ?? new Date().toISOString(),
          };
          return this.sharedCache;
        }
      } catch {
        this.recoveryNotice = 'Dữ liệu sự kiện thế giới chung bị lỗi định dạng và đã khôi phục mặc định.';
      }
    }

    const fresh: SharedWorldStoryStore = {
      schemaVersion: STORY_EVENT_SCHEMA_VERSION,
      version: 1,
      sharedFlags: { academy_term: 'Mùa Thu Năm Học Mới' },
      sharedLocationStatus: {},
      communityEventsById: {},
      communityProgressByEventId: {
        evt_world_community_starfall: {
          totalScore: 0,
          targetScore: COMMUNITY_TARGET_SCORE,
          resolvedOutcome: null,
          contributions: [],
        },
      },
      processedIdempotencyKeys: [],
      auditLog: [],
      updatedAt: new Date(Date.now() + gameMinutes).toISOString(),
    };
    this.sharedCache = fresh;
    await this.storageAdapter.setItem(SHARED_WORLD_STORY_KEY, JSON.stringify(fresh));
    return fresh;
  }

  private createRuntimeEventFromTemplate(
    tpl: StoryEventTemplate,
    gameMinutes: number,
    initialState: EventLifecycleState = 'AVAILABLE'
  ): RuntimeStoryEvent {
    const nowIso = new Date().toISOString();
    return {
      eventId: tpl.eventId,
      schemaVersion: tpl.schemaVersion,
      scope: tpl.scope,
      storyArcId: tpl.storyArcId,
      eventType: tpl.eventType,
      category: tpl.category,
      title: tpl.title,
      description: tpl.description,
      aiEnrichedDescription: null,
      aiEnrichedUsedAI: false,
      participants: [...tpl.participants],
      locationId: tpl.locationId,
      startGameMinutes: gameMinutes,
      expirationGameMinutes:
        tpl.durationGameMinutes !== null ? gameMinutes + tpl.durationGameMinutes : null,
      priority: tpl.priority,
      currentState: initialState,
      occurrences: 1,
      lastTriggeredGameMinutes: gameMinutes,
      cooldownUntilGameMinutes: gameMinutes + tpl.cooldownGameMinutes,
      chosenChoiceId: null,
      relatedQuestIds: [...tpl.relatedQuestIds],
      relatedNpcIds: [...tpl.relatedNpcIds],
      relatedRelationshipIds: [...tpl.relatedRelationshipIds],
      worldStateChanges: [],
      playerStateChanges: [],
      history: [
        {
          timestamp: nowIso,
          gameMinutes,
          fromState: null,
          toState: 'CREATED',
          reason: 'Khởi tạo sự kiện từ hệ thống điều kiện',
          actorId: 'event_engine',
        },
        {
          timestamp: nowIso,
          gameMinutes,
          fromState: 'CREATED',
          toState: initialState,
          reason:
            initialState === 'AVAILABLE'
              ? 'Đủ điều kiện mở khóa cho người chơi'
              : 'Đã lên lịch chờ tới mốc thời gian',
          actorId: 'event_engine',
        },
      ],
    };
  }

  private pushNotification(
    store: PersonalStoryStore,
    item: Omit<EventNotificationItem, 'notificationId' | 'createdAt' | 'read'>
  ): void {
    // Chống thông báo trùng lặp gần nhau
    const duplicate = store.notifications.some(
      (n) => n.kind === item.kind && n.eventId === item.eventId && n.title === item.title
    );
    if (duplicate) return;

    store.notifications.push({
      ...item,
      notificationId: `notif_${item.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      read: false,
    });
    if (store.notifications.length > 25) {
      store.notifications = store.notifications.slice(-25);
    }
  }

  private async buildConditionContext(
    actorPlayerId: string,
    character: WizardCharacter,
    personalStore: PersonalStoryStore,
    sharedStore: SharedWorldStoryStore,
    nowMs: number
  ): Promise<ConditionEvaluationContext> {
    const runtime = await this.worldManager.ensureRuntimeLoaded(nowMs);
    const worldTime = await this.worldManager.getWorldTime(nowMs);
    const worldStateRes = await this.worldManager.loadCharacterWorldState(
      actorPlayerId,
      character.identity.ownerPlayerId,
      character.identity.characterId
    );
    const playerLocationId =
      worldStateRes.ok && worldStateRes.data
        ? worldStateRes.data.currentLocationId
        : 'loc_acad_courtyard';

    const progRes = await this.progressionManager.loadProgression(
      actorPlayerId,
      character.identity.ownerPlayerId,
      character.identity.characterId
    );
    const progression = progRes.ok ? (progRes.data ?? null) : null;

    const relRes = await this.relationshipManager.loadCharacterRelationshipStore(
      actorPlayerId,
      character.identity.ownerPlayerId,
      character.identity.characterId,
      worldTime.totalGameMinutes
    );
    const relationshipsByNpcId: Record<string, DirectionalRelationshipRecord> = {};
    if (relRes.ok && relRes.data) {
      for (const rec of Object.values(relRes.data.relationshipsByKey)) {
        if (rec.sourceKind === 'npc' && rec.targetEntityId === character.identity.characterId) {
          relationshipsByNpcId[rec.sourceEntityId] = rec;
        }
      }
    }

    const npcMemoryById: Record<string, NPCMemoryContainer | undefined> = {};
    for (const npcId of Object.keys(relationshipsByNpcId)) {
      npcMemoryById[npcId] = await this.npcManager.loadNpcMemory(npcId, nowMs);
    }

    const env = await this.worldManager.getLocationEnvironment(playerLocationId, nowMs);
    const loc = getLocationById(playerLocationId);
    const regionWeatherById: Record<string, import('../types/worldMap').WeatherType> = {};
    if (loc && env) {
      regionWeatherById[loc.regionId] = env.weather;
    }

    return {
      worldTime,
      playerLocationId,
      regionWeatherById: {
        ...regionWeatherById,
        ...runtime.weatherOverridesByRegion,
      },
      progression,
      personalStore,
      sharedStore,
      relationshipsByNpcId,
      npcMemoryById,
    };
  }

  /**
   * Đánh giá sự kiện động, offline catch-up, hết hạn, NPC tự chủ khi vắng mặt và hậu quả trì hoãn (§2, §8, §11, §14).
   * Tốn 0 lượt gọi AI!
   */
  async evaluateEventsAndCatchUp(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    nowMs?: number;
  }): Promise<
    StorageOperationResult<{
      newlyTriggeredEventIds: string[];
      expiredEventIds: string[];
      manifestedConsequenceIds: string[];
      unlockedQuestIds: string[];
    }>
  > {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return {
        ok: false,
        error: 'Từ chối đồng bộ sự kiện cho nhân vật của người chơi khác.',
      };
    }

    const charId = input.character.identity.characterId;
    return this.runWithLock(`story:${charId}`, () =>
      this.evaluateEventsAndCatchUpUnlocked(input)
    );
  }

  private async evaluateEventsAndCatchUpUnlocked(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    nowMs?: number;
  }): Promise<
    StorageOperationResult<{
      newlyTriggeredEventIds: string[];
      expiredEventIds: string[];
      manifestedConsequenceIds: string[];
      unlockedQuestIds: string[];
    }>
  > {
    const charId = input.character.identity.characterId;
    const nowMs = input.nowMs ?? Date.now();
    const worldTime = await this.worldManager.getWorldTime(nowMs);
    const gameMinutes = worldTime.totalGameMinutes;

    const personalRes = await this.loadPersonalStoryStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        gameMinutes
      );
      if (!personalRes.ok || !personalRes.data) {
        return { ok: false, error: personalRes.error };
      }

      const store = personalRes.data;
      const sharedStore = await this.loadSharedWorldStore(gameMinutes);
      const npcProfiles = await this.npcManager.listStaticProfiles();
      const npcById = new Map(npcProfiles.map((n) => [n.npcId, n]));

      const newlyTriggeredEventIds: string[] = [];
      const expiredEventIds: string[] = [];
      const manifestedConsequenceIds: string[] = [];
      const unlockedQuestIds: string[] = [];
      let dirtyPersonal = false;
      let dirtyShared = false;

      // 1. Kích hoạt các sự kiện đã lên lịch (SCHEDULED -> AVAILABLE)
      const remainingScheduled: PersonalStoryStore['scheduledEventTriggers'] = [];
      for (const sched of store.scheduledEventTriggers) {
        if (gameMinutes >= sched.triggerAtGameMinutes) {
          const tpl = this.eventTemplates.find((e) => e.eventId === sched.eventId);
          const existing = store.eventsById[sched.eventId];
          if (tpl && (!existing || existing.currentState === 'SCHEDULED')) {
            if (!existing) {
              store.eventsById[sched.eventId] = this.createRuntimeEventFromTemplate(
                tpl,
                gameMinutes,
                'AVAILABLE'
              );
            } else {
              const tr = transitionEventState(
                existing,
                'AVAILABLE',
                gameMinutes,
                sched.reason,
                'event_scheduler'
              );
              if (tr.ok) store.eventsById[sched.eventId] = tr.event;
            }
            newlyTriggeredEventIds.push(sched.eventId);
            dirtyPersonal = true;
          }
        } else {
          remainingScheduled.push(sched);
        }
      }
      store.scheduledEventTriggers = remainingScheduled;

      // 2. Offline catch-up: kiểm tra sự kiện hết hạn & NPC tự chủ giải quyết khi người chơi bỏ lỡ!
      for (const ev of Object.values(store.eventsById)) {
        if (
          (ev.currentState === 'AVAILABLE' || ev.currentState === 'ACTIVE') &&
          ev.expirationGameMinutes !== null &&
          gameMinutes > ev.expirationGameMinutes
        ) {
          const tr = transitionEventState(
            ev,
            'EXPIRED',
            ev.expirationGameMinutes,
            'Đã quá thời hạn tham gia sự kiện (bỏ lỡ / offline catch-up).',
            'world_clock'
          );
          if (tr.ok) {
            store.eventsById[ev.eventId] = tr.event;
            expiredEventIds.push(ev.eventId);
            dirtyPersonal = true;

            const tpl = this.eventTemplates.find((t) => t.eventId === ev.eventId);
            if (tpl?.onExpiredOutcome) {
              this.pushNotification(store, {
                kind: 'npc_autonomous',
                title: `Sự kiện đã qua: ${ev.title}`,
                detail:
                  tpl.onExpiredOutcome.autonomousNpcActionSummary || tpl.onExpiredOutcome.summary,
                eventId: ev.eventId,
                gameMinutes,
              });
              for (const cons of tpl.onExpiredOutcome.consequences) {
                await this.applySingleConsequence({
                  actorPlayerId: input.actorPlayerId,
                  character: input.character,
                  store,
                  sharedStore,
                  npcById,
                  eventId: ev.eventId,
                  locationId: ev.locationId,
                  gameMinutes: ev.expirationGameMinutes,
                  consequence: cons,
                  nowMs,
                });
              }
              if (tpl.onExpiredOutcome.unlockAlternativeEventId) {
                const altTpl = this.eventTemplates.find(
                  (t) => t.eventId === tpl.onExpiredOutcome?.unlockAlternativeEventId
                );
                if (altTpl && !store.eventsById[altTpl.eventId]) {
                  store.eventsById[altTpl.eventId] = this.createRuntimeEventFromTemplate(
                    altTpl,
                    gameMinutes,
                    'AVAILABLE'
                  );
                  newlyTriggeredEventIds.push(altTpl.eventId);
                }
              }
            }
          }
        } else if (
          (ev.currentState === 'AVAILABLE' || ev.currentState === 'ACTIVE') &&
          ev.expirationGameMinutes !== null &&
          ev.expirationGameMinutes - gameMinutes <= 360
        ) {
          this.pushNotification(store, {
            kind: 'expiring_soon',
            title: `Sắp hết hạn: ${ev.title}`,
            detail: 'Sự kiện này sẽ tự khép lại nếu bạn không phản hồi trong vài giờ game tới.',
            eventId: ev.eventId,
            gameMinutes,
          });
          dirtyPersonal = true;
        }
      }

      // 3. Quá hạn nhiệm vụ
      for (const quest of Object.values(store.questsById)) {
        if (
          quest.status === 'active' &&
          quest.deadlineGameMinutes !== null &&
          gameMinutes > quest.deadlineGameMinutes
        ) {
          quest.status = 'missed';
          quest.resolvedAtGameMinutes = gameMinutes;
          quest.progressHistory.push({
            gameMinutes,
            timestamp: new Date(nowMs).toISOString(),
            note: 'Nhiệm vụ quá hạn vì chưa hoàn thành đúng thời gian.',
          });
          dirtyPersonal = true;
        }
      }

      // 4. Kích hoạt các hậu quả ngắn hạn / dài hạn / ẩn đã tới thời điểm (§8)
      const ctxBefore = await this.buildConditionContext(
        input.actorPlayerId,
        input.character,
        store,
        sharedStore,
        nowMs
      );

      for (const pending of store.pendingConsequences) {
        if (pending.status !== 'pending') continue;
        if (gameMinutes < pending.triggerAtGameMinutes) continue;
        if (
          pending.payload.activationCondition &&
          !evaluateTriggerCondition(pending.payload.activationCondition, ctxBefore)
        ) {
          continue;
        }

        const outcomeDesc = await this.applySingleConsequence({
          actorPlayerId: input.actorPlayerId,
          character: input.character,
          store,
          sharedStore,
          npcById,
          eventId: pending.sourceEventId,
          locationId:
            store.eventsById[pending.sourceEventId]?.locationId ?? ctxBefore.playerLocationId,
          gameMinutes,
          consequence: pending.payload,
          nowMs,
        });

        pending.status = 'manifested';
        pending.manifestedAtGameMinutes = gameMinutes;
        manifestedConsequenceIds.push(pending.pendingId);

        const dec = store.decisionJournal.find((d) => d.decisionId === pending.sourceDecisionId);
        if (dec) {
          dec.manifestedOutcomes.push(outcomeDesc || pending.payload.publicDescription);
          dec.pendingConsequenceIds = dec.pendingConsequenceIds.filter(
            (id) => id !== pending.pendingId
          );
        }

        this.pushNotification(store, {
          kind: 'consequence',
          title: 'Hậu quả từ lựa chọn trước đây đã xuất hiện',
          detail: pending.payload.publicDescription,
          eventId: pending.sourceEventId,
          gameMinutes,
        });
        dirtyPersonal = true;
      }

      // 5. Đánh giá kích hoạt sự kiện mới (tôn trọng giới hạn đồng thời, cooldown & chống lặp vô hạn!)
      const ctx = await this.buildConditionContext(
        input.actorPlayerId,
        input.character,
        store,
        sharedStore,
        nowMs
      );

      let activePersonalCount = Object.values(store.eventsById).filter(
        (e) => e.currentState === 'AVAILABLE' || e.currentState === 'ACTIVE'
      ).length;

      const sortedTemplates = [...this.eventTemplates].sort((a, b) => b.priority - a.priority);
      for (const tpl of sortedTemplates) {
        if (tpl.scope === 'shared_world') {
          const existingShared = sharedStore.communityEventsById[tpl.eventId];
          if (!existingShared && evaluateTriggerCondition(tpl.triggerCondition, ctx)) {
            sharedStore.communityEventsById[tpl.eventId] = this.createRuntimeEventFromTemplate(
              tpl,
              gameMinutes,
              'AVAILABLE'
            );
            sharedStore.version += 1;
            dirtyShared = true;
            this.pushNotification(store, {
              kind: 'shared_world',
              title: `Sự kiện Thế giới Chung: ${tpl.title}`,
              detail: tpl.description,
              eventId: tpl.eventId,
              gameMinutes,
            });
            dirtyPersonal = true;
          }
          continue;
        }

        const existing = store.eventsById[tpl.eventId];
        if (existing) {
          // Chống trùng lặp & cooldown & maxOccurrences
          if (existing.currentState === 'AVAILABLE' || existing.currentState === 'ACTIVE') {
            continue;
          }
          if (existing.occurrences >= tpl.maxOccurrences) {
            continue;
          }
          if (gameMinutes < existing.cooldownUntilGameMinutes) {
            continue;
          }
        } else if (activePersonalCount >= MAX_ACTIVE_PERSONAL_EVENTS) {
          continue;
        }

        if (evaluateTriggerCondition(tpl.triggerCondition, ctx)) {
          if (!existing) {
            store.eventsById[tpl.eventId] = this.createRuntimeEventFromTemplate(
              tpl,
              gameMinutes,
              'AVAILABLE'
            );
          } else {
            const nextOcc = existing.occurrences + 1;
            store.eventsById[tpl.eventId] = {
              ...this.createRuntimeEventFromTemplate(tpl, gameMinutes, 'AVAILABLE'),
              occurrences: nextOcc,
              history: [
                ...existing.history,
                {
                  timestamp: new Date(nowMs).toISOString(),
                  gameMinutes,
                  fromState: existing.currentState,
                  toState: 'AVAILABLE' as const,
                  reason: `Tái kích hoạt hợp lệ sau cooldown (lần ${nextOcc})`,
                  actorId: 'event_engine',
                },
              ].slice(-30),
            };
          }

          activePersonalCount += 1;
          newlyTriggeredEventIds.push(tpl.eventId);
          this.updateArcDiscovery(store, tpl.storyArcId, tpl.eventId, null);
          this.pushNotification(store, {
            kind: 'new_event',
            title: `Sự kiện mới: ${tpl.title}`,
            detail: tpl.description,
            eventId: tpl.eventId,
            gameMinutes,
          });
          dirtyPersonal = true;
        }
      }

      // 6. Kiểm tra mở khóa nhiệm vụ dựa trên điều kiện mới nhất
      const ctxAfter = await this.buildConditionContext(
        input.actorPlayerId,
        input.character,
        store,
        sharedStore,
        nowMs
      );
      for (const qt of this.questTemplates) {
        const runtimeQ = store.questsById[qt.questId];
        if (!runtimeQ || runtimeQ.status !== 'locked') continue;
        if (qt.unlockCondition && evaluateTriggerCondition(qt.unlockCondition, ctxAfter)) {
          runtimeQ.status = qt.autoActivateOnUnlock ? 'active' : 'available';
          runtimeQ.startedAtGameMinutes = gameMinutes;
          runtimeQ.deadlineGameMinutes =
            qt.deadlineDurationGameMinutes !== null
              ? gameMinutes + qt.deadlineDurationGameMinutes
              : null;
          runtimeQ.progressHistory.push({
            gameMinutes,
            timestamp: new Date(nowMs).toISOString(),
            note: 'Nhiệm vụ được mở khóa theo tiến trình thế giới.',
          });
          unlockedQuestIds.push(qt.questId);
          dirtyPersonal = true;
        }
      }

      store.lastEvaluatedGameMinutes = gameMinutes;

      if (dirtyShared) {
        sharedStore.updatedAt = new Date(nowMs).toISOString();
        await this.storageAdapter.setItem(SHARED_WORLD_STORY_KEY, JSON.stringify(sharedStore));
        this.sharedCache = sharedStore;
      }

      if (dirtyPersonal) {
        const saveRes = await this.savePersonalStoryStore(store);
        if (!saveRes.ok) {
          return { ok: false, error: saveRes.error };
        }
      }

      return {
        ok: true,
        data: {
          newlyTriggeredEventIds,
          expiredEventIds,
          manifestedConsequenceIds,
          unlockedQuestIds,
        },
      };
  }

  /**
   * Thực thi một lựa chọn phân nhánh với Transaction + Rollback + Idempotency + Validation (§7, §8, §10, §18).
   */
  async submitEventChoice(input: SubmitChoiceInput): Promise<SubmitChoiceResult> {
    const charId = input.character.identity.characterId;
    const tpl = this.eventTemplates.find((e) => e.eventId === input.eventId);

    const runCore = async (): Promise<SubmitChoiceResult> => {
      const nowMs = input.nowMs ?? Date.now();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const gameMinutes = worldTime.totalGameMinutes;

      const personalRes = await this.loadPersonalStoryStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        charId,
        gameMinutes
      );
      if (!personalRes.ok || !personalRes.data) {
        return {
          ok: false,
          error: personalRes.error || 'Không tải được dữ liệu cốt truyện.',
          immediateOutcomes: [],
          scheduledPendingCount: 0,
        };
      }

      const store = personalRes.data;
      const sharedStore = await this.loadSharedWorldStore(gameMinutes);
      const runtimeEvent =
        tpl?.scope === 'shared_world'
          ? sharedStore.communityEventsById[input.eventId]
          : store.eventsById[input.eventId];

      // 1. Xác thực chống giả mạo & Idempotency (§18)
      const val = this.txGuard.validateChoiceSubmission({
        actorPlayerId: input.actorPlayerId,
        characterOwnerId: input.character.identity.ownerPlayerId,
        template: tpl,
        runtimeEvent,
        requestedChoiceId: input.choiceId,
        idempotencyKey: input.idempotencyKey,
        personalStore: store,
        sharedStore,
        forbidClientCustomConsequences: input.clientCustomConsequences,
      });

      if (!val.ok) {
        return {
          ok: false,
          error: val.error,
          duplicateIdempotent: val.duplicateIdempotent,
          immediateOutcomes: [],
          scheduledPendingCount: 0,
        };
      }

      const choice = val.choice;
      const condCtx = await this.buildConditionContext(
        input.actorPlayerId,
        input.character,
        store,
        sharedStore,
        nowMs
      );

      if (choice.executionCondition && !evaluateTriggerCondition(choice.executionCondition, condCtx)) {
        return {
          ok: false,
          error: choice.executionBlockedReason || 'Nhân vật chưa đáp ứng điều kiện thực hiện lựa chọn này.',
          immediateOutcomes: [],
          scheduledPendingCount: 0,
        };
      }

      if (choice.requiredItemId && !store.inventoryItems.includes(choice.requiredItemId)) {
        return {
          ok: false,
          error: choice.executionBlockedReason || `Thiếu vật phẩm yêu cầu: ${choice.requiredItemId}.`,
          immediateOutcomes: [],
          scheduledPendingCount: 0,
        };
      }

      // Kiểm tra chống chọn lại ở sự kiện cá nhân đã xong
      if (tpl?.scope === 'personal' && runtimeEvent?.chosenChoiceId === choice.choiceId) {
        return {
          ok: false,
          error: 'Lựa chọn này đã được thực hiện cho sự kiện hiện tại.',
          immediateOutcomes: [],
          scheduledPendingCount: 0,
        };
      }

      const worldStateBefore: Record<string, string | number | boolean> = {
        ...store.personalWorldFlags,
        ...(tpl?.scope === 'shared_world' ? sharedStore.sharedFlags : {}),
        reputation: store.reputation,
      };

      // 2. Chuyển trạng thái qua State Machine nghiêm ngặt
      const targetState: EventLifecycleState =
        tpl?.scope === 'shared_world' ? 'ACTIVE' : choice.nextEventState;
      const tr = transitionEventState(
        runtimeEvent!,
        targetState,
        gameMinutes,
        `Người chơi chọn "${choice.label}"`,
        input.actorPlayerId
      );
      const nextEvent: RuntimeStoryEvent = tr.ok
        ? { ...tr.event, chosenChoiceId: choice.choiceId }
        : { ...runtimeEvent!, chosenChoiceId: choice.choiceId };

      if (tpl?.scope === 'shared_world') {
        sharedStore.communityEventsById[input.eventId] = nextEvent;
      } else {
        store.eventsById[input.eventId] = nextEvent;
      }

      const npcProfiles = await this.npcManager.listStaticProfiles();
      const npcById = new Map(npcProfiles.map((n) => [n.npcId, n]));
      const decisionId = `dec_${gameMinutes}_${Math.random().toString(36).slice(2, 6)}`;

      const immediateOutcomes: string[] = [];
      const pendingIds: string[] = [];
      let publicHintsCount = 0;

      // 3. Xử lý hậu quả tức thời vs hậu quả ngắn hạn / dài hạn / ẩn
      for (const cons of choice.consequences) {
        if (cons.delayGameMinutes && cons.delayGameMinutes > 0) {
          const pending: PendingConsequenceRecord = {
            pendingId: `pcons_${gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
            sourceEventId: input.eventId,
            sourceChoiceId: choice.choiceId,
            sourceDecisionId: decisionId,
            triggerAtGameMinutes: gameMinutes + cons.delayGameMinutes,
            payload: cons,
            status: 'pending',
            manifestedAtGameMinutes: null,
          };
          store.pendingConsequences.push(pending);
          pendingIds.push(pending.pendingId);
          if (!cons.hiddenUntilManifested) {
            publicHintsCount += 1;
          }
        } else {
          const desc = await this.applySingleConsequence({
            actorPlayerId: input.actorPlayerId,
            character: input.character,
            store,
            sharedStore,
            npcById,
            eventId: input.eventId,
            locationId: nextEvent.locationId,
            gameMinutes,
            consequence: cons,
            nowMs,
            eventRef: nextEvent,
          });
          immediateOutcomes.push(desc || cons.publicDescription);
        }
      }

      // 4. Lưu Decision Journal bất biến (§10)
      const worldStateAfter: Record<string, string | number | boolean> = {
        ...store.personalWorldFlags,
        ...(tpl?.scope === 'shared_world' ? sharedStore.sharedFlags : {}),
        reputation: store.reputation,
      };

      const decisionRecord: DecisionJournalRecord = {
        decisionId,
        playerId: input.actorPlayerId,
        characterId: charId,
        eventId: input.eventId,
        eventTitle: nextEvent.title,
        choiceId: choice.choiceId,
        choiceLabel: choice.label,
        choiceCategory: choice.category,
        gameMinutes,
        timestamp: new Date(nowMs).toISOString(),
        contextSummary: sanitizeDecisionAuditText(nextEvent.description),
        involvedNpcIds: [...nextEvent.participants],
        immediateOutcomes,
        manifestedOutcomes: [],
        pendingConsequenceIds: pendingIds,
        pendingPublicHintsCount: publicHintsCount,
        worldStateBefore,
        worldStateAfter,
      };
      store.decisionJournal.push(decisionRecord);

      // 5. Cập nhật Story Arc Graph (§9)
      this.updateArcDiscovery(
        store,
        nextEvent.storyArcId,
        nextEvent.eventId,
        choice.consequences.find((c) => c.storyEndingUnlocked)?.storyEndingUnlocked ?? null
      );

      // Mở nút tiếp theo ngay nếu nhánh yêu cầu chuyển tiếp trực tiếp
      if (choice.nextNodeEventId) {
        const nextTpl = this.eventTemplates.find((e) => e.eventId === choice.nextNodeEventId);
        if (
          nextTpl &&
          !store.eventsById[nextTpl.eventId] &&
          evaluateTriggerCondition(
            nextTpl.triggerCondition,
            await this.buildConditionContext(
              input.actorPlayerId,
              input.character,
              store,
              sharedStore,
              nowMs
            )
          )
        ) {
          store.eventsById[nextTpl.eventId] = this.createRuntimeEventFromTemplate(
            nextTpl,
            gameMinutes,
            'AVAILABLE'
          );
          this.updateArcDiscovery(store, nextTpl.storyArcId, nextTpl.eventId, null);
        }
      }

      if (input.idempotencyKey) {
        store.processedIdempotencyKeys.push(input.idempotencyKey);
        if (store.processedIdempotencyKeys.length > 120) {
          store.processedIdempotencyKeys = store.processedIdempotencyKeys.slice(-120);
        }
        if (tpl?.scope === 'shared_world') {
          sharedStore.processedIdempotencyKeys.push(input.idempotencyKey);
          if (sharedStore.processedIdempotencyKeys.length > 150) {
            sharedStore.processedIdempotencyKeys = sharedStore.processedIdempotencyKeys.slice(-150);
          }
        }
      }

      store.auditLog = this.txGuard.appendAuditEntry(store.auditLog, {
        gameMinutes,
        actorPlayerId: input.actorPlayerId,
        action: 'submit_story_choice',
        targetId: `${input.eventId}:${choice.choiceId}`,
        idempotencyKey: input.idempotencyKey,
        detail: `Thực hiện lựa chọn "${choice.label}" -> trạng thái ${nextEvent.currentState}`,
      });

      if (tpl?.scope === 'shared_world') {
        sharedStore.version += 1;
        sharedStore.auditLog = this.txGuard.appendAuditEntry(sharedStore.auditLog, {
          gameMinutes,
          actorPlayerId: input.actorPlayerId,
          action: 'shared_community_contribution',
          targetId: `${input.eventId}:${choice.choiceId}`,
          idempotencyKey: input.idempotencyKey,
          detail: `${input.character.identity.fullName} đóng góp vào ${nextEvent.title} (version ${sharedStore.version})`,
        });
      }

      // 6. Ghi nguyên tử với Rollback (§18)
      store.updatedAt = new Date(nowMs).toISOString();
      const personalKey = getFullScopedStorageKey(
        store.ownerPlayerId,
        getPersonalStoryDomainKey(store.characterId)
      );
      const writes = [{ key: personalKey, value: JSON.stringify(store) }];
      if (tpl?.scope === 'shared_world') {
        sharedStore.updatedAt = new Date(nowMs).toISOString();
        writes.push({ key: SHARED_WORLD_STORY_KEY, value: JSON.stringify(sharedStore) });
      }

      const txRes = await this.txGuard.executeAtomicWrites(writes);
      if (!txRes.ok) {
        return {
          ok: false,
          error: txRes.error,
          immediateOutcomes: [],
          scheduledPendingCount: 0,
        };
      }
      if (tpl?.scope === 'shared_world') {
        this.sharedCache = sharedStore;
      }

      // Đồng bộ lại điều kiện kích hoạt sự kiện/nhiệm vụ mới sau lựa chọn (đã giữ lock, 0 lượt AI)
      await this.evaluateEventsAndCatchUpUnlocked({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        nowMs,
      });

      if (this.onChoiceSubmittedCallback) {
        try {
          const totalRepDelta = choice.consequences
            .filter((c) => !c.delayGameMinutes)
            .reduce((sum, c) => sum + (c.reputationDelta ?? 0), 0);
          await this.onChoiceSubmittedCallback({
            actorPlayerId: input.actorPlayerId,
            character: input.character,
            eventId: input.eventId,
            choiceId: choice.choiceId,
            scope: tpl?.scope ?? 'personal',
            locationId: nextEvent.locationId,
            participants: nextEvent.participants,
            summary: immediateOutcomes.join(' ') || choice.label,
            reputationDelta: totalRepDelta,
            gameMinutes,
            nowMs,
          });
        } catch {
          // Cô lập lỗi đồng bộ Thế Giới Sống để không phá vỡ kết quả lựa chọn cốt truyện
        }
      }

      return {
        ok: true,
        decision: decisionRecord,
        eventAfter: nextEvent,
        immediateOutcomes,
        scheduledPendingCount: pendingIds.length,
      };
    };

    if (tpl?.scope === 'shared_world') {
      return this.runWithLock('shared_world_story', () =>
        this.runWithLock(`story:${charId}`, runCore)
      );
    }
    return this.runWithLock(`story:${charId}`, runCore);
  }

  private async applySingleConsequence(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    store: PersonalStoryStore;
    sharedStore: SharedWorldStoryStore;
    npcById: Map<string, NPCStaticProfile>;
    eventId: string;
    locationId: string;
    gameMinutes: number;
    consequence: ConsequencePayload;
    nowMs: number;
    eventRef?: RuntimeStoryEvent;
  }): Promise<string> {
    const c = input.consequence;

    if (typeof c.reputationDelta === 'number' && c.reputationDelta !== 0) {
      input.store.reputation = Math.max(-100, Math.min(100, input.store.reputation + c.reputationDelta));
      input.store.playerFlags.reputation = input.store.reputation;
    }

    if (c.grantItems) {
      for (const item of c.grantItems) {
        if (!input.store.inventoryItems.includes(item)) {
          input.store.inventoryItems.push(item);
        }
      }
    }

    if (c.consumeItems) {
      input.store.inventoryItems = input.store.inventoryItems.filter(
        (it) => !c.consumeItems?.includes(it)
      );
    }

    if (c.setPlayerFlags) {
      Object.assign(input.store.playerFlags, c.setPlayerFlags);
      if (input.eventRef) {
        input.eventRef.playerStateChanges.push(
          ...Object.entries(c.setPlayerFlags).map(([k, v]) => `${k}=${String(v)}`)
        );
      }
    }

    if (c.setWorldFlags) {
      Object.assign(input.store.personalWorldFlags, c.setWorldFlags);
      if (input.eventRef) {
        input.eventRef.worldStateChanges.push(
          ...Object.entries(c.setWorldFlags).map(([k, v]) => `${k}=${String(v)}`)
        );
      }
    }

    // Chỉ áp dụng Shared World Flags / Contribution khi đã qua Transaction Validation
    if (c.setSharedWorldFlags) {
      Object.assign(input.sharedStore.sharedFlags, c.setSharedWorldFlags);
    }

    if (c.sharedContributionPoints && c.sharedContributionPoints > 0) {
      const prog = input.sharedStore.communityProgressByEventId[input.eventId] ?? {
        totalScore: 0,
        targetScore: COMMUNITY_TARGET_SCORE,
        resolvedOutcome: null,
        contributions: [],
      };
      prog.totalScore += c.sharedContributionPoints;
      prog.contributions.push({
        contributionId: `cc_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
        playerId: input.actorPlayerId,
        characterId: input.character.identity.characterId,
        characterName: input.character.identity.fullName,
        choiceId: input.eventRef?.chosenChoiceId ?? 'community',
        points: c.sharedContributionPoints,
        timestamp: new Date(input.nowMs).toISOString(),
        gameMinutes: input.gameMinutes,
      });
      if (prog.totalScore >= prog.targetScore && !prog.resolvedOutcome) {
        prog.resolvedOutcome = 'Kết giới Quảng Trường Đồng Hồ Đá đã được gia cố vững chắc!';
        input.sharedStore.sharedFlags.community_starfall_stabilized = true;
        input.sharedStore.sharedLocationStatus['loc_town_square'] =
          'Được cộng đồng phù thủy gia cố kết giới an toàn.';
      }
      input.sharedStore.communityProgressByEventId[input.eventId] = prog;
    }

    if (c.setLocationStatus) {
      input.store.locationStatusOverrides[c.setLocationStatus.locationId] =
        c.setLocationStatus.statusNote;
      if (c.setLocationStatus.weatherOverride !== undefined) {
        const loc = getLocationById(c.setLocationStatus.locationId);
        if (loc) {
          await this.worldManager.setWeatherOverrideForRegion(
            loc.regionId,
            c.setLocationStatus.weatherOverride
          );
        }
      }
    }

    if (c.unlockLocationIds) {
      for (const locId of c.unlockLocationIds) {
        await this.worldManager.unlockLocationByStory(
          input.actorPlayerId,
          input.character,
          locId,
          c.publicDescription,
          input.nowMs
        );
      }
    }

    if (c.progressionXp) {
      await this.progressionManager.ensureProgression(input.actorPlayerId, input.character);
      await this.progressionManager.grantSkillExperience(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        c.progressionXp.skillId,
        c.progressionXp.amount,
        c.progressionXp.reason,
        'experience'
      );
    }

    if (c.attributeDelta) {
      await this.progressionManager.ensureProgression(input.actorPlayerId, input.character);
      await this.progressionManager.applyStatChange(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        {
          targetType: 'attribute',
          key: c.attributeDelta.attribute,
          rawDelta: c.attributeDelta.delta,
          reason: c.attributeDelta.reason,
          source: 'experience',
        }
      );
    }

    if (c.relationshipEffects) {
      for (const relOp of c.relationshipEffects) {
        const npc = input.npcById.get(relOp.npcId);
        if (!npc) continue;
        await this.relationshipManager.applyStoryConsequenceToPair({
          actorPlayerId: input.actorPlayerId,
          ownerPlayerId: input.character.identity.ownerPlayerId,
          character: input.character,
          npc,
          deltas: relOp.deltas,
          memorySummary: relOp.memorySummary,
          eventId: input.eventId,
          locationId: input.locationId,
          gameMinutes: input.gameMinutes,
          verification: relOp.toldByNpcId ? 'told' : 'direct_witness',
          emotionAtTime: relOp.emotionAfter,
        });

        const valenceDelta =
          (relOp.deltas.affection ?? 0) + (relOp.deltas.trust ?? 0) - (relOp.deltas.tension ?? 0);
        await this.npcManager.recordStoryEventOutcomeForNpc({
          npcId: npc.npcId,
          characterId: input.character.identity.characterId,
          characterName: input.character.identity.fullName,
          locationId: input.locationId,
          summary: relOp.memorySummary,
          emotionAfter: relOp.emotionAfter ?? 'Bình tĩnh',
          valenceDelta,
          gameMinutes: input.gameMinutes,
        });
      }
    }

    // Tin đồn KHÔNG TOÀN TRI: chỉ truyền tới danh sách targetNpcIds xác định
    if (c.rumorForSpecificNpcs) {
      for (const npcId of c.rumorForSpecificNpcs.targetNpcIds) {
        const npc = input.npcById.get(npcId);
        if (!npc) continue;
        await this.relationshipManager.spreadRumorToSpecificNpc({
          actorPlayerId: input.actorPlayerId,
          ownerPlayerId: input.character.identity.ownerPlayerId,
          characterId: input.character.identity.characterId,
          tellerId: 'witness_crowd',
          tellerName: 'Nhân chứng tại chỗ',
          recipientNpc: npc,
          aboutEntityId: input.character.identity.characterId,
          aboutEntityName: input.character.identity.fullName,
          summary: c.rumorForSpecificNpcs.summary,
          trustBias: c.rumorForSpecificNpcs.trustBias,
          affectionBias: c.rumorForSpecificNpcs.affectionBias,
          locationId: input.locationId,
          gameMinutes: input.gameMinutes,
        });
      }
    }

    // Cập nhật nhiệm vụ
    if (c.unlockQuestIds) {
      for (const qid of c.unlockQuestIds) {
        const q = input.store.questsById[qid];
        if (q && q.status === 'locked') {
          q.status = 'active';
          q.startedAtGameMinutes = input.gameMinutes;
          q.progressHistory.push({
            gameMinutes: input.gameMinutes,
            timestamp: new Date(input.nowMs).toISOString(),
            note: `Mở khóa nhiệm vụ từ diễn biến: ${c.publicDescription}`,
          });
        }
      }
    }

    if (c.advanceQuestObjective) {
      const q = input.store.questsById[c.advanceQuestObjective.questId];
      if (q) {
        if (q.status === 'locked' || q.status === 'available') {
          q.status = 'active';
          q.startedAtGameMinutes = input.gameMinutes;
        }
        if (!q.completedObjectiveIds.includes(c.advanceQuestObjective.objectiveId)) {
          q.completedObjectiveIds.push(c.advanceQuestObjective.objectiveId);
        }
        q.progressHistory.push({
          gameMinutes: input.gameMinutes,
          timestamp: new Date(input.nowMs).toISOString(),
          note: `Hoàn thành bước mục tiêu: ${c.publicDescription}`,
        });
        if (evaluateQuestObjectivesCompleted(q.objectives, q.completedObjectiveIds)) {
          q.status = 'completed';
          q.resolvedAtGameMinutes = input.gameMinutes;
          q.resolutionWay = c.publicDescription;
        }
      }
    }

    if (c.completeQuestIds) {
      for (const qid of c.completeQuestIds) {
        const q = input.store.questsById[qid];
        if (q && q.status !== 'completed') {
          q.status = 'completed';
          q.resolvedAtGameMinutes = input.gameMinutes;
          q.resolutionWay = c.publicDescription;
          q.progressHistory.push({
            gameMinutes: input.gameMinutes,
            timestamp: new Date(input.nowMs).toISOString(),
            note: `Hoàn tất nhiệm vụ: ${c.publicDescription}`,
          });
        }
      }
    }

    if (c.failQuestIds) {
      for (const qid of c.failQuestIds) {
        const q = input.store.questsById[qid];
        if (q && (q.status === 'active' || q.status === 'available')) {
          q.status = 'failed';
          q.resolvedAtGameMinutes = input.gameMinutes;
          q.resolutionWay = c.publicDescription;
          q.progressHistory.push({
            gameMinutes: input.gameMinutes,
            timestamp: new Date(input.nowMs).toISOString(),
            note: `Nhiệm vụ thất bại: ${c.publicDescription}`,
          });
        }
      }
    }

    if (c.scheduleEvent) {
      input.store.scheduledEventTriggers.push({
        eventId: c.scheduleEvent.eventId,
        triggerAtGameMinutes: input.gameMinutes + c.scheduleEvent.delayGameMinutes,
        reason: c.publicDescription,
      });
    }

    return c.publicDescription;
  }

  private updateArcDiscovery(
    store: PersonalStoryStore,
    arcId: string,
    eventId: string,
    ending: string | null
  ): void {
    const arc = store.storyArcsById[arcId];
    if (!arc) return;
    if (!arc.discoveredNodes.includes(eventId)) {
      arc.discoveredNodes.push(eventId);
    }
    if (ending) {
      arc.unlockedEnding = ending;
      arc.status = 'concluded';
    } else if (arc.status === 'unstarted') {
      arc.status = 'in_progress';
    }
  }

  /**
   * Làm giàu lời dẫn sự kiện qua Gemini (tùy chọn, an toàn khi AI lỗi / hết quota).
   */
  async enrichEventDescriptionWithAI(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    eventId: string;
    allowAICall: boolean;
  }): Promise<StorageOperationResult<{ text: string; usedAI: boolean; fallbackReason?: string }>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền yêu cầu diễn giải cho nhân vật khác.' };
    }

    const worldTime = await this.worldManager.getWorldTime();
    const res = await this.loadPersonalStoryStore(
      input.actorPlayerId,
      input.character.identity.ownerPlayerId,
      input.character.identity.characterId,
      worldTime.totalGameMinutes
    );
    if (!res.ok || !res.data) {
      return { ok: false, error: res.error };
    }

    const store = res.data;
    const ev = store.eventsById[input.eventId];
    if (!ev) {
      return { ok: false, error: 'Không tìm thấy sự kiện trong nhật ký hiện tại.' };
    }

    const tpl = this.eventTemplates.find((t) => t.eventId === input.eventId);
    const locName = getLocationById(ev.locationId)?.name || ev.locationId;
    const narration = await this.narrator.enrichEventNarration({
      playerId: input.actorPlayerId,
      characterName: input.character.identity.fullName,
      event: ev,
      template: tpl,
      worldTime,
      locationName: locName,
      allowAICall: input.allowAICall,
    });

    ev.aiEnrichedDescription = narration.narrativeText;
    ev.aiEnrichedUsedAI = narration.usedAI;
    await this.savePersonalStoryStore(store);

    return {
      ok: true,
      data: {
        text: narration.narrativeText,
        usedAI: narration.usedAI,
        fallbackReason: narration.fallbackReason,
      },
    };
  }

  /**
   * Trả dữ liệu an toàn cho UI: phân trang nhật ký, không tiết lộ hậu quả ẩn trước khi phát sinh (§10, §16, §17).
   */
  async getPublicWorkspaceSnapshot(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    decisionPage?: number;
    decisionPageSize?: number;
    nowMs?: number;
  }): Promise<StorageOperationResult<PublicStoryWorkspaceSnapshot>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return {
        ok: false,
        error: 'Từ chối đọc dữ liệu cốt truyện & lựa chọn của người chơi khác.',
      };
    }

    const nowMs = input.nowMs ?? Date.now();
    await this.evaluateEventsAndCatchUp({
      actorPlayerId: input.actorPlayerId,
      character: input.character,
      nowMs,
    });

    const worldTime = await this.worldManager.getWorldTime(nowMs);
    const personalRes = await this.loadPersonalStoryStore(
      input.actorPlayerId,
      input.character.identity.ownerPlayerId,
      input.character.identity.characterId,
      worldTime.totalGameMinutes
    );
    if (!personalRes.ok || !personalRes.data) {
      return { ok: false, error: personalRes.error };
    }

    const store = personalRes.data;
    const sharedStore = await this.loadSharedWorldStore(worldTime.totalGameMinutes);
    const condCtx = await this.buildConditionContext(
      input.actorPlayerId,
      input.character,
      store,
      sharedStore,
      nowMs
    );

    const npcProfiles = await this.npcManager.listStaticProfiles();
    const npcNameMap = new Map(npcProfiles.map((n) => [n.npcId, n.fullName]));

    const allRuntimeEvents = [
      ...Object.values(store.eventsById),
      ...Object.values(sharedStore.communityEventsById),
    ];

    const activeEvents: PublicStoryWorkspaceSnapshot['activeEvents'] = [];
    const pastEvents: RuntimeStoryEvent[] = [];

    for (const ev of allRuntimeEvents) {
      if (ev.currentState === 'AVAILABLE' || ev.currentState === 'ACTIVE') {
        const tpl = this.eventTemplates.find((t) => t.eventId === ev.eventId);
        const visibleChoices = (tpl?.choices ?? [])
          .filter(
            (c) => !c.visibilityCondition || evaluateTriggerCondition(c.visibilityCondition, condCtx)
          )
          .map((c) => {
            const condOk =
              !c.executionCondition || evaluateTriggerCondition(c.executionCondition, condCtx);
            const itemOk =
              !c.requiredItemId || store.inventoryItems.includes(c.requiredItemId);
            return {
              def: c,
              executable: condOk && itemOk,
              blockedReason:
                condOk && itemOk
                  ? null
                  : c.executionBlockedReason || 'Chưa đủ điều kiện thực hiện lựa chọn này.',
            };
          });
        activeEvents.push({ event: ev, choices: visibleChoices });
      } else {
        pastEvents.push(ev);
      }
    }

    activeEvents.sort((a, b) => b.event.priority - a.event.priority);
    pastEvents.sort((a, b) => b.lastTriggeredGameMinutes - a.lastTriggeredGameMinutes);

    // Phân trang Decision Journal (§17) & ẩn hoàn toàn hậu quả ẩn chưa kích hoạt (§10, §16)
    const page = Math.max(1, input.decisionPage ?? 1);
    const pageSize = Math.max(1, Math.min(20, input.decisionPageSize ?? 8));
    const orderedDecisions = store.decisionJournal.slice().reverse();
    const pagedDecisions = orderedDecisions.slice((page - 1) * pageSize, page * pageSize);

    const decisions: PublicDecisionJournalView[] = pagedDecisions.map((d) => {
      const worldFlagChangesSummary: string[] = [];
      for (const [k, v] of Object.entries(d.worldStateAfter)) {
        if (d.worldStateBefore[k] !== v) {
          worldFlagChangesSummary.push(`${k}: ${String(d.worldStateBefore[k] ?? 'chưa có')} -> ${String(v)}`);
        }
      }
      return {
        decisionId: d.decisionId,
        eventId: d.eventId,
        eventTitle: d.eventTitle,
        choiceLabel: d.choiceLabel,
        choiceCategory: d.choiceCategory,
        gameMinutes: d.gameMinutes,
        timestamp: d.timestamp,
        contextSummary: d.contextSummary,
        involvedNpcNames: d.involvedNpcIds.map((id) => npcNameMap.get(id) || id),
        immediateOutcomes: d.immediateOutcomes,
        manifestedOutcomes: d.manifestedOutcomes,
        unresolvedThreadsCount: d.pendingPublicHintsCount,
        worldFlagChangesSummary,
      };
    });

    return {
      ok: true,
      data: {
        characterId: input.character.identity.characterId,
        characterName: input.character.identity.fullName,
        reputation: store.reputation,
        inventoryItems: [...store.inventoryItems],
        playerFlags: { ...store.playerFlags },
        personalWorldFlags: { ...store.personalWorldFlags },
        sharedWorldFlags: { ...sharedStore.sharedFlags },
        activeEvents,
        pastEvents,
        quests: Object.values(store.questsById),
        storyArcs: Object.values(store.storyArcsById),
        decisions,
        notifications: store.notifications.slice().reverse(),
        communityProgress: sharedStore.communityProgressByEventId,
      },
    };
  }
}
