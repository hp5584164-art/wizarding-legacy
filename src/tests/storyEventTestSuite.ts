import { AIManager } from '../ai/aiManager';
import { MemoryManager } from '../ai/memoryManager';
import { CharacterManager } from '../character/characterManager';
import { GAME_CONFIG } from '../config/systemConfig';
import { NPCDialogueEngine } from '../npc/npcDialogue';
import { NPCManager } from '../npc/npcManager';
import { ProgressionManager } from '../progression/progressionManager';
import { RelationshipManager } from '../relationship/relationshipManager';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { DataManager } from '../storage/dataManager';
import { MemoryStorageAdapter, type StorageAdapter } from '../storage/storageAdapter';
import { evaluateTriggerCondition, transitionEventState } from '../story/eventRules';
import { EventEngine } from '../story/eventEngine';
import { IntegrityTransactionGuard } from '../story/integrityTransactionGuard';
import { STORY_EVENT_CATALOG } from '../story/storyCatalog';
import type { WizardCharacter } from '../types/character';
import type { SimulatedTestResult, AITransportFn, TransportResponse } from '../types/worldEngine';
import { WorldManager } from '../world/worldManager';

function makeMemKeyStore(): KeyStoreBackend {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

function makeChar(ownerId: string, charId: string, name: string, age = 15): WizardCharacter {
  const now = new Date().toISOString();
  return {
    identity: {
      characterId: charId,
      ownerPlayerId: ownerId,
      fullName: name,
      nickname: name,
      birthDate: '2010-03-14',
      startingAge: age,
      gender: 'Nữ',
      pronouns: 'Cô ấy / Nàng',
      originRegion: 'loc_acad_courtyard',
      createdAt: now,
      updatedAt: now,
      status: 'active',
    },
    appearance: {
      hairStyle: 'long_wavy',
      hairColor: 'obsidian',
      eyeColor: 'amber_gold',
      skinTone: 'warm_ivory',
      faceShape: 'oval',
      heightCategory: 'average',
      bodyBuild: 'balanced',
      distinguishingMark: 'none',
      outfitStyle: 'academy_robe',
      overallVibe: 'scholar_mystic',
      customDescription: '',
      portraitConfig: { mode: 'procedural_svg', customPortraitUrl: null },
    },
    background: {
      magicLineage: 'mixed_heritage',
      socialStanding: 'ordinary',
      familyNote: 'Gia đình hiếu học tại Thung Lũng Sương Bạc.',
      homelandDetail: '',
    },
    past: {
      upbringingPlace: 'Thung Lũng Sương Bạc',
      memorableMemory: '',
      importantRelative: '',
      influentialPerson: '',
      pastAchievement: '',
      turningEvent: '',
      pride: '',
      regret: '',
      compiledBiography: '',
    },
    personality: {
      strengths: 'Bình tĩnh, suy luận sắc bén',
      weaknesses: 'Hay suy tư quá mức',
      prominentTraits: 'Kiên định, hiếu kỳ',
      likes: 'Thư tịch cổ, trà thảo mộc',
      dislikes: 'Sự giả dối',
      fears: 'Bị bỏ lại phía sau',
      ambitions: 'Khám phá bí mật học viện',
      personalValues: 'Trung thực và bảo vệ bạn bè',
      stressResponse: 'Tập trung quan sát',
      naturalDescription: 'Điềm đạm nhưng quyết đoán.',
    },
    secrets: {
      personalSecret: { text: '', privacyLevel: 'owner_only' },
      familySecret: { text: '', privacyLevel: 'owner_only' },
      hiddenFromOthers: { text: '', privacyLevel: 'owner_only' },
      undiscoveredTruth: { text: '', privacyLevel: 'owner_only' },
      secretGoal: { text: '', privacyLevel: 'owner_only' },
    },
    seedUsed: null,
    history: [],
  };
}

function makeHarness(options?: {
  adapter?: StorageAdapter;
  transportStatus?: number;
}) {
  const storageAdapter = options?.adapter ?? new MemoryStorageAdapter();
  const keyStore = makeMemKeyStore();
  const apiKeyManager = new APIKeyManager(GAME_CONFIG.STORAGE_KEY, keyStore);
  apiKeyManager.saveApiKey('AIzaSySimulatedPrompt08TestingKey123456789');

  const status = options?.transportStatus ?? 503;
  const transport: AITransportFn = async () =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      text: async () =>
        status === 200
          ? JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          narrativeText:
                            'Ánh trăng bạc lướt qua khung cửa kính Đại Sảnh khi tiếng chuông cổ ngân vang.',
                          ambientHint: 'Mọi ánh nhìn đều hướng về Tháp Chuông.',
                        }),
                      },
                    ],
                  },
                },
              ],
            })
          : JSON.stringify({ error: { message: `HTTP ${status}` } }),
    }) as TransportResponse;

  const dataManager = new DataManager(storageAdapter);
  const memoryManager = new MemoryManager();
  const aiManager = new AIManager({ apiKeyManager, transport });
  const characterManager = new CharacterManager(dataManager, memoryManager);
  const progressionManager = new ProgressionManager(dataManager);
  const worldManager = new WorldManager(dataManager, storageAdapter, aiManager);
  const relationshipManager = new RelationshipManager(dataManager, storageAdapter);
  const aiNpcDialogue = new NPCDialogueEngine(aiManager);
  const npcManager = new NPCManager(
    dataManager,
    storageAdapter,
    worldManager,
    aiNpcDialogue,
    relationshipManager
  );
  const eventEngine = new EventEngine({
    dataManager,
    storageAdapter,
    aiManager,
    worldManager,
    progressionManager,
    npcManager,
    relationshipManager,
  });

  return {
    storageAdapter,
    dataManager,
    aiManager,
    characterManager,
    progressionManager,
    worldManager,
    relationshipManager,
    npcManager,
    eventEngine,
  };
}

