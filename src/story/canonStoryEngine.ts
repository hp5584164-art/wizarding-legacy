import { GAME_CONFIG } from '../config/systemConfig';
import type { AIManager } from '../ai/aiManager';
import type { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import type { LoreEngine } from '../lore/loreEngine';
import type { NPCManager } from '../npc/npcManager';
import type { ProgressionManager } from '../progression/progressionManager';
import type { RelationshipManager } from '../relationship/relationshipManager';
import type { DataManager } from '../storage/dataManager';
import type { StorageAdapter } from '../storage/storageAdapter';
import type { WizardCharacter } from '../types/character';
import type { DirectionalRelationshipRecord } from '../types/relationship';
import type { StorageOperationResult } from '../types/worldEngine';
import type { WorldManager } from '../world/worldManager';
import { getLocationById } from '../world/worldCatalog';
import {
  CANON_STORY_SCHEMA_VERSION,
  type CanonStoryEvaluatedChoice,
  type CanonStorySceneView,
  type CanonStoryWorkspaceSnapshot,
  type ConsequenceExecutionRecord,
  type PersonalStoryStoreV2,
  type PlayerStorylineProgress,
  type StoryCategory,
  type StoryChoiceDefinition,
  type StoryChoiceRecord,
  type StoryJournalEntry,
  type StorylineDefinition,
  type WorldStoryStateStore,
} from '../types/canonStory';
import type { StoryChoiceHookPayload } from '../types/destinyTimeline';
import { CANON_STORYLINE_CATALOG } from './canonStoryCatalog';
import { ConsequenceEngine } from './consequenceEngine';
import type { EventEngine } from './eventEngine';
import { IntegrityTransactionGuard } from './integrityTransactionGuard';
import { buildPersonalStorylineForCharacter } from './personalStoryGenerator';
import {
  computeCharacterCurrentAge,
  evaluateStoryRequirements,
  listActiveFlagsFromStores,
  validateStorylineConsistency,
  type StoryRequirementContext,
} from './storyConsistency';

const WORLD_STORY_STATE_KEY = 'wizarding_legacy_world_story_v2';

function getPersonalCanonDomainKey(characterId: string): string {
  return `char_canon_story_v2:${characterId}`;
}

function getFullScopedStorageKey(playerId: string, domainKey: string): string {
  return `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:${playerId}:${domainKey}`;
}

export interface CanonStoryEngineOptions {
  dataManager: DataManager;
  storageAdapter: StorageAdapter;
  aiManager: AIManager;
  worldManager: WorldManager;
  progressionManager: ProgressionManager;
  npcManager: NPCManager;
  relationshipManager: RelationshipManager;
  eventEngine: EventEngine;
  livingWorldEngine?: LivingWorldEngine;
  loreEngine?: LoreEngine;
  storylineCatalog?: StorylineDefinition[];
}

export interface SubmitCanonChoiceInput {
  actorPlayerId: string;
  character: WizardCharacter;
  storylineId: string;
  sceneId: string;
  choiceId: string;
  confirmedByPlayer?: boolean;
  idempotencyKey?: string;
  expectedWorldVersion?: number;
  nowMs?: number;
  /** Cố tình truyền để kiểm tra bảo mật: backend/engine luôn từ chối payload hậu quả từ client */
  clientCustomConsequences?: unknown;
}

export interface SubmitCanonChoiceResult {
  ok: boolean;
  error?: string;
  requiresConfirmation?: boolean;
  confirmationWarning?: string;
  duplicateIdempotent?: boolean;
  versionConflict?: boolean;
  immediateSummaries: string[];
  choiceRecord?: StoryChoiceRecord;
  progressAfter?: PlayerStorylineProgress;
  nextSceneView?: CanonStorySceneView | null;
}

export class CanonStoryEngine {
  private readonly dataManager: DataManager;
  private readonly storageAdapter: StorageAdapter;
  private readonly aiManager: AIManager;
  private readonly worldManager: WorldManager;
  private readonly progressionManager: ProgressionManager;
  private readonly npcManager: NPCManager;
  private readonly relationshipManager: RelationshipManager;
  private readonly loreEngine?: LoreEngine;
  private readonly consequenceEngine: ConsequenceEngine;
  private readonly txGuard: IntegrityTransactionGuard;
  private readonly baseCatalog: StorylineDefinition[];

  private readonly locks = new Map<string, Promise<unknown>>();
  private worldCache: WorldStoryStateStore | null = null;
  private recoveryNotice: string | null = null;
  private onChoiceSubmittedCallback?: (
    payload: StoryChoiceHookPayload,
    context: { actorPlayerId: string; character: WizardCharacter; nowMs: number }
  ) => Promise<void>;

  constructor(options: CanonStoryEngineOptions) {
    this.dataManager = options.dataManager;
    this.storageAdapter = options.storageAdapter;
    this.aiManager = options.aiManager;
    this.worldManager = options.worldManager;
    this.progressionManager = options.progressionManager;
    this.npcManager = options.npcManager;
    this.relationshipManager = options.relationshipManager;
    this.loreEngine = options.loreEngine;
    this.baseCatalog = options.storylineCatalog ?? CANON_STORYLINE_CATALOG;
    this.txGuard = new IntegrityTransactionGuard(options.storageAdapter);
    this.consequenceEngine = new ConsequenceEngine({
      worldManager: options.worldManager,
      progressionManager: options.progressionManager,
      npcManager: options.npcManager,
      relationshipManager: options.relationshipManager,
      eventEngine: options.eventEngine,
      livingWorldEngine: options.livingWorldEngine,
      loreEngine: options.loreEngine,
    });
  }

  setOnChoiceSubmittedCallback(
    cb: (
      payload: StoryChoiceHookPayload,
      context: { actorPlayerId: string; character: WizardCharacter; nowMs: number }
    ) => Promise<void>
  ): void {
    this.onChoiceSubmittedCallback = cb;
  }

  getRecoveryNotice(): string | null {
    return this.recoveryNotice;
  }

  private async runWithLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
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

  private createFreshPersonalStore(
    character: WizardCharacter,
    personalStoryline: StorylineDefinition
  ): PersonalStoryStoreV2 {
    const progressByStorylineId: Record<string, PlayerStorylineProgress> = {};
    const all = [...this.baseCatalog, personalStoryline];
    for (const stl of all) {
      const firstChap = stl.chapters[0];
      const firstScene = firstChap?.scenes[0];
      progressByStorylineId[stl.storylineId] = {
        storylineId: stl.storylineId,
        status: stl.prerequisites ? 'LOCKED' : 'AVAILABLE',
        currentChapterId: firstChap?.chapterId ?? null,
        currentSceneId: firstScene?.sceneId ?? null,
        completedChapterIds: [],
        visitedSceneIds: [],
        endingTitle: null,
        divergedFromCanon: false,
        divergenceSummary: null,
        startedAtGameMinutes: null,
        completedAtGameMinutes: null,
        version: 1,
        destinyThreads: [],
      };
    }

    return {
      schemaVersion: CANON_STORY_SCHEMA_VERSION,
      characterId: character.identity.characterId,
      ownerPlayerId: character.identity.ownerPlayerId,
      version: 1,
      progressByStorylineId,
      personalStorylines: [personalStoryline],
      flagsByCompositeKey: {},
      cumulativeScores: {},
      choiceRecords: [],
      consequenceExecutions: [],
      journalEntries: [],
      processedIdempotencyKeys: [],
      sceneNarrationCache: {},
      destinyThreadPool: [],
      auditLog: [],
      updatedAt: new Date().toISOString(),
    };
  }

  async loadPersonalStore(
    actorPlayerId: string,
    character: WizardCharacter
  ): Promise<StorageOperationResult<PersonalStoryStoreV2>> {
    if (!actorPlayerId || actorPlayerId !== character.identity.ownerPlayerId) {
      return {
        ok: false,
        error: 'Từ chối truy cập tiến trình cốt truyện riêng tư của người chơi khác.',
      };
    }

    const progRes = await this.progressionManager.loadProgression(
      actorPlayerId,
      character.identity.ownerPlayerId,
      character.identity.characterId
    );
    const progression = progRes.ok ? (progRes.data ?? null) : null;
    const generatedPersonal = buildPersonalStorylineForCharacter(character, progression);

    const loaded = await this.dataManager.loadScopedData<PersonalStoryStoreV2>(
      actorPlayerId,
      character.identity.ownerPlayerId,
      getPersonalCanonDomainKey(character.identity.characterId)
    );

    if (loaded.ok && loaded.data && typeof loaded.data === 'object') {
      const base = this.createFreshPersonalStore(character, generatedPersonal);
      const raw = loaded.data;
      const merged: PersonalStoryStoreV2 = {
        ...base,
        version: typeof raw.version === 'number' ? raw.version : 1,
        progressByStorylineId: {
          ...base.progressByStorylineId,
          ...(raw.progressByStorylineId ?? {}),
        },
        personalStorylines:
          Array.isArray(raw.personalStorylines) && raw.personalStorylines.length > 0
            ? raw.personalStorylines
            : [generatedPersonal],
        flagsByCompositeKey: raw.flagsByCompositeKey ?? {},
        cumulativeScores: raw.cumulativeScores ?? {},
        choiceRecords: Array.isArray(raw.choiceRecords) ? raw.choiceRecords : [],
        consequenceExecutions: Array.isArray(raw.consequenceExecutions)
          ? raw.consequenceExecutions
          : [],
        journalEntries: Array.isArray(raw.journalEntries) ? raw.journalEntries : [],
        processedIdempotencyKeys: Array.isArray(raw.processedIdempotencyKeys)
          ? raw.processedIdempotencyKeys.slice(-160)
          : [],
        sceneNarrationCache: raw.sceneNarrationCache ?? {},
        destinyThreadPool: Array.isArray(raw.destinyThreadPool) ? raw.destinyThreadPool : [],
        auditLog: Array.isArray(raw.auditLog) ? raw.auditLog.slice(-100) : [],
        updatedAt: raw.updatedAt ?? new Date().toISOString(),
      };
      return { ok: true, data: merged };
    }

    if (!loaded.ok && loaded.error) {
      this.recoveryNotice = `Dữ liệu cốt truyện phân nhánh đã được khôi phục an toàn (${loaded.error}).`;
    }

    const fresh = this.createFreshPersonalStore(character, generatedPersonal);
    await this.dataManager.saveScopedData(
      actorPlayerId,
      character.identity.ownerPlayerId,
      getPersonalCanonDomainKey(character.identity.characterId),
      fresh
    );
    return { ok: true, data: fresh };
  }

  async loadWorldStoryStore(): Promise<WorldStoryStateStore> {
    if (this.worldCache) {
      return this.worldCache;
    }

    const res = await this.storageAdapter.getItem(WORLD_STORY_STATE_KEY);
    if (res.ok && res.data) {
      try {
        const parsed = JSON.parse(res.data) as Partial<WorldStoryStateStore>;
        if (parsed && typeof parsed === 'object' && parsed.flagsByKey) {
          this.worldCache = {
            schemaVersion: parsed.schemaVersion ?? CANON_STORY_SCHEMA_VERSION,
            version: typeof parsed.version === 'number' ? parsed.version : 1,
            flagsByKey: parsed.flagsByKey ?? {},
            timelineFlagsByKey: parsed.timelineFlagsByKey ?? {},
            worldProgressByStorylineId: parsed.worldProgressByStorylineId ?? {},
            processedIdempotencyKeys: Array.isArray(parsed.processedIdempotencyKeys)
              ? parsed.processedIdempotencyKeys.slice(-160)
              : [],
            updatedAt: parsed.updatedAt ?? new Date().toISOString(),
          };
          return this.worldCache;
        }
      } catch {
        this.recoveryNotice = 'Trạng thái Thế giới Cốt truyện bị lỗi định dạng và đã tự khôi phục.';
      }
    }

    const fresh: WorldStoryStateStore = {
      schemaVersion: CANON_STORY_SCHEMA_VERSION,
      version: 1,
      flagsByKey: {},
      timelineFlagsByKey: {},
      worldProgressByStorylineId: {},
      processedIdempotencyKeys: [],
      updatedAt: new Date().toISOString(),
    };
    this.worldCache = fresh;
    await this.storageAdapter.setItem(WORLD_STORY_STATE_KEY, JSON.stringify(fresh));
    return fresh;
  }

  private getAllStorylines(personalStore: PersonalStoryStoreV2): StorylineDefinition[] {
    return [...this.baseCatalog, ...personalStore.personalStorylines];
  }

  private async buildRequirementContext(
    actorPlayerId: string,
    character: WizardCharacter,
    personalStore: PersonalStoryStoreV2,
    worldStore: WorldStoryStateStore,
    nowMs: number
  ): Promise<StoryRequirementContext> {
    const worldTime = await this.worldManager.getWorldTime(nowMs);
    const charAge = computeCharacterCurrentAge(character, worldTime.totalGameMinutes);
    const wsRes = await this.worldManager.loadCharacterWorldState(
      actorPlayerId,
      character.identity.ownerPlayerId,
      character.identity.characterId
    );
    const currentLocationId =
      wsRes.ok && wsRes.data ? wsRes.data.currentLocationId : 'loc_acad_great_hall';

    const progRes = await this.progressionManager.loadProgression(
      actorPlayerId,
      character.identity.ownerPlayerId,
      character.identity.characterId
    );
    const progression = progRes.ok ? (progRes.data ?? null) : null;

    // Lấy túi đồ cốt truyện từ EventEngine (không tạo thêm kho trùng lặp!)
    const evStoreRes = await this.consequenceEngine['deps'].eventEngine.loadPersonalStoryStore(
      actorPlayerId,
      character.identity.ownerPlayerId,
      character.identity.characterId,
      worldTime.totalGameMinutes
    );
    const inventoryItems = evStoreRes.ok && evStoreRes.data ? [...evStoreRes.data.inventoryItems] : [];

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

    return {
      character,
      characterAge: charAge,
      currentEraId: 'era_current_player_term',
      currentLocationId,
      progression,
      inventoryItems,
      personalStore,
      worldStore,
      relationshipsByNpcId,
    };
  }

  /**
   * Đánh giá hậu quả trì hoãn/điều kiện/hết hạn & mở khóa tuyến truyện (0 AI call).
   */
  async evaluateAndCatchUp(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ manifestedCount: number; rolledBackCount: number }>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền đồng bộ cốt truyện của người chơi khác.' };
    }

    const charId = input.character.identity.characterId;
    return this.runWithLock(`canon_story:${charId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const personalRes = await this.loadPersonalStore(input.actorPlayerId, input.character);
      if (!personalRes.ok || !personalRes.data) {
        return { ok: false, error: personalRes.error };
      }

      const personalStore = personalRes.data;
      const worldStore = await this.loadWorldStoryStore();

      const evalRes = await this.consequenceEngine.evaluatePendingAndExpiring({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        personalStore,
        worldStore,
        gameMinutes: worldTime.totalGameMinutes,
        nowMs,
        isWorldScope: false,
      });

      const reqCtx = await this.buildRequirementContext(
        input.actorPlayerId,
        input.character,
        personalStore,
        worldStore,
        nowMs
      );
      let dirty = evalRes.manifestedCount > 0 || evalRes.rolledBackCount > 0;

      // Cập nhật trạng thái JOURNAL cho các hậu quả vừa kích hoạt hoặc hết hạn
      if (dirty) {
        for (const entry of personalStore.journalEntries) {
          for (const cs of entry.consequenceStates) {
            const match = personalStore.consequenceExecutions.find(
              (ex) => ex.consequenceId === cs.consequenceId
            );
            if (match) {
              cs.displayState =
                match.hiddenUntilManifested && match.displayState === 'PENDING'
                  ? 'UNKNOWN_OUTCOME'
                  : match.displayState;
              cs.text =
                match.hiddenUntilManifested && match.displayState === 'PENDING'
                  ? 'Một hệ quả tiềm ẩn vẫn đang âm thầm vận hành.'
                  : match.publicDescription;
            }
          }
        }
      }

      for (const stl of this.getAllStorylines(personalStore)) {
        const prog = personalStore.progressByStorylineId[stl.storylineId];
        if (prog && prog.status === 'LOCKED') {
          const met = evaluateStoryRequirements(stl.prerequisites, reqCtx);
          if (met.met) {
            prog.status = 'AVAILABLE';
            dirty = true;
          }
        }
      }

      if (dirty) {
        personalStore.version += 1;
        personalStore.updatedAt = new Date(nowMs).toISOString();
        worldStore.version += 1;
        worldStore.updatedAt = new Date(nowMs).toISOString();
        await this.persistStoresAtomically(personalStore, worldStore, true);
      }

      return { ok: true, data: evalRes };
    });
  }

  /**
   * Đánh giá lười (Lazy Scene Evaluation): chỉ tính điều kiện lựa chọn cho 1 scene hiện tại!
   */
  async getCurrentSceneView(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    storylineId: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<CanonStorySceneView>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Từ chối xem cảnh cốt truyện của người chơi khác.' };
    }

    const nowMs = input.nowMs ?? Date.now();
    const personalRes = await this.loadPersonalStore(input.actorPlayerId, input.character);
    if (!personalRes.ok || !personalRes.data) {
      return { ok: false, error: personalRes.error };
    }

    const personalStore = personalRes.data;
    const worldStore = await this.loadWorldStoryStore();
    const stl = this.getAllStorylines(personalStore).find(
      (s) => s.storylineId === input.storylineId
    );
    if (!stl) {
      return { ok: false, error: `Không tìm thấy tuyến truyện "${input.storylineId}".` };
    }

    const progress = personalStore.progressByStorylineId[stl.storylineId];
    if (!progress) {
      return { ok: false, error: 'Không tìm thấy tiến trình tuyến truyện.' };
    }

    const chapter =
      stl.chapters.find((c) => c.chapterId === progress.currentChapterId) ?? stl.chapters[0];
    const scene =
      chapter?.scenes.find((sc) => sc.sceneId === progress.currentSceneId) ??
      stl.chapters.flatMap((c) => c.scenes).find((sc) => sc.sceneId === progress.currentSceneId) ??
      chapter?.scenes[0];

    if (!chapter || !scene) {
      return { ok: false, error: 'Tuyến truyện chưa có cảnh hợp lệ.' };
    }

    const reqCtx = await this.buildRequirementContext(
      input.actorPlayerId,
      input.character,
      personalStore,
      worldStore,
      nowMs
    );

    const choices: CanonStoryEvaluatedChoice[] = scene.choices
      .map((def) => {
        const evalRes = evaluateStoryRequirements(def.requirements, reqCtx);
        const visible = !def.isHiddenUntilUnlocked || evalRes.met;
        return {
          def,
          visible,
          executable: evalRes.met,
          blockedReason: evalRes.reason,
        };
      })
      .filter((c) => c.visible);

    const cachedNarration = personalStore.sceneNarrationCache[scene.sceneId] ?? null;

    return {
      ok: true,
      data: {
        storyline: stl,
        progress,
        currentChapter: chapter,
        currentScene: scene,
        choices,
        aiNarration: cachedNarration
          ? { text: cachedNarration.text, usedAI: cachedNarration.usedAI }
          : null,
      },
    };
  }

  async startOrResumeStoryline(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    storylineId: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<CanonStorySceneView>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền bắt đầu cốt truyện cho nhân vật khác.' };
    }

    const nowMs = input.nowMs ?? Date.now();
    const worldTime = await this.worldManager.getWorldTime(nowMs);
    const personalRes = await this.loadPersonalStore(input.actorPlayerId, input.character);
    if (!personalRes.ok || !personalRes.data) {
      return { ok: false, error: personalRes.error };
    }

    const personalStore = personalRes.data;
    const worldStore = await this.loadWorldStoryStore();
    const stl = this.getAllStorylines(personalStore).find(
      (s) => s.storylineId === input.storylineId
    );
    if (!stl) {
      return { ok: false, error: 'Tuyến truyện không tồn tại.' };
    }

    const progress = personalStore.progressByStorylineId[stl.storylineId];
    if (!progress) {
      return { ok: false, error: 'Tiến trình tuyến truyện không hợp lệ.' };
    }

    if (progress.status === 'AVAILABLE' || progress.status === 'LOCKED') {
      const reqCtx = await this.buildRequirementContext(
        input.actorPlayerId,
        input.character,
        personalStore,
        worldStore,
        nowMs
      );
      const met = evaluateStoryRequirements(stl.prerequisites, reqCtx);
      if (!met.met) {
        return { ok: false, error: met.reason || 'Nhân vật chưa đủ điều kiện mở tuyến truyện này.' };
      }

      const firstChap = stl.chapters[0];
      const firstScene = firstChap?.scenes[0];
      progress.status = 'IN_PROGRESS';
      progress.startedAtGameMinutes = progress.startedAtGameMinutes ?? worldTime.totalGameMinutes;
      progress.currentChapterId = progress.currentChapterId ?? firstChap?.chapterId ?? null;
      progress.currentSceneId = progress.currentSceneId ?? firstScene?.sceneId ?? null;
      if (firstScene && !progress.visitedSceneIds.includes(firstScene.sceneId)) {
        progress.visitedSceneIds.push(firstScene.sceneId);
      }
      personalStore.version += 1;
      await this.persistStoresAtomically(personalStore, worldStore, false);
    }

    return this.getCurrentSceneView(input);
  }

  /**
   * Thực thi lựa chọn trong Scene:
   * - Kiểm tra RBAC, chặn payload hậu quả giả mạo từ client.
   * - Kiểm tra Idempotency key & khóa lạc quan (expectedWorldVersion).
   * - Bắt buộc confirmationByPlayer với lựa chọn quan trọng (`confirmationRequired: true`).
   * - Không sửa CanonReference (bất biến); tách bạch World Story State & Personal Progress.
   */
  async submitSceneChoice(input: SubmitCanonChoiceInput): Promise<SubmitCanonChoiceResult> {
    if (!input.actorPlayerId || input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return {
        ok: false,
        error: 'Từ chối thực hiện lựa chọn cho nhân vật thuộc người chơi khác.',
        immediateSummaries: [],
      };
    }

    if (input.clientCustomConsequences !== undefined) {
      return {
        ok: false,
        error: 'Từ chối dữ liệu không hợp lệ: client không được tự gửi hậu quả tùy ý.',
        immediateSummaries: [],
      };
    }

    const charId = input.character.identity.characterId;
    return this.runWithLock(`canon_story:${charId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const worldTime = await this.worldManager.getWorldTime(nowMs);
      const gameMinutes = worldTime.totalGameMinutes;

      const personalRes = await this.loadPersonalStore(input.actorPlayerId, input.character);
      if (!personalRes.ok || !personalRes.data) {
        return { ok: false, error: personalRes.error, immediateSummaries: [] };
      }

      const personalStore = personalRes.data;
      const worldStore = await this.loadWorldStoryStore();

      if (input.idempotencyKey) {
        if (
          personalStore.processedIdempotencyKeys.includes(input.idempotencyKey) ||
          worldStore.processedIdempotencyKeys.includes(input.idempotencyKey)
        ) {
          return {
            ok: false,
            duplicateIdempotent: true,
            error: 'Lựa chọn đã được xử lý trước đó (chống trùng idempotency).',
            immediateSummaries: [],
          };
        }
      }

      const stl = this.getAllStorylines(personalStore).find(
        (s) => s.storylineId === input.storylineId
      );
      if (!stl) {
        return { ok: false, error: 'Tuyến truyện không tồn tại.', immediateSummaries: [] };
      }

      const progress = personalStore.progressByStorylineId[stl.storylineId];
      if (!progress) {
        return { ok: false, error: 'Không tìm thấy tiến trình tuyến truyện.', immediateSummaries: [] };
      }

      if (
        progress.status === 'COMPLETED' ||
        progress.status === 'ABANDONED' ||
        progress.status === 'FAILED'
      ) {
        return {
          ok: false,
          error: `Tuyến truyện "${stl.title}" đã kết thúc (${progress.status}), không thể chọn lại.`,
          immediateSummaries: [],
        };
      }

      if (
        stl.scope === 'WORLD_STORY' &&
        typeof input.expectedWorldVersion === 'number' &&
        input.expectedWorldVersion !== worldStore.version
      ) {
        return {
          ok: false,
          versionConflict: true,
          error: `Xung đột phiên bản Thế Giới Chung (client v${input.expectedWorldVersion} != server v${worldStore.version}). Vui lòng tải mới trước khi chọn.`,
          immediateSummaries: [],
        };
      }

      const chapter = stl.chapters.find((c) => c.scenes.some((sc) => sc.sceneId === input.sceneId));
      const scene = chapter?.scenes.find((sc) => sc.sceneId === input.sceneId);
      if (!chapter || !scene) {
        return { ok: false, error: 'Cảnh truyện không hợp lệ.', immediateSummaries: [] };
      }

      if (progress.currentSceneId && progress.currentSceneId !== scene.sceneId) {
        return {
          ok: false,
          error: 'Bạn đang không ở cảnh hiện tại của tuyến truyện này.',
          immediateSummaries: [],
        };
      }

      const choice: StoryChoiceDefinition | undefined = scene.choices.find(
        (c) => c.choiceId === input.choiceId
      );
      if (!choice) {
        return {
          ok: false,
          error: 'Mã lựa chọn không thuộc cảnh hiện tại (Choice ID không hợp lệ).',
          immediateSummaries: [],
        };
      }

      // Kiểm tra điều kiện (Age, Era, Location, Attributes, Skills, Items, Flags, Relationship)
      const reqCtx = await this.buildRequirementContext(
        input.actorPlayerId,
        input.character,
        personalStore,
        worldStore,
        nowMs
      );
      const reqEval = evaluateStoryRequirements(choice.requirements, reqCtx);
      if (!reqEval.met) {
        return {
          ok: false,
          error: reqEval.reason || 'Nhân vật chưa đáp ứng điều kiện để thực hiện lựa chọn này.',
          immediateSummaries: [],
        };
      }

      // Bắt buộc bước xác nhận nếu là lựa chọn trọng yếu
      if (choice.confirmationRequired && !input.confirmedByPlayer) {
        return {
          ok: false,
          requiresConfirmation: true,
          confirmationWarning:
            choice.confirmationWarning ||
            'Lựa chọn này sẽ để lại hệ quả lâu dài lên cốt truyện. Vui lòng xác nhận trước khi thực hiện.',
          error: 'Cần xác nhận từ người chơi trước khi thực thi lựa chọn quan trọng.',
          immediateSummaries: [],
        };
      }

      const idemBase =
        input.idempotencyKey ||
        `choice_${charId}_${stl.storylineId}_${scene.sceneId}_${choice.choiceId}_${gameMinutes}`;
      const isWorldScope =
        stl.scope === 'WORLD_STORY' ||
        stl.scope === 'SHARED_STORY' ||
        stl.canonReference.canonStatus === 'WORLD_FORKABLE';

      const consRes = await this.consequenceEngine.processChoiceConsequences({
        actorPlayerId: input.actorPlayerId,
        character: input.character,
        storylineId: stl.storylineId,
        choiceId: choice.choiceId,
        idempotencyBase: idemBase,
        consequences: choice.consequences,
        personalStore,
        worldStore,
        gameMinutes,
        nowMs,
        isWorldScope,
      });

      const diverged =
        choice.consequences.some((c) => c.destinySeed && c.destinySeed.divergenceWeight > 0) ||
        choice.consequences.some((c) =>
          c.setFlags?.some((f) => f.scope === 'TIMELINE_SCOPE' || f.scope === 'WORLD_SCOPE')
        );

      // Cập nhật tiến trình
      if (progress.startedAtGameMinutes === null) {
        progress.startedAtGameMinutes = gameMinutes;
      }
      if (!progress.visitedSceneIds.includes(scene.sceneId)) {
        progress.visitedSceneIds.push(scene.sceneId);
      }

      if (diverged) {
        progress.divergedFromCanon = true;
        progress.divergenceSummary =
          choice.endingTitle || consRes.immediateSummaries[0] || choice.label;
      }

      for (const ex of consRes.executionRecords) {
        if (ex.definitionSnapshot.destinySeed) {
          const exists = progress.destinyThreads.some(
            (d) => d.threadId === ex.definitionSnapshot.destinySeed?.threadId
          );
          if (!exists) {
            progress.destinyThreads.push(ex.definitionSnapshot.destinySeed);
          }
        }
      }

      if (choice.completesStoryline) {
        const isAbandon = choice.choiceType === 'NO_ACTION_CHOICE' && choice.choiceId.includes('decline');
        progress.status = isAbandon
          ? 'ABANDONED'
          : diverged
            ? 'BRANCHED'
            : 'COMPLETED';
        progress.completedAtGameMinutes = gameMinutes;
        progress.endingTitle = choice.endingTitle || 'Đã hoàn thành chương truyện';
        if (!progress.completedChapterIds.includes(chapter.chapterId)) {
          progress.completedChapterIds.push(chapter.chapterId);
        }
        progress.currentSceneId = null;
      } else if (choice.nextSceneId) {
        const nextChap =
          stl.chapters.find((c) => c.scenes.some((sc) => sc.sceneId === choice.nextSceneId)) ??
          chapter;
        if (nextChap.chapterId !== chapter.chapterId && !progress.completedChapterIds.includes(chapter.chapterId)) {
          progress.completedChapterIds.push(chapter.chapterId);
        }
        progress.status = 'IN_PROGRESS';
        progress.currentChapterId = nextChap.chapterId;
        progress.currentSceneId = choice.nextSceneId;
        if (!progress.visitedSceneIds.includes(choice.nextSceneId)) {
          progress.visitedSceneIds.push(choice.nextSceneId);
        }
      }
      progress.version += 1;

      // Ghi ChoiceRecord & Journal Entry (không làm lộ hidden consequences chưa kích hoạt)
      const nowIso = new Date(nowMs).toISOString();
      const choiceRecord: StoryChoiceRecord = {
        recordId: `crec_${gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
        idempotencyKey: idemBase,
        playerId: input.actorPlayerId,
        characterId: charId,
        storylineId: stl.storylineId,
        chapterId: chapter.chapterId,
        sceneId: scene.sceneId,
        choiceId: choice.choiceId,
        choiceLabel: choice.label,
        choiceType: choice.choiceType,
        confirmedByPlayer: Boolean(input.confirmedByPlayer),
        gameMinutes,
        timestampIso: nowIso,
        consequenceIds: choice.consequences.map((c) => c.consequenceId),
        worldStateDivergedFromCanon: diverged,
      };
      personalStore.choiceRecords.push(choiceRecord);

      const journalEntry: StoryJournalEntry = {
        entryId: `jrnl_${gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
        storylineId: stl.storylineId,
        storylineTitle: stl.title,
        chapterTitle: chapter.title,
        sceneTitle: scene.title,
        choiceId: choice.choiceId,
        choiceLabel: choice.label,
        choiceType: choice.choiceType,
        gameMinutes,
        timestampIso: nowIso,
        canonComparisonSummary: diverged
          ? `Rẽ nhánh khỏi Canon (${stl.canonReference.originalEventName}) — Hồ sơ Canon gốc vẫn được bảo toàn.`
          : `Phù hợp tinh thần tham chiếu (${stl.canonReference.originalEventName}).`,
        immediateEffectSummaries: consRes.immediateSummaries,
        consequenceStates: consRes.executionRecords.map((ex) => ({
          consequenceId: ex.consequenceId,
          displayState:
            ex.hiddenUntilManifested && ex.displayState === 'PENDING'
              ? 'UNKNOWN_OUTCOME'
              : ex.displayState,
          text:
            ex.hiddenUntilManifested && ex.displayState === 'PENDING'
              ? 'Kết quả đang âm thầm hình thành (chưa lộ diện).'
              : ex.publicDescription,
        })),
      };
      personalStore.journalEntries.push(journalEntry);

      if (input.idempotencyKey) {
        personalStore.processedIdempotencyKeys.push(input.idempotencyKey);
        if (isWorldScope) {
          worldStore.processedIdempotencyKeys.push(input.idempotencyKey);
        }
      }

      // Cập nhật World Story State nếu là World Story / Diverged
      let touchedWorld = false;
      if (isWorldScope || diverged) {
        const existingWorld = worldStore.worldProgressByStorylineId[stl.storylineId];
        worldStore.worldProgressByStorylineId[stl.storylineId] = {
          storylineId: stl.storylineId,
          status: progress.status,
          activeOutcomeSummary:
            consRes.immediateSummaries[0] || choice.endingTitle || choice.label,
          divergedFromCanon: diverged || Boolean(existingWorld?.divergedFromCanon),
          lastChoiceSummary: `${input.character.identity.fullName}: ${choice.label}`,
          contributorCount: (existingWorld?.contributorCount ?? 0) + 1,
          version: (existingWorld?.version ?? 0) + 1,
        };
        worldStore.version += 1;
        worldStore.updatedAt = nowIso;
        touchedWorld = true;
      }

      personalStore.auditLog = [
        ...personalStore.auditLog,
        {
          auditId: `aud_${gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
          gameMinutes,
          actorPlayerId: input.actorPlayerId,
          action: 'submit_canon_choice',
          targetId: `${stl.storylineId}:${scene.sceneId}:${choice.choiceId}`,
          detail: `Chọn "${choice.label}" -> ${progress.status}`,
          timestampIso: nowIso,
        },
      ].slice(-100);
      personalStore.version += 1;
      personalStore.updatedAt = nowIso;

      const saveRes = await this.persistStoresAtomically(
        personalStore,
        worldStore,
        touchedWorld ||
          choice.consequences.some((c) =>
            c.setFlags?.some((f) => f.scope === 'WORLD_SCOPE' || f.scope === 'TIMELINE_SCOPE')
          )
      );
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error, immediateSummaries: [] };
      }

      // Ghi nhận vào Lore Dynamic Chronicle nếu có worldHistoryNote & liên kết lịch sử (giữ nguyên Canon gốc)
      const worldHistNote = choice.consequences.find((c) => c.worldHistoryNote)?.worldHistoryNote;
      if (worldHistNote && stl.canonReference.linkedHistoricalEventId && this.loreEngine) {
        try {
          await this.loreEngine.applyDynamicHistoryChange({
            actorId: input.actorPlayerId,
            actorRole: 'player',
            actorName: input.character.identity.fullName,
            character: input.character,
            branchKind: stl.scope === 'WORLD_STORY' ? 'current_world' : 'personal',
            targetType: 'event',
            targetId: stl.canonReference.linkedHistoricalEventId,
            cause: `Lựa chọn cốt truyện "${choice.label}" (${stl.title})`,
            newOutcomeOrBody: worldHistNote,
            impactScope: stl.scope === 'WORLD_STORY' ? 'shared_world' : 'personal',
            directConsequence: consRes.immediateSummaries[0] || worldHistNote,
            longTermConsequence:
              progress.endingTitle || 'Mở ra tiền đề cho bước chuyển tiếp theo của thế giới.',
            linkedStoryEventId: scene.linkedEventId,
            idempotencyKey: `lore_${idemBase}`,
            nowMs,
          });
        } catch {
          // Cô lập lỗi Lore để không làm hỏng lựa chọn cốt truyện
        }
      }

      if (this.onChoiceSubmittedCallback) {
        try {
          await this.onChoiceSubmittedCallback(
            {
              choiceRecord,
              canonRefId: stl.canonReference.canonRefId,
              canonExpectation: stl.canonReference.originalOutcome,
              linkedHistoricalEventId: stl.canonReference.linkedHistoricalEventId,
              immediateSummaries: consRes.immediateSummaries,
              worldDiverged: diverged,
            },
            {
              actorPlayerId: input.actorPlayerId,
              character: input.character,
              nowMs,
            }
          );
        } catch {
          // Cô lập lỗi Destiny/Timeline hook để không làm hỏng lựa chọn cốt truyện
        }
      }

      let nextSceneView: CanonStorySceneView | null = null;
      if (progress.currentSceneId) {
        const nextViewRes = await this.getCurrentSceneView({
          actorPlayerId: input.actorPlayerId,
          character: input.character,
          storylineId: stl.storylineId,
          nowMs,
        });
        if (nextViewRes.ok && nextViewRes.data) {
          nextSceneView = nextViewRes.data;
        }
      }

      return {
        ok: true,
        immediateSummaries: consRes.immediateSummaries,
        choiceRecord,
        progressAfter: progress,
        nextSceneView,
      };
    });
  }

  /**
   * Hoàn tác một hậu quả tạm thời (TEMPORARY + reversible). Từ chối hậu quả PERMANENT.
   */
  async rollbackTemporaryConsequence(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    executionId: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ rolledBackId: string }>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền hoàn tác dữ liệu của người chơi khác.' };
    }

    const nowMs = input.nowMs ?? Date.now();
    const worldTime = await this.worldManager.getWorldTime(nowMs);
    const personalRes = await this.loadPersonalStore(input.actorPlayerId, input.character);
    if (!personalRes.ok || !personalRes.data) {
      return { ok: false, error: personalRes.error };
    }

    const personalStore = personalRes.data;
    const worldStore = await this.loadWorldStoryStore();
    const target = personalStore.consequenceExecutions.find(
      (ex) => ex.executionId === input.executionId
    );
    if (!target) {
      return { ok: false, error: 'Không tìm thấy bản ghi hậu quả.' };
    }
    if (!target.reversible || target.isPermanent) {
      return {
        ok: false,
        error: 'Hậu quả vĩnh viễn (PERMANENT) không thể hoàn tác.',
      };
    }

    const ok = this.consequenceEngine.rollbackRecord(
      target,
      personalStore,
      worldStore,
      worldTime.totalGameMinutes
    );
    if (!ok) {
      return { ok: false, error: 'Hậu quả này đã được hoàn tác trước đó.' };
    }

    personalStore.version += 1;
    await this.persistStoresAtomically(personalStore, worldStore, false);
    return { ok: true, data: { rolledBackId: target.executionId } };
  }

  /**
   * Dẫn chuyện AI tùy chọn cho Scene hiện tại:
   * - Kiểm tra JSON schema chặt chẽ.
   * - Tuyệt đối không cho AI tự chọn lựa chọn hay thay đổi trạng thái cốt truyện.
   * - Tự động dùng fallback nội bộ khi AI lỗi/429/503/quota paused.
   */
  async generateOptionalSceneNarration(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    storylineId: string;
    sceneId: string;
    allowAICall: boolean;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ text: string; usedAI: boolean; fallbackReason?: string }>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Từ chối yêu cầu dẫn chuyện cho nhân vật khác.' };
    }

    const personalRes = await this.loadPersonalStore(input.actorPlayerId, input.character);
    if (!personalRes.ok || !personalRes.data) {
      return { ok: false, error: personalRes.error };
    }

    const personalStore = personalRes.data;
    const stl = this.getAllStorylines(personalStore).find(
      (s) => s.storylineId === input.storylineId
    );
    const scene = stl?.chapters
      .flatMap((c) => c.scenes)
      .find((sc) => sc.sceneId === input.sceneId);
    if (!stl || !scene) {
      return { ok: false, error: 'Không tìm thấy cảnh cần dẫn chuyện.' };
    }

    const locName = getLocationById(scene.locationId)?.name || scene.locationId;
    const fallbackText = `${scene.narrativeText} (${scene.ambientText} Tại ${locName}.)`;

    if (!input.allowAICall || this.aiManager.isQuotaPaused()) {
      const reason = this.aiManager.isQuotaPaused()
        ? 'AI đang tạm dừng do hạn mức quota; dùng văn bản chuẩn nội bộ.'
        : 'Chế độ tiết kiệm quota: dùng văn bản chuẩn nội bộ.';
      personalStore.sceneNarrationCache[scene.sceneId] = {
        text: fallbackText,
        usedAI: false,
        updatedAt: new Date().toISOString(),
      };
      await this.dataManager.saveScopedData(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        getPersonalCanonDomainKey(input.character.identity.characterId),
        personalStore
      );
      return { ok: true, data: { text: fallbackText, usedAI: false, fallbackReason: reason } };
    }

    const prompt = [
      'Bạn là người dẫn chuyện tiểu thuyết kỳ ảo tiếng Việt cho WIZARDING LEGACY.',
      'Hãy viết đoạn miêu tả không khí (tối đa 3 câu) cho cảnh truyện dưới đây theo đúng JSON schema {"narration": string}.',
      'TUYỆT ĐỐI không tự quyết định lựa chọn cho người chơi, không thêm chỉ số hay vật phẩm.',
      `- Nhân vật: ${input.character.identity.fullName}`,
      `- Tuyến truyện: ${stl.title}`,
      `- Cảnh: ${scene.title} tại ${locName}`,
      `- Nội dung gốc: ${scene.narrativeText}`,
    ].join('\n');

    const aiRes = await this.aiManager.execute(
      {
        taskType: 'standard_ai',
        prompt,
        playerId: input.actorPlayerId,
        priority: 'background',
        maxOutputTokens: 260,
        temperature: 0.7,
        skipCache: false,
      },
      { userConfirmedRetry: false }
    );

    let finalText = fallbackText;
    let usedAI = false;
    let fallbackReason: string | undefined;

    if (aiRes.ok && aiRes.text) {
      try {
        const cleaned = aiRes.text
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```$/i, '')
          .trim();
        const parsed = JSON.parse(cleaned) as { narration?: unknown };
        if (
          typeof parsed.narration === 'string' &&
          parsed.narration.trim().length >= 12 &&
          parsed.narration.trim().length <= 800
        ) {
          finalText = parsed.narration.trim();
          usedAI = true;
        } else {
          fallbackReason = 'Đầu ra AI không khớp schema JSON; dùng bản dẫn chuyện dự phòng.';
        }
      } catch {
        fallbackReason = 'Phản hồi AI sai cú pháp JSON; dùng bản dẫn chuyện dự phòng.';
      }
    } else {
      fallbackReason =
        aiRes.error?.userMessage || 'AI hiện không phản hồi; đã chuyển sang bản dự phòng an toàn.';
    }

    personalStore.sceneNarrationCache[scene.sceneId] = {
      text: finalText,
      usedAI,
      updatedAt: new Date().toISOString(),
    };
    await this.dataManager.saveScopedData(
      input.actorPlayerId,
      input.character.identity.ownerPlayerId,
      getPersonalCanonDomainKey(input.character.identity.characterId),
      personalStore
    );

    return { ok: true, data: { text: finalText, usedAI, fallbackReason } };
  }

  /**
   * Trả Workspace Snapshot có phân trang Nhật ký (mobile 2GB friendly) & kiểm tra tính nhất quán.
   */
  async getWorkspaceSnapshot(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    journalPage?: number;
    journalPageSize?: number;
    categoryFilter?: StoryCategory | 'ALL';
    nowMs?: number;
  }): Promise<StorageOperationResult<CanonStoryWorkspaceSnapshot>> {
    if (input.actorPlayerId !== input.character.identity.ownerPlayerId) {
      return { ok: false, error: 'Không có quyền xem không gian cốt truyện của người chơi khác.' };
    }

    const nowMs = input.nowMs ?? Date.now();
    await this.evaluateAndCatchUp({
      actorPlayerId: input.actorPlayerId,
      character: input.character,
      nowMs,
    });

    const worldTime = await this.worldManager.getWorldTime(nowMs);
    const personalRes = await this.loadPersonalStore(input.actorPlayerId, input.character);
    if (!personalRes.ok || !personalRes.data) {
      return { ok: false, error: personalRes.error };
    }

    const personalStore = personalRes.data;
    const worldStore = await this.loadWorldStoryStore();
    const reqCtx = await this.buildRequirementContext(
      input.actorPlayerId,
      input.character,
      personalStore,
      worldStore,
      nowMs
    );

    const allStorylines = this.getAllStorylines(personalStore);
    const filteredStorylines =
      input.categoryFilter && input.categoryFilter !== 'ALL'
        ? allStorylines.filter((s) => s.category === input.categoryFilter)
        : allStorylines;

    const storylineSummaries = filteredStorylines.map((def) => {
      const prog = personalStore.progressByStorylineId[def.storylineId];
      const reqCheck = evaluateStoryRequirements(def.prerequisites, reqCtx);
      return {
        def,
        progress: prog,
        prerequisitesMet: reqCheck.met,
        prerequisiteHint: reqCheck.reason,
      };
    });

    const allProgress = Object.values(personalStore.progressByStorylineId);
    const mainStorylines = allStorylines.filter((s) => s.category === 'MAIN_STORY');
    const mainDone = mainStorylines.filter((s) => {
      const st = personalStore.progressByStorylineId[s.storylineId]?.status;
      return st === 'COMPLETED' || st === 'BRANCHED';
    }).length;
    const mainPercent =
      mainStorylines.length > 0 ? Math.round((mainDone / mainStorylines.length) * 100) : 0;

    // Ẩn nội dung các hậu quả ẩn chưa kích hoạt
    const safeExecutions: ConsequenceExecutionRecord[] = personalStore.consequenceExecutions
      .slice()
      .reverse()
      .map((ex) => {
        if (ex.hiddenUntilManifested && ex.displayState === 'PENDING') {
          return {
            ...ex,
            displayState: 'UNKNOWN_OUTCOME',
            publicDescription: 'Hệ quả tiềm ẩn đang chờ thời điểm thích hợp để lộ diện.',
            verifiableCause: 'Đang theo dõi dòng thời gian...',
          };
        }
        return ex;
      });

    // Phân trang Nhật Ký Quyết Định (§XVI.2)
    const pageSize = Math.max(1, Math.min(20, input.journalPageSize ?? 6));
    const orderedJournal = personalStore.journalEntries.slice().reverse();
    const totalCount = orderedJournal.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const page = Math.max(1, Math.min(totalPages, input.journalPage ?? 1));
    const pagedJournal = orderedJournal.slice((page - 1) * pageSize, page * pageSize);

    const npcProfiles = await this.npcManager.listStaticProfiles();
    const knownNpcIds = new Set(npcProfiles.map((n) => n.npcId));
    const consistencyReport = validateStorylineConsistency({
      storylines: allStorylines,
      character: input.character,
      characterAge: reqCtx.characterAge,
      knownNpcIds,
      executions: personalStore.consequenceExecutions,
    });

    return {
      ok: true,
      data: {
        characterId: input.character.identity.characterId,
        characterName: input.character.identity.fullName,
        characterAge: reqCtx.characterAge,
        currentLocationId: reqCtx.currentLocationId,
        currentGameMinutes: worldTime.totalGameMinutes,
        dashboard: {
          mainStoryProgressPercent: mainPercent,
          activeStorylinesCount: allProgress.filter((p) => p.status === 'IN_PROGRESS').length,
          completedStorylinesCount: allProgress.filter(
            (p) => p.status === 'COMPLETED' || p.status === 'BRANCHED'
          ).length,
          personalStorylinesCount: personalStore.personalStorylines.length,
          unresolvedConsequencesCount: personalStore.consequenceExecutions.filter(
            (e) => e.displayState === 'PENDING'
          ).length,
          divergedCount: allProgress.filter((p) => p.divergedFromCanon).length,
        },
        storylines: storylineSummaries,
        worldStoryStates: { ...worldStore.worldProgressByStorylineId },
        activeFlags: listActiveFlagsFromStores(personalStore, worldStore),
        consequenceExecutions: safeExecutions,
        journalEntries: pagedJournal,
        journalPage: page,
        journalTotalPages: totalPages,
        journalTotalCount: totalCount,
        destinyThreads: [...personalStore.destinyThreadPool],
        consistencyReport,
      },
    };
  }

  /**
   * Giao diện chuẩn bị dữ liệu cho Prompt 13 (Destiny, Long-Term Consequences & Alternate Timeline Expansion).
   */
  async getPrompt13ReadinessExport(
    actorPlayerId: string,
    character: WizardCharacter
  ): Promise<
    StorageOperationResult<{
      canonReferencesImmutableCount: number;
      divergedStorylineIds: string[];
      timelineFlags: Record<string, string | number | boolean>;
      destinyThreads: PersonalStoryStoreV2['destinyThreadPool'];
      prompt13Ready: boolean;
    }>
  > {
    const personalRes = await this.loadPersonalStore(actorPlayerId, character);
    if (!personalRes.ok || !personalRes.data) {
      return { ok: false, error: personalRes.error };
    }
    const worldStore = await this.loadWorldStoryStore();
    const timelineFlags: Record<string, string | number | boolean> = {};
    for (const [k, rec] of Object.entries(worldStore.timelineFlagsByKey)) {
      timelineFlags[k] = rec.value;
    }

    const divergedIds = Object.values(personalRes.data.progressByStorylineId)
      .filter((p) => p.divergedFromCanon)
      .map((p) => p.storylineId);

    return {
      ok: true,
      data: {
        canonReferencesImmutableCount: this.getAllStorylines(personalRes.data).filter(
          (s) => s.canonReference.immutable
        ).length,
        divergedStorylineIds: divergedIds,
        timelineFlags,
        destinyThreads: [...personalRes.data.destinyThreadPool],
        prompt13Ready: true,
      },
    };
  }

  private async persistStoresAtomically(
    personalStore: PersonalStoryStoreV2,
    worldStore: WorldStoryStateStore,
    includeWorld: boolean
  ): Promise<StorageOperationResult<void>> {
    const personalKey = getFullScopedStorageKey(
      personalStore.ownerPlayerId,
      getPersonalCanonDomainKey(personalStore.characterId)
    );
    const writes = [{ key: personalKey, value: JSON.stringify(personalStore) }];
    if (includeWorld) {
      writes.push({ key: WORLD_STORY_STATE_KEY, value: JSON.stringify(worldStore) });
    }
    const res = await this.txGuard.executeAtomicWrites(writes);
    if (res.ok && includeWorld) {
      this.worldCache = worldStore;
    }
    return res;
  }
}
