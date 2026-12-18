import { AIManager } from '../ai/aiManager';
import { MemoryManager } from '../ai/memoryManager';
import { CharacterManager } from '../character/characterManager';
import { GAME_CONFIG } from '../config/systemConfig';
import { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import { NPCDialogueEngine } from '../npc/npcDialogue';
import { NPCManager } from '../npc/npcManager';
import { ProgressionManager } from '../progression/progressionManager';
import { RelationshipManager } from '../relationship/relationshipManager';
import { makeDirectionalKey } from '../relationship/relationshipRules';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { DataManager } from '../storage/dataManager';
import { MemoryStorageAdapter, type StorageAdapter } from '../storage/storageAdapter';
import { EventEngine } from '../story/eventEngine';
import type { WizardCharacter } from '../types/character';
import type { AITransportFn, SimulatedTestResult, TransportResponse } from '../types/worldEngine';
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
      familyNote: 'Xuất thân Thung Lũng Sương Bạc.',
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
      weaknesses: 'Thận trọng quá mức',
      prominentTraits: 'Kiên định, hiếu kỳ',
      likes: 'Thư tịch cổ, trà thảo mộc',
      dislikes: 'Sự giả dối',
      fears: 'Bị bỏ lại phía sau',
      ambitions: 'Bảo vệ học viện',
      personalValues: 'Trung thực và giữ lời',
      stressResponse: 'Tập trung quan sát',
      naturalDescription: 'Điềm đạm và quyết đoán.',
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

class FaultInjectingStorageAdapter implements StorageAdapter {
  private readonly inner: MemoryStorageAdapter;
  failOnKeySubstring: string | null = null;

  constructor(inner = new MemoryStorageAdapter()) {
    this.inner = inner;
  }

  getBackendName(): string {
    return 'FaultInjectingMemoryStorage';
  }
  getInfo() {
    return this.inner.getInfo();
  }
  isAvailable(): boolean {
    return true;
  }
  async getItem(key: string) {
    return this.inner.getItem(key);
  }
  async setItem(key: string, value: string) {
    if (this.failOnKeySubstring && key.includes(this.failOnKeySubstring)) {
      return { ok: false, error: 'Simulated storage failure' };
    }
    return this.inner.setItem(key, value);
  }
  async removeItem(key: string) {
    return this.inner.removeItem(key);
  }
  async listKeys(prefix: string = '') {
    return this.inner.listKeys(prefix);
  }
  getInner(): MemoryStorageAdapter {
    return this.inner;
  }
}

function makeMockTransportResponse(status: number, bodyText: string): TransportResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null },
    text: async () => bodyText,
  };
}

function createHarness(options?: {
  storage?: StorageAdapter;
  transport?: AITransportFn;
}) {
  const storage = options?.storage ?? new MemoryStorageAdapter();
  const dataManager = new DataManager(storage);
  const keyStore = makeMemKeyStore();
  const apiKeyManager = new APIKeyManager(GAME_CONFIG.STORAGE_KEY, keyStore);
  apiKeyManager.saveApiKey('AIzaSyTestLivingWorldMockKey1234567890');
  const aiManager = new AIManager({
    apiKeyManager,
    transport:
      options?.transport ??
      (async () =>
        makeMockTransportResponse(
          200,
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        headline: 'Tin Mới Học Viện',
                        summary:
                          'Mọi hoạt động tại Học viện Ánh Trăng Đen vận hành ổn định.',
                      }),
                    },
                  ],
                },
                finishReason: 'STOP',
              },
            ],
          })
        )),
  });
  const memoryManager = new MemoryManager();
  const charManager = new CharacterManager(dataManager, memoryManager);
  const progressionManager = new ProgressionManager(dataManager);
  const worldManager = new WorldManager(dataManager, storage, aiManager);
  const relationshipManager = new RelationshipManager(dataManager, storage);
  const dialogueEngine = new NPCDialogueEngine(aiManager);
  const npcManager = new NPCManager(
    dataManager,
    storage,
    worldManager,
    dialogueEngine,
    relationshipManager
  );
  const eventEngine = new EventEngine({
    dataManager,
    storageAdapter: storage,
    aiManager,
    worldManager,
    progressionManager,
    npcManager,
    relationshipManager,
  });
  const livingWorldEngine = new LivingWorldEngine({
    dataManager,
    storageAdapter: storage,
    aiManager,
    worldManager,
    npcManager,
    relationshipManager,
    eventEngine,
  });

  worldManager.setLivingLocationOverridesResolver((actorId, charId) =>
    livingWorldEngine.getLivingLocationOverrides(actorId, charId)
  );
  eventEngine.setOnChoiceSubmittedCallback(async (payload) => {
    await livingWorldEngine.applyStoryDecisionImpact(payload);
  });

  return {
    storage,
    dataManager,
    aiManager,
    charManager,
    progressionManager,
    worldManager,
    relationshipManager,
    npcManager,
    eventEngine,
    livingWorldEngine,
  };
}