export class StoryEventTestRunner {
  private readonly cases: Array<{
    id: string;
    name: string;
    run: () => Promise<string>;
  }> = [
    {
      id: 'E01',
      name: 'E01. Kích hoạt sự kiện đúng điều kiện phức tạp (AND/OR/NOT/Quan hệ)',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e01';
        const char = makeChar(player, 'c_e01', 'Minh Anh');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);

        const eval1 = await h.eventEngine.evaluateEventsAndCatchUp({
          actorPlayerId: player,
          character: char,
        });
        if (!eval1.ok || !eval1.data?.newlyTriggeredEventIds.includes('evt_main_bell_echo')) {
          throw new Error('Không kích hoạt được sự kiện mở đầu evt_main_bell_echo.');
        }

        // Sự kiện quan hệ của Hermione KHÔNG được kích hoạt khi trust < 20
        const beforeRel = await h.eventEngine.loadPersonalStoryStore(player, player, char.identity.characterId);
        if (beforeRel.data?.eventsById['evt_rel_hermione_cipher']) {
          throw new Error('Sự kiện quan hệ Hermione bị kích hoạt sớm khi chưa đủ điều kiện trust >= 20.');
        }

        // Tăng trust Hermione >= 20 -> sự kiện phải kích hoạt
        const hermione = (await h.npcManager.listStaticProfiles()).find(
          (n) => n.npcId === 'npc_hp_hermione'
        )!;
        const wt = await h.worldManager.getWorldTime();
        await h.relationshipManager.applyStoryConsequenceToPair({
          actorPlayerId: player,
          ownerPlayerId: player,
          character: char,
          npc: hermione,
          deltas: { trust: 25, affection: 15 },
          memorySummary: 'Cùng ôn bài tại Thư Viện',
          eventId: 'test_trust',
          locationId: 'loc_acad_library',
          gameMinutes: wt.totalGameMinutes,
          verification: 'direct_witness',
        });

        const eval2 = await h.eventEngine.evaluateEventsAndCatchUp({
          actorPlayerId: player,
          character: char,
        });
        if (!eval2.data?.newlyTriggeredEventIds.includes('evt_rel_hermione_cipher')) {
          throw new Error('Không kích hoạt sự kiện Hermione sau khi đạt trust >= 20.');
        }
        return 'Điều kiện AND/OR/NOT và relationship_metric kiểm soát chính xác thời điểm mở khóa.';
      },
    },
    {
      id: 'E02',
      name: 'E02. Chống kích hoạt lặp vô hạn (cooldown + maxOccurrences)',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e02';
        const char = makeChar(player, 'c_e02', 'Linh Đan');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);

        const first = await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });
        const second = await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });
        if (second.data?.newlyTriggeredEventIds.length !== 0) {
          throw new Error(`Sự kiện bị kích hoạt trùng lặp ở lần quét thứ 2: ${second.data?.newlyTriggeredEventIds.join(',')}`);
        }
        if ((first.data?.newlyTriggeredEventIds.length ?? 0) === 0) {
          throw new Error('Lần đánh giá đầu tiên không mở sự kiện nào.');
        }
        return 'Quét nhiều lượt liên tiếp không gây kích hoạt trùng lặp hoặc spam vô hạn.';
      },
    },
    {
      id: 'E03',
      name: 'E03. State machine chặn chuyển trạng thái sai quy tắc (EXPIRED -> ACTIVE)',
      run: async () => {
        const tpl = STORY_EVENT_CATALOG[0];
        const dummy = {
          eventId: tpl.eventId,
          schemaVersion: 1,
          scope: tpl.scope,
          storyArcId: tpl.storyArcId,
          eventType: tpl.eventType,
          category: tpl.category,
          title: tpl.title,
          description: tpl.description,
          aiEnrichedDescription: null,
          aiEnrichedUsedAI: false,
          participants: [],
          locationId: tpl.locationId,
          startGameMinutes: 100,
          expirationGameMinutes: 200,
          priority: 50,
          currentState: 'EXPIRED' as const,
          occurrences: 1,
          lastTriggeredGameMinutes: 100,
          cooldownUntilGameMinutes: 0,
          chosenChoiceId: null,
          relatedQuestIds: [],
          relatedNpcIds: [],
          relatedRelationshipIds: [],
          worldStateChanges: [],
          playerStateChanges: [],
          history: [],
        };
        const illegal = transitionEventState(dummy, 'ACTIVE', 250, 'Thử hồi sinh trái phép', 'tester');
        if (illegal.ok) {
          throw new Error('State machine đã cho phép EXPIRED -> ACTIVE trái phép!');
        }
        return 'State machine từ chối chính xác phép chuyển EXPIRED -> ACTIVE.';
      },
    },
    {
      id: 'E04',
      name: 'E04. Sự kiện hết hạn đúng thời gian (Offline Catch-Up)',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e04';
        const char = makeChar(player, 'c_e04', 'Gia Huy');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);

        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });
        // Tua đồng hồ thế giới +3 ngày game (> 2880 phút của evt_main_bell_echo)
        await h.worldManager.advanceWorldTimeMinutes(4320);
        const catchup = await h.eventEngine.evaluateEventsAndCatchUp({
          actorPlayerId: player,
          character: char,
        });
        if (!catchup.data?.expiredEventIds.includes('evt_main_bell_echo')) {
          throw new Error('Sự kiện evt_main_bell_echo không chuyển EXPIRED khi quá 48 giờ game.');
        }
        return 'Cơ chế offline catch-up đánh dấu EXPIRED đúng mốc World Clock.';
      },
    },
    {
      id: 'E05',
      name: 'E05. Nhiệm vụ nhiều bước hoạt động đúng (Main Arc 3 chặng)',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e05';
        const char = makeChar(player, 'c_e05', 'Bảo Ngọc');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_bell_echo',
          choiceId: 'choice_bell_report_dumbledore',
          idempotencyKey: 'e05_s1',
        });
        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_archive_breakin',
          choiceId: 'choice_archive_use_pass',
          idempotencyKey: 'e05_s2',
        });
        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_mirror_verdict',
          choiceId: 'choice_verdict_seal_mirror',
          idempotencyKey: 'e05_s3',
        });

        const store = await h.eventEngine.loadPersonalStoryStore(player, player, char.identity.characterId);
        const q = store.data?.questsById['quest_main_silver_bell'];
        if (!q || q.status !== 'completed') {
          throw new Error(`Nhiệm vụ chính chưa hoàn tất đúng: ${q?.status}`);
        }
        if (store.data?.storyArcsById['arc_silver_bell_main']?.unlockedEnding !== 'Kết Cục I: Người Bảo Hộ Ánh Trăng Đen') {
          throw new Error('Chưa mở khóa đúng kết cục cho tuyến truyện chính.');
        }
        return 'Chuỗi sự kiện 3 chặng hoàn thành quest chính và mở khóa kết cục nhánh I.';
      },
    },
    {
      id: 'E06',
      name: 'E06. Nhiệm vụ có nhiều cách hoàn thành (alternativeGroup)',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e06';
        const charA = makeChar(player, 'c_e06a', 'Tuấn Kiệt');
        const charB = makeChar(player, 'c_e06b', 'Thảo Vy');
        for (const ch of [charA, charB]) {
          await h.progressionManager.ensureProgression(player, ch);
          await h.worldManager.ensureCharacterWorldState(player, ch);
          await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: ch });
        }

        // Cách 1: Bảo vệ Harry & Ron
        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: charA,
          eventId: 'evt_academy_yard_dispute',
          choiceId: 'choice_yard_defend_harry',
          idempotencyKey: 'e06_way1',
        });
        // Cách 2: Hòa giải qua Cedric
        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: charB,
          eventId: 'evt_academy_yard_dispute',
          choiceId: 'choice_yard_compromise',
          idempotencyKey: 'e06_way2',
        });

        const sA = await h.eventEngine.loadPersonalStoryStore(player, player, charA.identity.characterId);
        const sB = await h.eventEngine.loadPersonalStoryStore(player, player, charB.identity.characterId);
        if (
          sA.data?.questsById['quest_side_duel_diplomacy']?.status !== 'completed' ||
          sB.data?.questsById['quest_side_duel_diplomacy']?.status !== 'completed'
        ) {
          throw new Error('Một trong hai hướng tiếp cận không hoàn tất được quest.');
        }
        return 'Cả 2 lối đi đối lập (Bảo vệ Harry vs Hòa giải cùng Cedric) đều hoàn thành hợp lệ.';
      },
    },
    {
      id: 'E07',
      name: 'E07. Lựa chọn làm thay đổi dữ liệu thật (Vật phẩm, XP, Bản đồ bí mật)',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e07';
        const char = makeChar(player, 'c_e07', 'Khánh Vân');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_bell_echo',
          choiceId: 'choice_bell_quiet_with_hermione',
          idempotencyKey: 'e07_1',
        });
        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_archive_breakin',
          choiceId: 'choice_archive_sneak_with_vial',
          idempotencyKey: 'e07_2',
        });

        const ws = await h.worldManager.loadCharacterWorldState(player, player, char.identity.characterId);
        const store = await h.eventEngine.loadPersonalStoryStore(player, player, char.identity.characterId);
        if (!ws.data?.unlockedLocationIds.includes('loc_sec_mirror_vault')) {
          throw new Error('Chưa mở khóa địa điểm bí mật loc_sec_mirror_vault trên bản đồ thật.');
        }
        if (!store.data?.inventoryItems.includes('item_mirror_map')) {
          throw new Error('Chưa nhận được vật phẩm item_mirror_map.');
        }
        if (store.data?.inventoryItems.includes('item_silver_dust_vial')) {
          throw new Error('Lọ bụi bạc chưa bị tiêu hao khi giải khóa.');
        }
        return 'Tiêu hao/nhận vật phẩm, cờ cốt truyện và mở khóa khu vực bí mật đều cập nhật thật.';
      },
    },
    {
      id: 'E08',
      name: 'E08. Hậu quả ngắn hạn kích hoạt đúng sau mốc thời gian',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e08';
        const char = makeChar(player, 'c_e08', 'Hoàng Nam');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_academy_yard_dispute',
          choiceId: 'choice_yard_defend_harry',
          idempotencyKey: 'e08_1',
        });

        // Chưa tới 300 phút -> chưa có cờ draco_grudge_active
        const before = await h.eventEngine.loadPersonalStoryStore(player, player, char.identity.characterId);
        if (before.data?.playerFlags['draco_grudge_active']) {
          throw new Error('Hậu quả ngắn hạn kích hoạt quá sớm.');
        }

        await h.worldManager.advanceWorldTimeMinutes(320);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });
        const after = await h.eventEngine.loadPersonalStoryStore(player, player, char.identity.characterId);
        if (!after.data?.playerFlags['draco_grudge_active']) {
          throw new Error('Hậu quả ngắn hạn draco_grudge_active chưa kích hoạt sau 320 phút.');
        }
        return 'Hậu quả ngắn hạn trì hoãn kích hoạt chính xác sau 300 phút game.';
      },
    },
    {
      id: 'E09',
      name: 'E09. Hậu quả dài hạn / ẩn không lộ sớm và tự kích hoạt về sau',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e09';
        const char = makeChar(player, 'c_e09', 'Ngọc Diệp');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_academy_yard_dispute',
          choiceId: 'choice_yard_lie_cover',
          idempotencyKey: 'e09_lie',
        });

        const snapBefore = await h.eventEngine.getPublicWorkspaceSnapshot({
          actorPlayerId: player,
          character: char,
        });
        const decBefore = snapBefore.data?.decisions[0];
        if (!decBefore || decBefore.manifestedOutcomes.length > 0 || decBefore.unresolvedThreadsCount !== 0) {
          throw new Error('Hậu quả ẩn bị rò rỉ ra giao diện công khai trước khi phát sinh!');
        }

        // Qua 480 phút -> Cô McGonagall phát hiện lời nói dối
        await h.worldManager.advanceWorldTimeMinutes(500);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });
        const snapAfter = await h.eventEngine.getPublicWorkspaceSnapshot({
          actorPlayerId: player,
          character: char,
        });
        if (!snapAfter.data?.playerFlags['mcg_caught_yard_lie']) {
          throw new Error('Hậu quả ẩn mcg_caught_yard_lie không kích hoạt sau 500 phút.');
        }
        return 'Hậu quả ẩn được giữ kín trước khi phát sinh và bộc lộ đúng nguyên nhân nói dối về sau.';
      },
    },
    {
      id: 'E10',
      name: 'E10. Sự kiện bỏ lỡ & NPC tự chủ hành động khi người chơi vắng mặt',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e10';
        const char = makeChar(player, 'c_e10', 'Đức Minh');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);

        // Tua qua 70 phút để kích hoạt lời mời Hagrid
        await h.worldManager.advanceWorldTimeMinutes(70);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        // Tua thêm 1500 phút (> 1440 phút thời hạn) mà người chơi không phản hồi
        await h.worldManager.advanceWorldTimeMinutes(1500);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        const store = await h.eventEngine.loadPersonalStoryStore(player, player, char.identity.characterId);
        if (store.data?.eventsById['evt_npc_hagrid_invitation']?.currentState !== 'EXPIRED') {
          throw new Error('Lời mời Hagrid chưa chuyển sang EXPIRED.');
        }
        if (!store.data?.personalWorldFlags['forest_creature_rescued_autonomously']) {
          throw new Error('Hagrid không tự động xử lý sự kiện khi người chơi vắng mặt.');
        }
        if (!store.data?.eventsById['evt_npc_hagrid_aftermath']) {
          throw new Error('Sự kiện hậu quả thay thế evt_npc_hagrid_aftermath chưa mở.');
        }
        return 'Khi người chơi bỏ lỡ, Hagrid & Huyền Trang tự giải cứu ở Bìa Rừng và mở nhánh hậu quả.';
      },
    },
    {
      id: 'E11',
      name: 'E11. Quan hệ & ký ức NPC cập nhật đồng bộ theo sự kiện',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e11';
        const char = makeChar(player, 'c_e11', 'Quỳnh Chi');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_academy_yard_dispute',
          choiceId: 'choice_yard_defend_harry',
          idempotencyKey: 'e11_1',
        });

        const wt = await h.worldManager.getWorldTime();
        const harryCtx = await h.relationshipManager.buildDialogueContext({
          actorPlayerId: player,
          ownerPlayerId: player,
          characterId: char.identity.characterId,
          npcId: 'npc_hp_harry',
          currentGameMinutes: wt.totalGameMinutes,
        });
        const dracoCtx = await h.relationshipManager.buildDialogueContext({
          actorPlayerId: player,
          ownerPlayerId: player,
          characterId: char.identity.characterId,
          npcId: 'npc_hp_draco',
          currentGameMinutes: wt.totalGameMinutes,
        });
        if (!harryCtx || harryCtx.metrics.affection <= 0 || !dracoCtx || dracoCtx.metrics.rivalry <= 0) {
          throw new Error('Chỉ số quan hệ của Harry và Draco chưa phản ánh đúng sự kiện Sân Tập.');
        }
        const harryMem = await h.npcManager.loadNpcMemory('npc_hp_harry');
        if (!harryMem.episodic.some((m) => m.summary.includes('Draco'))) {
          throw new Error('Ký ức episodic của Harry chưa ghi nhận sự kiện.');
        }
        return 'Quan hệ 2 phía (Harry +, Draco rivalry +) và ký ức NPC cập nhật khớp sự kiện.';
      },
    },
    {
      id: 'E12',
      name: 'E12. NPC không biết thông tin sự kiện chưa tiếp cận (chống toàn tri)',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e12';
        const char = makeChar(player, 'c_e12', 'Hải Đăng');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_academy_yard_dispute',
          choiceId: 'choice_yard_defend_harry',
          idempotencyKey: 'e12_1',
        });

        const wt = await h.worldManager.getWorldTime();
        const relStore = await h.relationshipManager.loadCharacterRelationshipStore(
          player,
          player,
          char.identity.characterId,
          wt.totalGameMinutes
        );
        const cedricRumors = relStore.data?.rumorsHeardByNpc['npc_hp_cedric'] ?? [];
        const rosmertaRumors = relStore.data?.rumorsHeardByNpc['npc_hp_rosmerta'] ?? [];
        if (cedricRumors.length === 0) {
          throw new Error('Nhân chứng tại chỗ Cedric không nhận được tin đồn.');
        }
        if (rosmertaRumors.length > 0) {
          throw new Error('Bà Rosmerta ở thị trấn tự dưng biết vụ Sân Tập dù không có mặt!');
        }
        return 'Tin đồn chỉ truyền tới nhân chứng xác định, NPC ngoài vùng không bị toàn tri.';
      },
    },
    {
      id: 'E13',
      name: 'E13. Decision Journal lưu lịch sử bất biến (trước/sau)',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e13';
        const char = makeChar(player, 'c_e13', 'Mai Phương');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_bell_echo',
          choiceId: 'choice_bell_report_dumbledore',
          idempotencyKey: 'e13_1',
        });
        await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_academy_yard_dispute',
          choiceId: 'choice_yard_compromise',
          idempotencyKey: 'e13_2',
        });

        const store = await h.eventEngine.loadPersonalStoryStore(player, player, char.identity.characterId);
        if (store.data?.decisionJournal.length !== 2) {
          throw new Error(`Số bản ghi Decision Journal sai: ${store.data?.decisionJournal.length}`);
        }
        const firstDec = store.data.decisionJournal[0];
        if (firstDec.worldStateBefore.reputation !== 0 || firstDec.worldStateAfter.reputation !== 8) {
          throw new Error('worldStateBefore / worldStateAfter không khớp thực tế.');
        }
        return 'Decision Journal giữ nguyên 2 quyết định liên tiếp kèm trạng thái trước/sau chuẩn xác.';
      },
    },
    {
      id: 'E14',
      name: 'E14. Phân tách Personal vs Shared World State & chống sửa trái phép',
      run: async () => {
        const h = makeHarness();
        const p1 = 'p1_e14';
        const p2 = 'p2_e14';
        const c1 = makeChar(p1, 'c1_e14', 'Người Chơi 1');
        const c2 = makeChar(p2, 'c2_e14', 'Người Chơi 2');
        await h.progressionManager.ensureProgression(p1, c1);
        await h.progressionManager.ensureProgression(p2, c2);
        await h.worldManager.ensureCharacterWorldState(p1, c1);
        await h.worldManager.ensureCharacterWorldState(p2, c2);

        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: p1, character: c1 });
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: p2, character: c2 });

        // Sự kiện cá nhân không làm đổi SharedWorldState
        await h.eventEngine.submitEventChoice({
          actorPlayerId: p1,
          character: c1,
          eventId: 'evt_main_bell_echo',
          choiceId: 'choice_bell_report_dumbledore',
          idempotencyKey: 'e14_personal',
        });
        const sharedAfterPersonal = await h.eventEngine.loadSharedWorldStore();
        if (sharedAfterPersonal.sharedFlags['academy_investigation_official']) {
          throw new Error('Lựa chọn cá nhân làm rò rỉ sang SharedWorldState!');
        }

        // Chặn p2 gửi lựa chọn cho nhân vật của p1
        const crossTry = await h.eventEngine.submitEventChoice({
          actorPlayerId: p2,
          character: c1,
          eventId: 'evt_world_community_starfall',
          choiceId: 'choice_comm_channel_ward',
        });
        if (crossTry.ok) {
          throw new Error('Không chặn được truy cập trái phép từ người chơi khác!');
        }

        // Cả 2 người chơi đóng góp hợp lệ vào sự kiện cộng đồng chung
        await h.eventEngine.submitEventChoice({
          actorPlayerId: p1,
          character: c1,
          eventId: 'evt_world_community_starfall',
          choiceId: 'choice_comm_channel_ward',
          idempotencyKey: 'e14_comm_p1',
        });
        await h.eventEngine.submitEventChoice({
          actorPlayerId: p2,
          character: c2,
          eventId: 'evt_world_community_starfall',
          choiceId: 'choice_comm_channel_ward',
          idempotencyKey: 'e14_comm_p2',
        });
        const sharedFinal = await h.eventEngine.loadSharedWorldStore();
        const score = sharedFinal.communityProgressByEventId['evt_world_community_starfall']?.totalScore ?? 0;
        if (score !== 50) {
          throw new Error(`Điểm cộng đồng chung không cộng dồn đúng: ${score}`);
        }
        return 'Personal State cô lập hoàn toàn và Shared Community Event cộng dồn 50đ từ 2 người chơi.';
      },
    },
    {
      id: 'E15',
      name: 'E15. Đồng thời, Idempotency Key & Chặn client tự gửi hậu quả giả mạo',
      run: async () => {
        const h = makeHarness();
        const player = 'p1_e15';
        const char = makeChar(player, 'c_e15', 'Trọng Nhân');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        // Chặn client tiêm hậu quả giả mạo
        const forged = await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_bell_echo',
          choiceId: 'choice_bell_report_dumbledore',
          clientCustomConsequences: [{ reputationDelta: 9999 }],
        });
        if (forged.ok) {
          throw new Error('Không chặn được gói tin client tự tiêm hậu quả tùy ý!');
        }

        // Hai thao tác đồng thời + retry cùng idempotencyKey
        const [r1, r2] = await Promise.all([
          h.eventEngine.submitEventChoice({
            actorPlayerId: player,
            character: char,
            eventId: 'evt_main_bell_echo',
            choiceId: 'choice_bell_report_dumbledore',
            idempotencyKey: 'idem_same_key_1',
          }),
          h.eventEngine.submitEventChoice({
            actorPlayerId: player,
            character: char,
            eventId: 'evt_main_bell_echo',
            choiceId: 'choice_bell_report_dumbledore',
            idempotencyKey: 'idem_same_key_1',
          }),
        ]);
        if (!r1.ok || r2.ok || !r2.duplicateIdempotent) {
          throw new Error('Cơ chế mutex + idempotency không chặn được yêu cầu gửi lặp đồng thời.');
        }

        const store = await h.eventEngine.loadPersonalStoryStore(player, player, char.identity.characterId);
        if (store.data?.reputation !== 8) {
          throw new Error(`Danh tiếng bị cộng trùng lặp: ${store.data?.reputation}`);
        }
        return 'Chặn hậu quả giả mạo từ client, chống gửi lặp idempotency và tuần tự hóa ghi đồng thời.';
      },
    },
    {
      id: 'E16',
      name: 'E16. Bền vững khi tải lại, Rollback Transaction & Khôi phục JSON lỗi',
      run: async () => {
        const sharedMem = new MemoryStorageAdapter();
        const h1 = makeHarness({ adapter: sharedMem });
        const player = 'p1_e16';
        const char = makeChar(player, 'c_e16', 'Thanh Tâm');
        await h1.progressionManager.ensureProgression(player, char);
        await h1.worldManager.ensureCharacterWorldState(player, char);
        await h1.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });
        await h1.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_bell_echo',
          choiceId: 'choice_bell_report_dumbledore',
          idempotencyKey: 'e16_save',
        });

        // Mô phỏng tải lại trang bằng instance EventEngine mới đọc cùng storage
        const h2 = makeHarness({ adapter: sharedMem });
        const reloaded = await h2.eventEngine.loadPersonalStoryStore(player, player, char.identity.characterId);
        if (reloaded.data?.decisionJournal.length !== 1) {
          throw new Error('Dữ liệu Decision Journal bị mất sau khi tải lại.');
        }

        // Kiểm tra Rollback nguyên tử khi ghi khóa thứ 2 thất bại
        const guard = new IntegrityTransactionGuard({
          ...sharedMem,
          isAvailable: () => true,
          getInfo: () => sharedMem.getInfo(),
          getItem: (k) => sharedMem.getItem(k),
          removeItem: (k) => sharedMem.removeItem(k),
          listKeys: (p) => sharedMem.listKeys(p),
          setItem: async (k, v) => {
            if (k === 'fail_key') return { ok: false, error: 'Mô phỏng lỗi ổ đĩa' };
            return sharedMem.setItem(k, v);
          },
        });
        await sharedMem.setItem('safe_key', 'original_val');
        const tx = await guard.executeAtomicWrites([
          { key: 'safe_key', value: 'mutated_val' },
          { key: 'fail_key', value: 'x' },
        ]);
        const afterRollback = await sharedMem.getItem('safe_key');
        if (tx.ok || afterRollback.data !== 'original_val') {
          throw new Error('Transaction rollback thất bại khi ghi khóa thứ 2 bị lỗi.');
        }

        // Kiểm tra phục hồi JSON hỏng
        await sharedMem.setItem(
          `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:${player}:char_story_events_v1:corrupt_c`,
          '{bad-json'
        );
        const rec = await h2.eventEngine.loadPersonalStoryStore(player, player, 'corrupt_c');
        if (!rec.ok || !rec.data) {
          throw new Error('Không khôi phục được store khi JSON bị hỏng.');
        }
        return 'Dữ liệu bền vững qua reload, rollback transaction nguyên tử và khôi phục an toàn JSON lỗi.';
      },
    },
    {
      id: 'E17',
      name: 'E17. AI lỗi (HTTP 503) không làm Event Engine ngừng hoạt động',
      run: async () => {
        const h = makeHarness({ transportStatus: 503 });
        const player = 'p1_e17';
        const char = makeChar(player, 'c_e17', 'Phương Thảo');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        const enrich = await h.eventEngine.enrichEventDescriptionWithAI({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_bell_echo',
          allowAICall: true,
        });
        if (!enrich.ok || !enrich.data || enrich.data.usedAI) {
          throw new Error('Không dùng đúng đường fallback khi Gemini 503.');
        }

        const choiceRes = await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_bell_echo',
          choiceId: 'choice_bell_report_dumbledore',
          idempotencyKey: 'e17_1',
        });
        if (!choiceRes.ok) {
          throw new Error('Event Engine bị kẹt khi AI trả lỗi 503.');
        }
        return 'Khi Gemini 503, StoryNarrator dùng bản dẫn chuyện dự phòng và Event Engine chạy trọn vẹn.';
      },
    },
    {
      id: 'E18',
      name: 'E18. Hệ thống vận hành trơn tru với 0 lượt AI khi quota bị tạm dừng',
      run: async () => {
        const h = makeHarness({ transportStatus: 429 });
        const player = 'p1_e18';
        const char = makeChar(player, 'c_e18', 'Anh Quân');
        await h.progressionManager.ensureProgression(player, char);
        await h.worldManager.ensureCharacterWorldState(player, char);
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: player, character: char });

        // Kích hoạt tạm dừng quota bằng 1 lần thử enrich gặp 429
        await h.eventEngine.enrichEventDescriptionWithAI({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_bell_echo',
          allowAICall: true,
        });

        const callsBefore = h.aiManager.getUsageStats().totalRequests;
        const c1 = await h.eventEngine.submitEventChoice({
          actorPlayerId: player,
          character: char,
          eventId: 'evt_main_bell_echo',
          choiceId: 'choice_bell_report_dumbledore',
          idempotencyKey: 'e18_1',
        });
        const callsAfter = h.aiManager.getUsageStats().totalRequests;
        if (!c1.ok || callsAfter !== callsBefore) {
          throw new Error('Luồng sự kiện/lựa chọn gọi AI trái phép khi quota đang tạm dừng!');
        }
        return 'Toàn bộ Event/Quest/Choice/Consequence chạy với 0 lượt gọi AI khi quota bị giới hạn.';
      },
    },
  ];

  getInitialCases(): SimulatedTestResult[] {
    return this.cases.map((c) => ({
      id: c.id,
      name: c.name,
      category: 'Sự kiện & Cốt truyện (Prompt 08)',
      status: 'pending',
      durationMs: 0,
      detail: 'Chờ thực thi...',
    }));
  }

  async runAll(
    onProgress: (results: SimulatedTestResult[]) => void
  ): Promise<SimulatedTestResult[]> {
    const results = this.getInitialCases();
    onProgress(results);

    for (let i = 0; i < this.cases.length; i += 1) {
      const c = this.cases[i];
      const t0 = Date.now();
      try {
        const detail = await c.run();
        results[i] = {
          ...results[i],
          status: 'passed',
          durationMs: Math.max(1, Date.now() - t0),
          detail,
        };
      } catch (err) {
        results[i] = {
          ...results[i],
          status: 'failed',
          durationMs: Math.max(1, Date.now() - t0),
          detail: err instanceof Error ? err.message : 'Lỗi không xác định.',
        };
      }
      onProgress([...results]);
    }
    return results;
  }
}

void evaluateTriggerCondition;
