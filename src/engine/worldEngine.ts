import { GAME_CONFIG } from '../config/systemConfig';
import { MemoryManager } from '../ai/memoryManager';
import { AIManager } from '../ai/aiManager';
import { AICharacterWriter } from '../character/aiCharacterWriter';
import { CharacterManager } from '../character/characterManager';
import { NPCDialogueEngine } from '../npc/npcDialogue';
import { NPCManager } from '../npc/npcManager';
import { AIProgressionNarrator } from '../progression/aiProgressionNarrator';
import { ProgressionManager } from '../progression/progressionManager';
import { RelationshipManager } from '../relationship/relationshipManager';
import { EventEngine } from '../story/eventEngine';
import { CanonStoryEngine } from '../story/canonStoryEngine';
import { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import { LoreEngine } from '../lore/loreEngine';
import { TimelineBranchEngine } from '../destiny/timelineBranchEngine';
import { PastLivesEngine } from '../pastLives/pastLivesEngine';
import { Chronicles1991Engine } from '../chronicles1991/chronicles1991Engine';
import { MultiplayerClient } from '../multiplayer/multiplayerClient';
import { APIKeyManager } from '../storage/apiKeyManager';
import { DataManager } from '../storage/dataManager';
import { LocalStorageAdapter, type StorageAdapter } from '../storage/storageAdapter';
import type { WizardCharacter } from '../types/character';
import type { CharacterProgression } from '../types/progression';
import type {
  AIResponseResult,
  PlayerRecord,
  StorageOperationResult,
  SystemDiagnosticSnapshot,
  SystemState,
} from '../types/worldEngine';
import type { MultiplayerWorldAdapter, WorldEntityPresence } from '../types/worldMap';
import { LocalMultiplayerStubAdapter, WorldManager } from '../world/worldManager';

export interface WorldEngineOptions {
  storageAdapter?: StorageAdapter;
  apiKeyManager?: APIKeyManager;
}

/**
 * WorldEngine — Trung tâm điều phối nền tảng của WIZARDING LEGACY.
 * - Quản lý trạng thái hệ thống thống nhất.
 * - Kết nối DataManager, MemoryManager, APIKeyManager, AIManager, CharacterManager, AICharacterWriter, ProgressionManager, AIProgressionNarrator, WorldManager, NPCManager và LoreEngine.
 * - Tách biệt rõ tác vụ tính toán cục bộ (không gọi AI) với tác vụ cần trí tuệ AI.
 * - Cô lập lỗi giữa các module để ứng dụng không sập khi AI hoặc lưu trữ gặp sự cố.
 */
export class WorldEngine {
  readonly apiKeyManager: APIKeyManager;
  readonly storageAdapter: StorageAdapter;
  readonly dataManager: DataManager;
  readonly memoryManager: MemoryManager;
  readonly aiManager: AIManager;
  readonly characterManager: CharacterManager;
  readonly aiCharacterWriter: AICharacterWriter;
  readonly progressionManager: ProgressionManager;
  readonly aiProgressionNarrator: AIProgressionNarrator;
  readonly worldManager: WorldManager;
  readonly aiNpcDialogue: NPCDialogueEngine;
  readonly relationshipManager: RelationshipManager;
  readonly npcManager: NPCManager;
  readonly eventEngine: EventEngine;
  readonly canonStoryEngine: CanonStoryEngine;
  readonly livingWorldEngine: LivingWorldEngine;
  readonly loreEngine: LoreEngine;
  readonly timelineBranchEngine: TimelineBranchEngine;
  readonly pastLivesEngine: PastLivesEngine;
  readonly chronicles1991Engine: Chronicles1991Engine;
  readonly multiplayerClient: MultiplayerClient;

  private systemState: SystemState = 'NO_API_KEY';
  private activeAbortController: AbortController | null = null;
  private initialized = false;
  private activePlayer: PlayerRecord | null = null;
  private listeners = new Set<(snapshot: SystemDiagnosticSnapshot) => void>();

  private notification: SystemDiagnosticSnapshot['notification'] = {
    tone: 'info',
    title: 'Sẵn sàng tiếp nhận chìa khóa phép thuật',
    detail: 'Nhập Gemini API Key của bạn bên dưới để xác thực kết nối thực tế.',
  };

  constructor(options?: WorldEngineOptions) {
    this.storageAdapter = options?.storageAdapter ?? new LocalStorageAdapter();
    this.apiKeyManager = options?.apiKeyManager ?? new APIKeyManager();
    this.dataManager = new DataManager(this.storageAdapter);
    this.memoryManager = new MemoryManager();
    this.aiManager = new AIManager({
      apiKeyManager: this.apiKeyManager,
    });
    this.characterManager = new CharacterManager(this.dataManager, this.memoryManager);
    this.aiCharacterWriter = new AICharacterWriter(this.aiManager);
    this.progressionManager = new ProgressionManager(this.dataManager);
    this.aiProgressionNarrator = new AIProgressionNarrator(this.aiManager);
    this.multiplayerClient = new MultiplayerClient();
    const localStub = new LocalMultiplayerStubAdapter();
    const compositeAdapter: MultiplayerWorldAdapter = {
      mode: 'local_single_client_ready',
      getClockSourceLabel: () =>
        this.multiplayerClient.isAuthenticated()
          ? this.multiplayerClient.getClockSourceLabel()
          : localStub.getClockSourceLabel(),
      listEntitiesAtLocation: (locationId: string): WorldEntityPresence[] => {
        const base = localStub.listEntitiesAtLocation(locationId);
        const live = this.multiplayerClient.listEntitiesAtLocation(locationId);
        const seen = new Set(base.map((e) => e.entityId));
        return [...base, ...live.filter((e) => !seen.has(e.entityId))];
      },
      broadcastPlayerMove: async (presence: WorldEntityPresence) => {
        await localStub.broadcastPlayerMove(presence);
        await this.multiplayerClient.broadcastPlayerMove(presence);
      },
    };
    this.worldManager = new WorldManager(
      this.dataManager,
      this.storageAdapter,
      this.aiManager,
      compositeAdapter
    );
    this.aiNpcDialogue = new NPCDialogueEngine(this.aiManager);
    this.relationshipManager = new RelationshipManager(this.dataManager, this.storageAdapter);
    this.npcManager = new NPCManager(
      this.dataManager,
      this.storageAdapter,
      this.worldManager,
      this.aiNpcDialogue,
      this.relationshipManager
    );
    this.eventEngine = new EventEngine({
      dataManager: this.dataManager,
      storageAdapter: this.storageAdapter,
      aiManager: this.aiManager,
      worldManager: this.worldManager,
      progressionManager: this.progressionManager,
      npcManager: this.npcManager,
      relationshipManager: this.relationshipManager,
    });
    this.livingWorldEngine = new LivingWorldEngine({
      dataManager: this.dataManager,
      storageAdapter: this.storageAdapter,
      aiManager: this.aiManager,
      worldManager: this.worldManager,
      npcManager: this.npcManager,
      relationshipManager: this.relationshipManager,
      eventEngine: this.eventEngine,
    });
    this.loreEngine = new LoreEngine({
      dataManager: this.dataManager,
      storageAdapter: this.storageAdapter,
      aiManager: this.aiManager,
      worldManager: this.worldManager,
      npcManager: this.npcManager,
      relationshipManager: this.relationshipManager,
      progressionManager: this.progressionManager,
      eventEngine: this.eventEngine,
      livingWorldEngine: this.livingWorldEngine,
    });
    this.canonStoryEngine = new CanonStoryEngine({
      dataManager: this.dataManager,
      storageAdapter: this.storageAdapter,
      aiManager: this.aiManager,
      worldManager: this.worldManager,
      progressionManager: this.progressionManager,
      npcManager: this.npcManager,
      relationshipManager: this.relationshipManager,
      eventEngine: this.eventEngine,
      livingWorldEngine: this.livingWorldEngine,
      loreEngine: this.loreEngine,
    });
    this.timelineBranchEngine = new TimelineBranchEngine({
      dataManager: this.dataManager,
      storageAdapter: this.storageAdapter,
      aiManager: this.aiManager,
      worldManager: this.worldManager,
      progressionManager: this.progressionManager,
      npcManager: this.npcManager,
      relationshipManager: this.relationshipManager,
      livingWorldEngine: this.livingWorldEngine,
      loreEngine: this.loreEngine,
    });
    this.pastLivesEngine = new PastLivesEngine({
      dataManager: this.dataManager,
      storageAdapter: this.storageAdapter,
      aiManager: this.aiManager,
      worldManager: this.worldManager,
      characterManager: this.characterManager,
      progressionManager: this.progressionManager,
      loreEngine: this.loreEngine,
      livingWorldEngine: this.livingWorldEngine,
      timelineBranchEngine: this.timelineBranchEngine,
    });
    this.chronicles1991Engine = new Chronicles1991Engine({
      apiKeyManager: this.apiKeyManager,
      dataManager: this.dataManager,
      storageAdapter: this.storageAdapter,
      aiManager: this.aiManager,
      characterManager: this.characterManager,
      progressionManager: this.progressionManager,
      worldManager: this.worldManager,
      loreEngine: this.loreEngine,
      livingWorldEngine: this.livingWorldEngine,
      timelineBranchEngine: this.timelineBranchEngine,
    });
    this.worldManager.setLivingLocationOverridesResolver((actorId, charId) =>
      this.livingWorldEngine.getLivingLocationOverrides(actorId, charId)
    );
    this.eventEngine.setOnChoiceSubmittedCallback(async (payload) => {
      try {
        await this.livingWorldEngine.applyStoryDecisionImpact(payload);
      } finally {
        await this.loreEngine.onStoryDecisionSubmitted(payload);
      }
    });
    this.canonStoryEngine.setOnChoiceSubmittedCallback(async (payload, ctx) => {
      await this.timelineBranchEngine.recordStoryChoiceIntoTimeline({
        actorPlayerId: ctx.actorPlayerId,
        character: ctx.character,
        payload,
        nowMs: ctx.nowMs,
      });
    });

    this.aiManager.subscribe(() => this.emitSnapshot());
  }

  subscribe(listener: (snapshot: SystemDiagnosticSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitSnapshot(): void {
    const snapshot = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch {
        // Không để lỗi giao diện làm gián đoạn World Engine
      }
    });
  }

  /**
   * Khởi động World Engine khi tải trang:
   * - Đọc API Key đã lưu (nếu có) và đặt trạng thái API_KEY_SAVED.
   * - Khởi tạo định danh người chơi cục bộ qua DataManager.
   * - TUYỆT ĐỐI KHÔNG tự động gọi Gemini API khi vừa mở trang.
   */
  async initialize(): Promise<SystemDiagnosticSnapshot> {
    if (this.initialized) {
      return this.getSnapshot();
    }
    this.initialized = true;

    try {
      const playerRes = await this.dataManager.initializeActivePlayer();
      if (playerRes.data) {
        this.activePlayer = playerRes.data;
      }
    } catch {
      // Vẫn cho phép cổng kết nối hoạt động ngay cả khi hồ sơ phụ gặp lỗi
    }

    const storageOk = this.apiKeyManager.checkStorageAvailability();
    const existingKey = this.apiKeyManager.loadApiKey();

    if (!storageOk) {
      this.systemState = 'NO_API_KEY';
      this.notification = {
        tone: 'error',
        title: 'Bộ nhớ localStorage không khả dụng',
        detail:
          'Trình duyệt đang chặn lưu trữ cục bộ. Bạn vẫn có thể nhập API Key để kiểm tra kết nối trong phiên này.',
      };
    } else if (existingKey) {
      this.systemState = 'API_KEY_SAVED';
      this.notification = {
        tone: 'info',
        title: 'Đã tìm thấy API Key lưu trên thiết bị',
        detail:
          'Nhấn "KẾT NỐI VÀ BẮT ĐẦU" để xác nhận cổng phép thuật cho phiên hiện tại.',
      };
    } else {
      this.systemState = 'NO_API_KEY';
      this.notification = {
        tone: 'info',
        title: 'Sẵn sàng tiếp nhận chìa khóa phép thuật',
        detail:
          'Nhập Gemini API Key của bạn vào ô bên dưới và nhấn "KẾT NỐI VÀ BẮT ĐẦU".',
      };
    }

    this.emitSnapshot();
    return this.getSnapshot();
  }

  setNotification(
    tone: SystemDiagnosticSnapshot['notification']['tone'],
    title: string,
    detail: string
  ): void {
    this.notification = { tone, title, detail };
    this.emitSnapshot();
  }

  /**
   * Kết nối và xác thực API Key thực tế qua AIManager.
   * Chỉ lưu API Key khi nhận được phản hồi hợp lệ từ Gemini.
   */
  async connectWithApiKey(rawInputKey: string | null): Promise<AIResponseResult> {
    if (this.systemState === 'CONNECTING') {
      return {
        ok: false,
        requestId: 'busy',
        text: '',
        finishReason: null,
        fromCache: false,
        deduplicated: true,
        attempts: 0,
        durationMs: 0,
        error: {
          category: 'VALIDATION_ERROR',
          httpStatus: null,
          retryable: false,
          requiresUserConfirmation: false,
          userTitle: 'Đang có yêu cầu kết nối chạy',
          userMessage: 'Vui lòng chờ yêu cầu hiện tại hoàn tất hoặc nhấn hủy.',
        },
      };
    }

    const savedKey = this.apiKeyManager.loadApiKey();
    const candidateKey =
      rawInputKey && rawInputKey.trim().length > 0 ? rawInputKey : savedKey;

    const validation = this.apiKeyManager.validateApiKey(candidateKey ?? '');
    if (!validation.valid) {
      this.systemState = 'CONNECTION_ERROR';
      this.notification = {
        tone: 'error',
        title: 'Chìa khóa phép thuật chưa hợp lệ',
        detail: validation.message,
      };
      this.emitSnapshot();
      return {
        ok: false,
        requestId: 'invalid_input',
        text: '',
        finishReason: null,
        fromCache: false,
        deduplicated: false,
        attempts: 0,
        durationMs: 0,
        error: {
          category: 'VALIDATION_ERROR',
          httpStatus: null,
          retryable: false,
          requiresUserConfirmation: true,
          userTitle: 'Chìa khóa phép thuật chưa hợp lệ',
          userMessage: validation.message,
        },
      };
    }

    this.activeAbortController = new AbortController();
    this.systemState = 'CONNECTING';
    this.notification = {
      tone: 'loading',
      title: 'Đang kết nối với thế giới phép thuật...',
      detail: 'Yêu cầu xác thực đã được đưa qua AI Manager và hàng đợi bảo vệ.',
    };
    this.emitSnapshot();

    const playerId = this.dataManager.getActivePlayerId();
    const result = await this.aiManager.testConnection(
      playerId,
      validation.sanitizedKey,
      this.activeAbortController.signal
    );

    this.activeAbortController = null;

    if (result.aborted) {
      this.systemState = this.apiKeyManager.loadApiKey() ? 'API_KEY_SAVED' : 'NO_API_KEY';
      this.notification = {
        tone: 'info',
        title: 'Đã hủy yêu cầu kết nối',
        detail: 'Bạn có thể kiểm tra lại khóa hoặc kết nối bất cứ lúc nào.',
      };
      this.emitSnapshot();
      return result;
    }

    if (result.ok) {
      const saveRes = this.apiKeyManager.saveApiKey(validation.sanitizedKey);
      this.systemState = 'AI_CONNECTION_READY';
      this.notification = saveRes.ok
        ? {
            tone: 'success',
            title: '✨ KẾT NỐI THÀNH CÔNG! Trí tuệ phép thuật đã sẵn sàng.',
            detail: `Phản hồi xác thực từ Gemini: "${result.text}"`,
          }
        : {
            tone: 'success',
            title: '✨ KẾT NỐI THÀNH CÔNG! Trí tuệ phép thuật đã sẵn sàng.',
            detail: `Lưu ý bộ nhớ: ${saveRes.error}`,
          };
      this.emitSnapshot();
      return result;
    }

    this.systemState = 'CONNECTION_ERROR';
    const err = result.error;
    this.notification = {
      tone: 'error',
      title: err?.userTitle || 'Không thể kết nối. Vui lòng thử lại sau.',
      detail:
        err?.userMessage ||
        'Kết nối bị gián đoạn. Hãy kiểm tra chìa khóa phép thuật hoặc thử lại sau ít phút.',
    };
    this.emitSnapshot();
    return result;
  }

  cancelActiveConnection(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
    }
    this.aiManager.cancelAllRequests();
  }

  deleteSavedApiKey(): { ok: boolean; error?: string } {
    if (this.systemState === 'CONNECTING') {
      return {
        ok: false,
        error: 'Không thể xóa API Key trong khi đang kết nối.',
      };
    }

    const res = this.apiKeyManager.deleteApiKey();
    if (!res.ok) {
      this.notification = {
        tone: 'error',
        title: 'Không thể xóa API Key',
        detail: res.error || 'Đã xảy ra lỗi khi xóa khóa.',
      };
      this.emitSnapshot();
      return res;
    }

    this.aiManager.confirmAfterQuotaPause();
    this.aiManager.cache.invalidatePlayer(this.dataManager.getActivePlayerId());
    this.systemState = 'NO_API_KEY';
    this.notification = {
      tone: 'info',
      title: 'Đã xóa API Key khỏi thiết bị',
      detail: 'Nhập hoặc dán một Gemini API Key mới để kết nối lại với cổng phép thuật.',
    };
    this.emitSnapshot();
    return { ok: true };
  }

  clearAICache(): void {
    this.aiManager.cache.clearAll();
    this.emitSnapshot();
  }

  /**
   * Thao tác cục bộ không tiêu tốn quota AI (ví dụ tính toán trạng thái, lọc dữ liệu cục bộ).
   */
  computeLocalStatusSummary(): {
    playerId: string;
    sessionCount: number;
    cachedEntries: number;
  } {
    return {
      playerId: this.dataManager.getActivePlayerId(),
      sessionCount: this.activePlayer?.sessionCount ?? 1,
      cachedEntries: this.aiManager.cache.getStats().entryCount,
    };
  }

  /**
   * Đảm bảo nhân vật luôn có hồ sơ năng lực & tiến trình hợp lệ (0 lượt gọi AI).
   */
  async ensureCharacterProgression(
    character: WizardCharacter
  ): Promise<StorageOperationResult<CharacterProgression>> {
    const playerId = this.dataManager.getActivePlayerId();
    const res = await this.progressionManager.ensureProgression(playerId, character);
    if (res.ok && res.data) {
      this.syncProgressionToMemory(res.data);
    }
    return res;
  }

  syncProgressionToMemory(progression: CharacterProgression): void {
    const existing =
      this.memoryManager.getLayersSnapshot(progression.ownerPlayerId).characterData ?? {};
    this.memoryManager.setCharacterSnapshot(progression.ownerPlayerId, {
      ...existing,
      characterId: progression.characterId,
      overallLevel: progression.overallLevel,
      magicalPotential: progression.magicCapabilities.magicalPotential.currentValue,
      magicalControl: progression.magicCapabilities.magicalControl.currentValue,
      aptitudeNames: progression.aptitudes.map((a) => a.name).join(', '),
      unlockedSkillCount: progression.skills.filter((s) => s.unlocked).length,
    });
  }

  getSnapshot(): SystemDiagnosticSnapshot {
    const savedKey = this.apiKeyManager.loadApiKey();
    return {
      systemState: this.systemState,
      providerId: GAME_CONFIG.API_PROVIDER,
      model: GAME_CONFIG.API_MODEL,
      hasSavedKey: Boolean(savedKey),
      maskedKey: this.apiKeyManager.maskApiKey(savedKey),
      storageAvailable: this.apiKeyManager.isStorageAvailable(),
      storageAdapterInfo: this.dataManager.getAdapterInfo(),
      activePlayerId: this.dataManager.getActivePlayerId(),
      quotaPaused: this.aiManager.isQuotaPaused(),
      quotaPauseReason: this.aiManager.getQuotaPauseReason(),
      queue: this.aiManager.getQueueSnapshot(),
      cache: this.aiManager.cache.getStats(),
      usage: this.aiManager.getUsageStats(),
      notification: { ...this.notification },
    };
  }
}