export class LivingWorldTestRunner {
  private readonly definitions: Array<{
    id: string;
    name: string;
    category: string;
    run: () => Promise<string>;
  }> = [
    {
      id: 'lw_01',
      name: 'LW01 · Lưu trữ & đọc lại trạng thái Thế Giới Sống lâu dài',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c1', 'Minh Anh');
        await h.livingWorldEngine.applyInstitutionalPolicyChange({
          actorPlayerId: 'p1',
          character: c,
          newStatus: 'heightened_security',
          summary: 'Tăng cường tuần tra quanh Tháp Chuông',
          triggerEventId: 'test_lw01',
        });
        const view = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
        });
        if (!view.ok || view.data?.institutional.academyStatus !== 'heightened_security') {
          throw new Error('Không đọc lại được trạng thái thể chế đã lưu.');
        }
        return 'Trạng thái môi trường, địa điểm và thể chế lưu bền vững.';
      },
    },
    {
      id: 'lw_02',
      name: 'LW02 · Đồng hồ thế giới thống nhất giữa các module',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c2', 'Gia Bảo');
        const t1 = await h.worldManager.getWorldTime();
        await h.worldManager.advanceWorldTimeMinutes(240);
        const sim = await h.livingWorldEngine.runWorldSimulationTick({
          actorPlayerId: 'p1',
          character: c,
        });
        const t2 = await h.worldManager.getWorldTime();
        if (!sim.ok || !sim.data || sim.data.currentGameMinutes !== t2.totalGameMinutes || t2.totalGameMinutes <= t1.totalGameMinutes) {
          throw new Error('Đồng hồ giữa WorldManager và LivingWorldEngine lệch nhau.');
        }
        return `Đồng nhất WorldClock ở phút ${t2.totalGameMinutes}.`;
      },
    },
    {
      id: 'lw_03',
      name: 'LW03 · NPC tự vận hành lịch trình khi người chơi vắng mặt',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c3', 'Bảo Ngọc');
        await h.worldManager.advanceWorldTimeMinutes(600);
        await h.livingWorldEngine.runWorldSimulationTick({ actorPlayerId: 'p1', character: c });
        const snap = await h.npcManager.getAllDynamicStatesSnapshot();
        const harry = snap['npc_hp_harry'];
        if (!harry || !harry.currentLocationId || harry.lastSimulatedGameMinutes <= 0) {
          throw new Error('NPC không cập nhật lịch trình khi thế giới vận hành.');
        }
        return `Harry tự vận hành tới ${harry.currentLocationId} (${harry.currentActivity}).`;
      },
    },
    {
      id: 'lw_04',
      name: 'LW04 · Offline catch-up theo batch mốc, không trùng lặp sự kiện',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c4', 'Quang Minh');
        await h.livingWorldEngine.getPublicLivingWorldView({ actorPlayerId: 'p1', character: c });
        await h.worldManager.advanceWorldTimeMinutes(72 * 60); // 3 ngày offline
        const first = await h.livingWorldEngine.runWorldSimulationTick({
          actorPlayerId: 'p1',
          character: c,
        });
        const second = await h.livingWorldEngine.runWorldSimulationTick({
          actorPlayerId: 'p1',
          character: c,
        });
        if (!first.ok || !first.data || first.data.batchesExecuted > 8 || first.data.batchesExecuted < 2) {
          throw new Error(`Số batch catch-up không hợp lý: ${first.data?.batchesExecuted}`);
        }
        if (!second.ok || !second.data || second.data.batchesExecuted !== 0) {
          throw new Error('Chạy lại cùng mốc thời gian lại tiếp tục tạo batch trùng lặp.');
        }
        return `Catch-up 3 ngày gọn trong ${first.data.batchesExecuted} batch; lần 2 = 0 batch trùng.`;
      },
    },
    {
      id: 'lw_05',
      name: 'LW05 · NPC tiến hóa mục tiêu/năng lực có nguyên nhân, giữ tính cách lõi',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c5', 'Thảo Vy');
        const beforeRoster = await h.npcManager.listStaticProfiles();
        const hermBefore = beforeRoster.find((n) => n.npcId === 'npc_hp_hermione')!;
        const traitsBefore = [...hermBefore.personality.dominantTraits];

        const res = await h.livingWorldEngine.triggerNpcEvolutionWithCause({
          actorPlayerId: 'p1',
          character: c,
          npcId: 'npc_hp_hermione',
          kind: 'goal_shift',
          goalTitle: 'Giải mã bản chép Chuông Bạc cùng Minh Nhật',
          cause: 'Hỗ trợ điều tra dấu vết tại Phòng Lưu Trữ Niêm Phong.',
          triggerEventId: 'evt_main_bell_echo',
        });
        const afterRoster = await h.npcManager.listStaticProfiles();
        const hermAfter = afterRoster.find((n) => n.npcId === 'npc_hp_hermione')!;
        const view = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
        });

        if (!res.ok || !view.data || view.data.npcEvolutionHistory.length === 0) {
          throw new Error('Không ghi nhận tiến hóa NPC vào lịch sử.');
        }
        if (JSON.stringify(traitsBefore) !== JSON.stringify(hermAfter.personality.dominantTraits)) {
          throw new Error('Tính cách lõi của NPC bị ghi đè sai quy tắc.');
        }
        return 'Mục tiêu Hermione tiến hóa có nguyên nhân rõ ràng, tính cách lõi giữ nguyên.';
      },
    },
    {
      id: 'lw_06',
      name: 'LW06 · Quan hệ NPC-NPC & NPC-Player tiến hóa theo biến cố có căn cứ',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c6', 'Hoàng Nam');
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: 'p1', character: c });
        const choiceRes = await h.eventEngine.submitEventChoice({
          actorPlayerId: 'p1',
          character: c,
          eventId: 'evt_academy_yard_dispute',
          choiceId: 'choice_yard_defend_harry',
        });
        const relRes = await h.relationshipManager.loadCharacterRelationshipStore(
          'p1',
          'p1',
          'c6'
        );
        const harryRel = relRes.data?.relationshipsByKey[makeDirectionalKey('npc_hp_harry', 'c6')];
        if (!choiceRes.ok || !harryRel || harryRel.metrics.affection <= 0) {
          throw new Error('Quan hệ Harry không tăng sau biến cố bảo vệ tại Sân Tập.');
        }
        return `Harry thiện cảm=${harryRel.metrics.affection}, lưu đúng nguyên nhân biến cố.`;
      },
    },
    {
      id: 'lw_07',
      name: 'LW07 · Nhóm xã hội phát triển, đổi trạng thái & quan hệ liên nhóm',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c7', 'Lan Phương');
        const res = await h.livingWorldEngine.updateGroupStandingWithCause({
          actorPlayerId: 'p1',
          character: c,
          groupId: 'grp_scholar_archive',
          resourcesDelta: 12,
          influenceDelta: 15,
          newStatus: 'allied',
          relationShift: { targetGroupId: 'grp_forest_keepers', standing: 'allied' },
          cause: 'Hội Nghiên Cứu Cổ Ngữ chia sẻ bản đồ thảo dược cho Nhóm Bảo Hộ Rừng.',
          triggerEventId: 'test_lw07',
        });
        if (
          !res.ok ||
          !res.data ||
          res.data.status !== 'allied' ||
          res.data.relationsByGroupId['grp_forest_keepers'] !== 'allied'
        ) {
          throw new Error('Nhóm không cập nhật trạng thái hoặc quan hệ liên nhóm.');
        }
        return `Nhóm đạt trạng thái ${res.data.status}, ảnh hưởng ${res.data.influence}/100.`;
      },
    },
    {
      id: 'lw_08',
      name: 'LW08 · Danh tiếng tách biệt theo phạm vi & nhân chứng thực tế',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c8', 'Đức Huy');
        await h.livingWorldEngine.applyScopedReputationDelta({
          actorPlayerId: 'p1',
          character: c,
          scope: 'academic_deeds',
          delta: 18,
          sourceEventId: 'test_lw08',
          reason: 'Giải mã cổ ngữ xuất sắc trước lớp Bùa Chú',
          witnessedByNpcIds: ['npc_hp_mcgonagall', 'npc_hp_hermione'],
        });
        const view = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
        });
        const rep = view.data?.reputation;
        if (
          !rep ||
          rep.scopes.academic_deeds !== 18 ||
          rep.scopes.town_community !== 0 ||
          (rep.byNpcId['npc_hp_rosmerta'] ?? 0) !== 0
        ) {
          throw new Error('Danh tiếng bị trộn chéo sang phạm vi không liên quan.');
        }
        return 'Danh tiếng Học thuật (+18) tách bạch hoàn toàn với Thị trấn (0).';
      },
    },
    {
      id: 'lw_09',
      name: 'LW09 · Tin đồn lan truyền không toàn tri & có kiểm chứng',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c9', 'Ngọc Diệp');
        // Đặt Hagrid ở Bìa Rừng (không cùng chỗ với Draco) và Mundus/Slytherin tách biệt
        await h.npcManager.setNpcActivityOverrideForTest('npc_hp_harry', 'studying', 'loc_acad_library');
        await h.npcManager.setNpcActivityOverrideForTest('npc_hp_hermione', 'studying', 'loc_acad_library');
        await h.npcManager.setNpcActivityOverrideForTest('npc_hp_ollivander', 'working', 'loc_town_wand_shop');

        await h.livingWorldEngine.seedRumor({
          actorPlayerId: 'p1',
          character: c,
          infoId: 'rum_lw09',
          content: 'Có ánh sáng bạc phát ra sau giá sách Cổ Ngữ.',
          originalFact: 'Ánh sáng bạc tại Thư Viện.',
          sourceEventId: 'evt_test_rumor',
          originEntityId: 'npc_hp_harry',
          originEntityName: 'Harry Potter',
          truthStatus: 'true',
          credibility: 76,
          prominence: 65,
          initialKnownByNpcIds: ['npc_hp_harry'],
          locationId: 'loc_acad_library',
        });
        await h.livingWorldEngine.runWorldSimulationTick({ actorPlayerId: 'p1', character: c });
        const view = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
        });
        const rumor = view.data?.visibleRumors.find((r) => r.infoId === 'rum_lw09');
        if (
          !rumor ||
          rumor.knownByNpcIds.length < 2 ||
          rumor.knownByNpcIds.includes('npc_hp_ollivander')
        ) {
          throw new Error('Tin đồn lan truyền sai quy tắc không toàn tri.');
        }
        return `Tin đồn truyền 1 hop (${rumor.knownByNpcIds.length} NPC biết); Ollivander ở Phố Đèn vẫn chưa biết.`;
      },
    },
    {
      id: 'lw_10',
      name: 'LW10 · Biến đổi địa điểm cập nhật bản đồ & điều hướng Dijkstra an toàn',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c10', 'Minh Trí');
        await h.worldManager.ensureCharacterWorldState('p1', c);
        const beforeRoute = await h.worldManager.previewRoute('p1', c, null, 'loc_acad_library');
        await h.livingWorldEngine.applyLocationStatusChange({
          actorPlayerId: 'p1',
          character: c,
          locationId: 'loc_acad_library',
          newSafety: 'guarded',
          newActivity: 'restricted',
          newOpenOverride: false,
          closedOverrideReason: 'Phong tỏa Thư Viện để rà soát bùa chú cổ.',
          triggerEventId: 'test_lw10',
          reason: 'Phong tỏa kiểm tra an ninh',
        });
        const blockedRoute = await h.worldManager.previewRoute('p1', c, null, 'loc_acad_library');
        if (!beforeRoute.data?.reachable || blockedRoute.data?.reachable !== false) {
          throw new Error('Điều hướng Dijkstra không tôn trọng trạng thái phong tỏa địa điểm.');
        }
        return 'Thư Viện bị phong tỏa -> Dijkstra tự chặn đường đi với lý do rõ ràng.';
      },
    },
    {
      id: 'lw_11',
      name: 'LW11 · Chuỗi sự kiện dài hạn chặn vòng lặp vô hạn (Cycle Guard)',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c11', 'Khánh Linh');
        const first = await h.livingWorldEngine.executeEventChainStep({
          actorPlayerId: 'p1',
          character: c,
          chainKey: 'chain_bell_echo_phase_1',
          steps: [
            {
              eventId: 'evt_chain_1',
              summary: 'Bước 1: Chuông Bạc rung nhẹ',
              locationId: 'loc_acad_great_hall',
              impactSummary: 'Mở đầu chuỗi sự kiện.',
            },
          ],
        });
        const repeat = await h.livingWorldEngine.executeEventChainStep({
          actorPlayerId: 'p1',
          character: c,
          chainKey: 'chain_bell_echo_phase_1',
          steps: [
            {
              eventId: 'evt_chain_1',
              summary: 'Lặp lại trái phép',
              locationId: 'loc_acad_great_hall',
              impactSummary: 'Không được phép lặp.',
            },
          ],
        });
        if (first.data?.executedSteps !== 1 || repeat.data?.executedSteps !== 0 || !repeat.data?.blockedReason) {
          throw new Error('Cycle guard không chặn được chuỗi sự kiện lặp.');
        }
        return 'Chuỗi sự kiện chạy đúng 1 lần và tự chặn vòng lặp ở lần lặp lại.';
      },
    },
    {
      id: 'lw_12',
      name: 'LW12 · Biên Niên Sử Thế Giới tách biệt Cá nhân vs Thế giới chung',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c12', 'Tuấn Kiệt');
        await h.eventEngine.evaluateEventsAndCatchUp({ actorPlayerId: 'p1', character: c });
        await h.eventEngine.submitEventChoice({
          actorPlayerId: 'p1',
          character: c,
          eventId: 'evt_main_bell_echo',
          choiceId: 'choice_bell_quiet_with_hermione',
        });
        await h.eventEngine.submitEventChoice({
          actorPlayerId: 'p1',
          character: c,
          eventId: 'evt_world_community_starfall',
          choiceId: 'choice_comm_channel_ward',
        });
        const shared = await h.livingWorldEngine.loadSharedLivingWorldStore();
        const personalView = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
        });
        const leakedPersonalToShared = shared.chronicle.some(
          (entry) => entry.eventId === 'evt_main_bell_echo'
        );
        const hasSharedEntry = shared.chronicle.some(
          (entry) => entry.eventId === 'evt_world_community_starfall'
        );
        if (leakedPersonalToShared || !hasSharedEntry || (personalView.data?.totalChronicleCount ?? 0) < 2) {
          throw new Error('Biên niên sử không tách biệt đúng giữa Cá nhân và Thế giới chung.');
        }
        return 'Biên niên sử cá nhân được giữ kín; đóng góp cộng đồng ghi đúng vào Shared Chronicle.';
      },
    },
    {
      id: 'lw_13',
      name: 'LW13 · Truy vết nguyên nhân thay đổi (Provenance) đầy đủ previous -> next',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c13', 'Hải Yến');
        await h.livingWorldEngine.applyLocationStatusChange({
          actorPlayerId: 'p1',
          character: c,
          locationId: 'loc_sec_mirror_vault',
          newSafety: 'safe',
          triggerEventId: 'evt_verdict_seal',
          reason: 'Niêm phong an toàn Hầm Gương Thời Gian',
          permanentNote: 'Đã phong ấn vĩnh viễn.',
        });
        const view = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
        });
        const prov = view.data?.provenancePage.find(
          (p) => p.targetId === 'loc_sec_mirror_vault' && p.triggerEventId === 'evt_verdict_seal'
        );
        if (!prov || !prov.previousValue || !prov.newValue || !prov.cause || prov.reversible !== false) {
          throw new Error('Thiếu thông tin truy vết provenance.');
        }
        return `Truy vết chuẩn: ${prov.previousValue} -> ${prov.newValue} (reversible=${String(prov.reversible)}).`;
      },
    },
    {
      id: 'lw_14',
      name: 'LW14 · Cô lập Personal World & Optimistic Locking Thế Giới Chung',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c1 = makeChar('p1', 'c14', 'Player One');
        const c2 = makeChar('p2', 'c14', 'Intruder');
        const unauthorized = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p2',
          character: c1,
        });
        const badActor = await h.livingWorldEngine.updateSharedWorldWithOptimisticLock({
          actorPlayerId: 'p1',
          character: c2,
          expectedVersion: 1,
          locationId: 'loc_town_square',
          reason: 'Giả mạo người chơi khác',
        });
        const okShared = await h.livingWorldEngine.updateSharedWorldWithOptimisticLock({
          actorPlayerId: 'p1',
          character: c1,
          expectedVersion: 1,
          locationId: 'loc_town_square',
          reason: 'Thắp sáng lồng đèn Quảng Trường',
        });
        const staleConflict = await h.livingWorldEngine.updateSharedWorldWithOptimisticLock({
          actorPlayerId: 'p1',
          character: c1,
          expectedVersion: 1, // phiên bản cũ!
          locationId: 'loc_town_square',
          reason: 'Ghi đè phiên bản cũ',
        });
        if (unauthorized.ok || badActor.ok || !okShared.ok || staleConflict.ok) {
          throw new Error('Kiểm tra phân quyền hoặc optimistic locking chưa chặn đúng.');
        }
        return 'Chặn truy cập chéo tài khoản và từ chối ghi đè khi version không khớp.';
      },
    },
    {
      id: 'lw_15',
      name: 'LW15 · Mutex đồng thời & Rollback nguyên tử khi lỗi bộ nhớ',
      category: 'Living World',
      run: async () => {
        const faultStorage = new FaultInjectingStorageAdapter();
        const h = createHarness({ storage: faultStorage });
        const c = makeChar('p1', 'c15', 'Bảo Châu');

        // 1. Concurrent updates via Promise.all
        await Promise.all([
          h.livingWorldEngine.applyScopedReputationDelta({
            actorPlayerId: 'p1',
            character: c,
            scope: 'academy',
            delta: 5,
            sourceEventId: 'conc_1',
            reason: 'Tác vụ 1',
            witnessedByNpcIds: [],
          }),
          h.livingWorldEngine.applyScopedReputationDelta({
            actorPlayerId: 'p1',
            character: c,
            scope: 'academy',
            delta: 7,
            sourceEventId: 'conc_2',
            reason: 'Tác vụ 2',
            witnessedByNpcIds: [],
          }),
        ]);
        const afterConc = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
        });
        if (afterConc.data?.reputation.scopes.academy !== 12) {
          throw new Error(`Mất dữ liệu khi chạy đồng thời: ${afterConc.data?.reputation.scopes.academy}`);
        }

        // 2. Fail mid-atomic-write on shared store -> personal must roll back!
        faultStorage.failOnKeySubstring = 'shared_living_world';
        const failRes = await h.livingWorldEngine.applyLocationStatusChange({
          actorPlayerId: 'p1',
          character: c,
          locationId: 'loc_town_square',
          newActivity: 'restricted',
          triggerEventId: 'test_rollback',
          reason: 'Thử nghiệm lỗi lưu trữ giữa chừng',
          scope: 'shared',
        });
        faultStorage.failOnKeySubstring = null;

        const afterRollback = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
        });
        const sq = afterRollback.data?.locations.find((l) => l.locationId === 'loc_town_square');
        if (failRes.ok || sq?.activityLevel === 'restricted') {
          throw new Error('Không rollback dữ liệu cá nhân khi bước ghi shared thất bại.');
        }
        return 'Mutex giữ đủ +12 điểm đồng thời và rollback nguyên tử thành công khi lỗi lưu trữ.';
      },
    },
    {
      id: 'lw_16',
      name: 'LW16 · Khôi phục Checkpoint mô phỏng bị gián đoạn giữa chừng',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c16', 'Thanh Tùng');
        await h.livingWorldEngine.getPublicLivingWorldView({ actorPlayerId: 'p1', character: c });
        const key = `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:p1:char_living_world_v1:c16`;
        const rawRes = await h.storage.getItem(key);
        const parsed = JSON.parse(rawRes.data!);
        parsed.checkpoint.status = 'in_progress';
        parsed.checkpoint.inProgressBatchKey = 'sim_batch:interrupted_999';
        await h.storage.setItem(key, JSON.stringify(parsed));

        const sim = await h.livingWorldEngine.runWorldSimulationTick({
          actorPlayerId: 'p1',
          character: c,
        });
        const view = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
        });
        if (
          !sim.ok ||
          !sim.data?.recoveredFromInterrupt ||
          !view.data?.checkpoint.processedBatchKeys.includes('sim_batch:interrupted_999')
        ) {
          throw new Error('Không khôi phục được checkpoint bị gián đoạn.');
        }
        return 'Phát hiện phiên in_progress, khôi phục an toàn và đánh dấu hoàn tất không lặp.';
      },
    },
    {
      id: 'lw_17',
      name: 'LW17 · Lỗi Gemini 503/429 không làm gián đoạn Thế Giới Sống (Fallback tiếng Việt)',
      category: 'Living World',
      run: async () => {
        const h = createHarness({
          transport: async () =>
            makeMockTransportResponse(
              503,
              JSON.stringify({ error: { message: '503 Simulated outage' } })
            ),
        });
        const c = makeChar('p1', 'c17', 'Tâm Đan');
        const sim = await h.livingWorldEngine.runWorldSimulationTick({
          actorPlayerId: 'p1',
          character: c,
        });
        const news = await h.livingWorldEngine.generateWorldNewsDigest({
          actorPlayerId: 'p1',
          character: c,
          allowAICall: true,
        });
        if (!sim.ok || !news.ok || !news.data || news.data.usedAI !== false || !news.data.body) {
          throw new Error('Hệ thống không fallback mượt khi Gemini gặp lỗi 503.');
        }
        return 'Mô phỏng chạy bình thường khi AI 503; bản tin tự chuyển sang nội dung chuẩn tiếng Việt.';
      },
    },
    {
      id: 'lw_18',
      name: 'LW18 · Tải lại trang / phiên mới giữ nguyên toàn bộ biến chuyển thế giới',
      category: 'Living World',
      run: async () => {
        const sharedMem = new MemoryStorageAdapter();
        const h1 = createHarness({ storage: sharedMem });
        const c = makeChar('p1', 'c18', 'Anh Quân');
        await h1.livingWorldEngine.applyScopedReputationDelta({
          actorPlayerId: 'p1',
          character: c,
          scope: 'courage_deeds',
          delta: 22,
          sourceEventId: 'evt_save_test',
          reason: 'Cứu bạn tại Bìa Rừng',
          witnessedByNpcIds: ['npc_hp_hagrid'],
        });
        await h1.livingWorldEngine.applyLocationStatusChange({
          actorPlayerId: 'p1',
          character: c,
          locationId: 'loc_nat_forest_edge',
          newSafety: 'safe',
          triggerEventId: 'evt_save_test',
          reason: 'Bìa Rừng đã được tuần tra an toàn',
        });

        // Tạo instance mới hoàn toàn (giả lập F5 / đăng nhập lại)
        const h2 = createHarness({ storage: sharedMem });
        const view2 = await h2.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
        });
        const edge = view2.data?.locations.find((l) => l.locationId === 'loc_nat_forest_edge');
        if (view2.data?.reputation.scopes.courage_deeds !== 22 || edge?.safetyLevel !== 'safe') {
          throw new Error('Dữ liệu biến chuyển thế giới bị mất sau khi khởi tạo lại engine.');
        }
        return 'Khởi tạo lại engine đọc lại nguyên vẹn danh tiếng (+22) và trạng thái địa điểm.';
      },
    },
    {
      id: 'lw_19',
      name: 'LW19 · Giới hạn lịch sử cho RAM thấp & Tự khôi phục JSON hỏng',
      category: 'Living World',
      run: async () => {
        const h = createHarness();
        const c = makeChar('p1', 'c19', 'Bình An');
        await h.livingWorldEngine.getPublicLivingWorldView({ actorPlayerId: 'p1', character: c });

        // Gây hỏng JSON thế giới chung để kiểm tra cơ chế tự khôi phục
        await h.storage.setItem('wizarding_legacy_shared_living_world_v1', '{broken-json');
        h.livingWorldEngine.clearSharedCacheForTest();
        const recoveredShared = await h.livingWorldEngine.loadSharedLivingWorldStore();

        // Nạp chuỗi dài vượt ngưỡng kiểm tra giới hạn bộ nhớ
        for (let i = 0; i < 9; i++) {
          await h.livingWorldEngine.applyScopedReputationDelta({
            actorPlayerId: 'p1',
            character: c,
            scope: 'academy',
            delta: 1,
            sourceEventId: `cap_${i}`,
            reason: `Bước ${i}`,
            witnessedByNpcIds: [],
          });
        }
        const view = await h.livingWorldEngine.getPublicLivingWorldView({
          actorPlayerId: 'p1',
          character: c,
          provenancePage: 1,
          provenancePageSize: 6,
        });
        if (
          !recoveredShared.locationsById['loc_acad_courtyard'] ||
          !h.livingWorldEngine.getRecoveryNotice() ||
          !view.data ||
          view.data.provenancePage.length > 6
        ) {
          throw new Error('Không tự khôi phục JSON hỏng hoặc phân trang sai giới hạn.');
        }
        return 'Khôi phục JSON hỏng an toàn; phân trang & giới hạn lịch sử nhẹ cho thiết bị 2GB RAM.';
      },
    },
  ];

  getInitialCases(): SimulatedTestResult[] {
    return this.definitions.map((d) => ({
      id: d.id,
      name: d.name,
      category: d.category,
      status: 'pending',
      durationMs: 0,
      detail: 'Chưa chạy',
    }));
  }

  async runAll(
    onProgress?: (results: SimulatedTestResult[]) => void
  ): Promise<SimulatedTestResult[]> {
    const results = this.getInitialCases();
    for (let i = 0; i < this.definitions.length; i++) {
      const def = this.definitions[i];
      const started = Date.now();
      try {
        const detail = await def.run();
        results[i] = {
          id: def.id,
          name: def.name,
          category: def.category,
          status: 'passed',
          durationMs: Math.max(1, Date.now() - started),
          detail,
        };
      } catch (err) {
        results[i] = {
          id: def.id,
          name: def.name,
          category: def.category,
          status: 'failed',
          durationMs: Math.max(1, Date.now() - started),
          detail: err instanceof Error ? err.message : String(err),
        };
      }
      onProgress?.([...results]);
    }
    return results;
  }
}
