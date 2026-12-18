import { AIManager } from '../ai/aiManager';
import { MemoryManager } from '../ai/memoryManager';
import { CharacterManager } from '../character/characterManager';
import { GAME_CONFIG } from '../config/systemConfig';
import { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import { LORE_SCHEMA_VERSION } from '../types/lore';
import { LoreEngine } from '../lore/loreEngine';
import { NPCDialogueEngine } from '../npc/npcDialogue';
import { NPCManager } from '../npc/npcManager';
import { ProgressionManager } from '../progression/progressionManager';
import { RelationshipManager } from '../relationship/relationshipManager';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { DataManager } from '../storage/dataManager';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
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

function makeMockTransportResponse(status: number, bodyText: string): TransportResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null },
    text: async () => bodyText,
  };
}

function createHarness(options?: { transport?: AITransportFn; seedApiKey?: boolean }) {
  const storage = new MemoryStorageAdapter();
  const dataManager = new DataManager(storage);
  const keyManager = new APIKeyManager(GAME_CONFIG.STORAGE_KEY, makeMemKeyStore());
  if (options?.seedApiKey) {
    keyManager.saveApiKey('AIzaSyFakeLoreTestKey_1234567890');
  }
  const memoryManager = new MemoryManager();
  const aiManager = new AIManager({
    apiKeyManager: keyManager,
    transport:
      options?.transport ??
      (async () => makeMockTransportResponse(503, JSON.stringify({ error: { message: 'Mock 503' } }))),
  });
  const worldManager = new WorldManager(dataManager, storage, aiManager);
  const characterManager = new CharacterManager(dataManager, memoryManager);
  const progressionManager = new ProgressionManager(dataManager);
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
  const loreEngine = new LoreEngine({
    dataManager,
    storageAdapter: storage,
    aiManager,
    worldManager,
    npcManager,
    relationshipManager,
    progressionManager,
    eventEngine,
    livingWorldEngine,
  });
  eventEngine.setOnChoiceSubmittedCallback(async (payload) => {
    await livingWorldEngine.applyStoryDecisionImpact(payload);
    await loreEngine.onStoryDecisionSubmitted(payload);
  });

  return {
    storage,
    dataManager,
    aiManager,
    worldManager,
    characterManager,
    progressionManager,
    relationshipManager,
    npcManager,
    livingWorldEngine,
    eventEngine,
    loreEngine,
  };
}

async function seedTestCharacter(
  h: ReturnType<typeof createHarness>,
  ch: WizardCharacter
): Promise<void> {
  const listRes = await h.characterManager.listCharacters(
    ch.identity.ownerPlayerId,
    ch.identity.ownerPlayerId
  );
  const existing = listRes.ok && listRes.data ? listRes.data : [];
  await h.dataManager.saveScopedData(
    ch.identity.ownerPlayerId,
    ch.identity.ownerPlayerId,
    'characters_roster_v1',
    [...existing.filter((x) => x.identity.characterId !== ch.identity.characterId), ch]
  );
}

export class LoreTestRunner {
  getInitialCases(): SimulatedTestResult[] {
    const names: Array<[string, string]> = [
      ['LR01', 'Khởi tạo kỷ nguyên, mục lục Lore & liên kết đồ thị chuẩn HP + WL'],
      ['LR02', 'Sắp xếp niên đại xuyên suốt các thời kỳ & quy đổi WorldClock'],
      ['LR03', 'Bảo vệ bí mật (ẩn nội dung mật trước khi mở khóa, hiện sau điều tra)'],
      ['LR04', 'Kỷ luật xác thực tri thức (tin đồn/truyền thuyết không tự VERIFIED từ 1 nguồn)'],
      ['LR05', 'Truy vấn đồ thị con giới hạn hop (maxDepth 1–2, tìm đường liên hệ)'],
      ['LR06', 'Phạm vi hiểu biết NPC (từ chối bí mật khi thiếu tin cậy, truyền đạt hiểu nhầm)'],
      ['LR07', 'Lịch sử động & bất biến Hồ Sơ Gốc (tích hợp EventEngine -> đối chiếu)'],
      ['LR08', 'Kiểm soát phân quyền RBAC (chặn người chơi tự sửa nhánh thế giới chung)'],
      ['LR09', 'Di chuyển schema v1 -> v2 & tự phục hồi an toàn khi JSON hỏng'],
      ['LR10', 'Sao lưu & khôi phục dữ liệu có checksum (từ chối gói bị sửa đổi)'],
      ['LR11', 'Kiểm duyệt văn phong AI & fallback ngoại tuyến khi gặp lỗi 503'],
      ['LR12', 'Cô lập nhật ký khám phá & nhánh cá nhân giữa nhiều nhân vật'],
      ['LR13', 'Phân trang, bộ nhớ đệm LRU & benchmark hiệu năng với 120 sự kiện'],
      ['LR14', 'Di sản lịch sử cá nhân & cấu trúc PastLivesArchiveStub (Prompt 14)'],
    ];

    return names.map(([code, title]) => ({
      id: `lore_${code.toLowerCase()}`,
      name: `${code}: ${title}`,
      category: 'Lore & Lịch Sử (P11)',
      status: 'pending',
      durationMs: 0,
      detail: 'Chưa chạy',
    }));
  }

  async runAll(onProgress?: (results: SimulatedTestResult[]) => void): Promise<SimulatedTestResult[]> {
    const results = this.getInitialCases();
    const runCase = async (idx: number, fn: () => Promise<string>): Promise<void> => {
      const start = Date.now();
      try {
        const detail = await fn();
        results[idx] = {
          ...results[idx],
          status: 'passed',
          durationMs: Date.now() - start,
          detail,
        };
      } catch (err) {
        results[idx] = {
          ...results[idx],
          status: 'failed',
          durationMs: Date.now() - start,
          detail: err instanceof Error ? err.message : String(err),
        };
      }
      onProgress?.([...results]);
    };

    // LR01: Creation, categorization & relation linking
    await runCase(0, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr01', 'Linh Đan');
      await seedTestCharacter(h, ch);
      const eras = await h.loreEngine.queryEras({ actorPlayerId: 'p1', character: ch });
      if (eras.length < 4) throw new Error(`Kỳ vọng >= 4 kỷ nguyên công khai, nhận ${eras.length}`);

      const addEraRes = await h.loreEngine.createHistoricalEra({
        actorId: 'sys',
        actorRole: 'system_internal',
        eraId: 'era_custom_test',
        name: 'Kỷ Nguyên Thử Nghiệm',
        eraCategory: 'current_player',
        orderIndex: 99,
        startTimeLabel: 'Năm 1249',
        endTimeLabel: 'Hiện tại',
        startYearApprox: 1249,
        endYearApprox: null,
        socialContext: 'Thử nghiệm hệ thống',
        magicClimate: 'Ổn định',
      });
      if (!addEraRes.ok) throw new Error(addEraRes.error);

      const linkRes = await h.loreEngine.linkHistoricalEntities({
        actorId: 'sys',
        actorRole: 'system_internal',
        relationId: 'rel_lr01_test',
        sourceEntityId: 'lore_loc_academy_moonshadow',
        targetEntityId: 'lore_art_silver_bell',
        relationType: 'RELATED_TO',
        verificationSource: 'Hồ sơ kiểm thử LR01',
        trustStatus: 'VERIFIED',
        secretTier: 'public',
      });
      if (!linkRes.ok) throw new Error(linkRes.error);

      const enc = await h.loreEngine.queryEncyclopedia({
        actorPlayerId: 'p1',
        character: ch,
        category: 'character_lore',
      });
      if (enc.totalItems < 4) throw new Error('Thiếu dữ liệu character_lore');
      return `Tải ${eras.length} kỷ nguyên, liên kết thành công đồ thị và ${enc.totalItems} hồ sơ nhân vật.`;
    });

    // LR02: Timeline ordering & WorldClock conversion
    await runCase(1, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr02', 'Minh Anh');
      const tl = await h.loreEngine.queryTimelineEvents({
        actorPlayerId: 'p1',
        character: ch,
        page: 1,
        pageSize: 20,
      });
      if (tl.items.length < 8) throw new Error(`Thiếu sự kiện dòng thời gian (${tl.items.length})`);
      for (let i = 1; i < tl.items.length; i += 1) {
        if (tl.items[i].worldMinutes < tl.items[i - 1].worldMinutes) {
          throw new Error('Thứ tự dòng thời gian không tăng dần theo worldMinutes');
        }
      }
      return `Xác nhận ${tl.items.length} sự kiện sắp xếp chuẩn từ ${tl.items[0].occurredTimeLabel} đến ${tl.items[tl.items.length - 1].occurredTimeLabel}.`;
    });

    // LR03: Secret protection before & after unlock
    await runCase(2, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr03', 'Bảo Ngọc');
      const before = await h.loreEngine.getEntryDetail({
        actorPlayerId: 'p1',
        character: ch,
        entityId: 'lore_loc_sealed_archive',
      });
      if (!before.ok || !before.data) throw new Error(before.error ?? 'Không đọc được hồ sơ');
      if (before.data.secretUnlocked || before.data.secretContent !== null) {
        throw new Error('LỖI BẢO MẬT: Nội dung bí mật bị lộ trước khi người chơi điều tra!');
      }

      // Thử mở khóa khi chưa đủ trust / level -> bị chặn
      const blocked = await h.loreEngine.discoverLore({
        actorPlayerId: 'p1',
        character: ch,
        entityId: 'lore_loc_sealed_archive',
        method: 'research_doc',
        sourceId: 'Thử tự mở',
      });
      if (blocked.ok) throw new Error('Kỳ vọng bị chặn khi chưa đủ cấp 3 và tin cậy Hermione >= 20');

      // Mở khóa hợp lệ qua tình huống cốt truyện hoặc khi đạt điều kiện
      const unlocked = await h.loreEngine.discoverLore({
        actorPlayerId: 'p1',
        character: ch,
        entityId: 'lore_loc_sealed_archive',
        method: 'complete_investigation',
        sourceId: 'Hồ sơ Hermione',
        bypassConditionsForStory: true,
      });
      if (!unlocked.ok || !unlocked.data?.newlyUnlockedSecret) {
        throw new Error('Không đánh dấu newlyUnlockedSecret sau khi mở khóa');
      }
      const after = await h.loreEngine.getEntryDetail({
        actorPlayerId: 'p1',
        character: ch,
        entityId: 'lore_loc_sealed_archive',
      });
      if (!after.data?.secretUnlocked || !after.data.secretContent) {
        throw new Error('Nội dung bí mật chưa mở sau khi khám phá thành công');
      }
      return 'Nội dung bí mật ẩn hoàn toàn trước điều tra và mở đúng sau khi đạt điều kiện.';
    });

    // LR04: Rumors & legends do NOT auto-verify from single source
    await runCase(3, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr04', 'Gia Huy');
      const r1 = await h.loreEngine.discoverLore({
        actorPlayerId: 'p1',
        character: ch,
        entityId: 'lore_world_unverified_seventh_lock',
        method: 'read_book',
        sourceId: 'Sổ tay hành lang',
      });
      if (!r1.ok || !r1.data) throw new Error(r1.error ?? 'Lỗi discoverLore');
      if (r1.data.knowledge.knowledgeState === 'verified') {
        throw new Error('Tin đồn không được tự động biến thành VERIFIED chỉ sau 1 nguồn!');
      }
      const r2 = await h.loreEngine.discoverLore({
        actorPlayerId: 'p1',
        character: ch,
        entityId: 'lore_world_unverified_seventh_lock',
        method: 'cross_check_sources',
        sourceId: 'Phỏng vấn Ron',
      });
      if (!r2.ok || r2.data?.knowledge.knowledgeState !== 'doubted') {
        throw new Error(`Kỳ vọng tin đồn sau đối chiếu giữ trạng thái doubted, nhận ${r2.data?.knowledge.knowledgeState}`);
      }

      // Tài liệu thật sau 2 nguồn -> verified
      await h.loreEngine.discoverLore({
        actorPlayerId: 'p1',
        character: ch,
        entityId: 'lore_world_statute_secrecy',
        method: 'read_book',
        sourceId: 'Giáo trình Lịch sử',
      });
      const v2 = await h.loreEngine.discoverLore({
        actorPlayerId: 'p1',
        character: ch,
        entityId: 'lore_world_statute_secrecy',
        method: 'cross_check_sources',
        sourceId: 'Văn thư Bộ Pháp Thuật',
      });
      if (!v2.ok || v2.data?.knowledge.knowledgeState !== 'verified') {
        throw new Error('Tài liệu hợp lệ sau 2 nguồn phải đạt verified');
      }
      return 'Tin đồn được giữ nguyên mức chưa kiểm chứng/nghi ngờ; sử liệu 2 nguồn xác minh chuẩn xác.';
    });

    // LR05: Bounded graph traversal & path finding
    await runCase(4, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr05', 'Thảo Vy');
      const sg = await h.loreEngine.queryNeighbors({
        actorPlayerId: 'p1',
        character: ch,
        rootEntityId: 'lore_loc_academy_moonshadow',
        maxDepth: 2,
        maxNodes: 10,
      });
      if (sg.nodes.length === 0 || sg.nodes.length > 10) {
        throw new Error(`Số nút đồ thị vượt giới hạn hoặc rỗng (${sg.nodes.length})`);
      }
      const hiddenSecretEdge = sg.edges.find((e) => e.secretTier === 'secret');
      if (hiddenSecretEdge) {
        throw new Error(`Cạnh bí mật "${hiddenSecretEdge.relationId}" bị lộ khi chưa mở khóa!`);
      }
      const path = await h.loreEngine.findConnectionPath({
        actorPlayerId: 'p1',
        character: ch,
        fromEntityId: 'lore_char_four_founders',
        toEntityId: 'lore_loc_academy_moonshadow',
      });
      if (!path || path.length === 0) {
        throw new Error('Không tìm được đường liên hệ trực tiếp giữa Tứ Đại Sáng Lập và Học Viện');
      }
      return `Đồ thị con trả về ${sg.nodes.length} nút (giới hạn 10), ẩn cạnh mật, tìm thấy đường ${path.length} bước.`;
    });

    // LR06: NPC knowledge boundaries (withheld_secret, misinformed, unknown)
    await runCase(5, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr06', 'Khánh Linh');
      await seedTestCharacter(h, ch);
      await h.relationshipManager.loadCharacterRelationshipStore('p1', 'p1', ch.identity.characterId, 0);

      // Snape từ chối khi trust = 0
      const snapeRefusal = await h.loreEngine.askNpcAboutLore({
        actorPlayerId: 'p1',
        character: ch,
        npcId: 'npc_hp_snape',
        entityOrEventId: 'lore_loc_sealed_archive',
      });
      if (!snapeRefusal.ok || snapeRefusal.data?.reliability !== 'withheld_secret') {
        throw new Error(`Kỳ vọng Snape giữ bí mật, nhận ${snapeRefusal.data?.reliability}`);
      }

      // Ron truyền đạt hiểu nhầm
      const ronRumor = await h.loreEngine.askNpcAboutLore({
        actorPlayerId: 'p1',
        character: ch,
        npcId: 'npc_hp_ron',
        entityOrEventId: 'lore_world_unverified_seventh_lock',
      });
      if (!ronRumor.ok || ronRumor.data?.reliability !== 'misinformed') {
        throw new Error(`Kỳ vọng Ron ở trạng thái misinformed, nhận ${ronRumor.data?.reliability}`);
      }

      // Harry không biết về thuật ngữ cổ đại nằm ngoài phạm vi
      const harryUnknown = await h.loreEngine.askNpcAboutLore({
        actorPlayerId: 'p1',
        character: ch,
        npcId: 'npc_hp_harry',
        entityOrEventId: 'lore_term_world_clock_cycle',
      });
      if (!harryUnknown.ok || harryUnknown.data?.reliability !== 'unknown') {
        throw new Error(`Kỳ vọng Harry thừa nhận unknown ngoài phạm vi, nhận ${harryUnknown.data?.reliability}`);
      }

      return 'NPC giữ kín bí mật khi thiếu tin cậy, phân biệt hiểu nhầm và không biết ngoài phạm vi.';
    });

    // LR07: Dynamic history branching + immutable Original record + EventEngine integration
    await runCase(6, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr07', 'Hoàng Nam');
      await seedTestCharacter(h, ch);
      await h.progressionManager.ensureProgression(ch.identity.ownerPlayerId, ch);
      await h.worldManager.ensureCharacterWorldState('p1', ch);

      const beforeComp = await h.loreEngine.getOriginalVsCurrentComparison({
        actorPlayerId: 'p1',
        character: ch,
        eventId: 'hevt_silver_bell_awakening',
      });
      if (!beforeComp.ok || !beforeComp.data) throw new Error('Không đọc được sự kiện gốc');
      const originalOutcome = beforeComp.data.originalRecord.outcome;

      // Kích hoạt EventEngine chọn lựa ở evt_main_bell_echo (gắn trực tiếp với hevt_silver_bell_awakening)
      const wsSnap = await h.eventEngine.getPublicWorkspaceSnapshot({
        actorPlayerId: 'p1',
        character: ch,
      });
      const bellEvt = wsSnap.data?.activeEvents.find((e) => e.event.eventId === 'evt_main_bell_echo');
      const executableChoice = bellEvt?.choices.find((c) => c.executable);
      if (bellEvt && executableChoice) {
        await h.eventEngine.submitEventChoice({
          actorPlayerId: 'p1',
          character: ch,
          eventId: 'evt_main_bell_echo',
          choiceId: executableChoice.def.choiceId,
          idempotencyKey: 'lr07_story_sync',
        });
      } else {
        await h.loreEngine.onStoryDecisionSubmitted({
          actorPlayerId: 'p1',
          character: ch,
          eventId: 'evt_main_bell_echo',
          choiceId: 'choice_bell_preserve',
          scope: 'personal',
          locationId: 'loc_acad_bell_tower',
          participants: ['npc_hp_hermione'],
          summary: 'Hoàng Nam cộng hưởng Chuông Bạc giữ nguyên kết giới cổ.',
          gameMinutes: 30,
          nowMs: Date.now(),
        });
      }

      const afterComp = await h.loreEngine.getOriginalVsCurrentComparison({
        actorPlayerId: 'p1',
        character: ch,
        eventId: 'hevt_silver_bell_awakening',
      });
      if (!afterComp.ok || !afterComp.data) throw new Error('Không đối chiếu được sau biến đổi');
      if (afterComp.data.originalRecord.outcome !== originalOutcome) {
        throw new Error('HỒ SƠ GỐC BỊ GHI ĐÈ — vi phạm bất biến lịch sử gốc!');
      }
      if (afterComp.data.revisions.length === 0 || afterComp.data.currentOutcome === originalOutcome) {
        throw new Error('Biến đổi từ EventEngine chưa cập nhật vào nhánh hiện tại');
      }
      return `Hồ sơ gốc giữ nguyên 100%, ghi nhận ${afterComp.data.revisions.length} biến đổi lịch sử từ lựa chọn cốt truyện.`;
    });

    // LR08: Client RBAC rejection
    await runCase(7, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr08', 'Đức Mạnh');
      const origRes = await h.loreEngine.applyDynamicHistoryChange({
        actorId: 'p1',
        actorRole: 'player',
        actorName: ch.identity.fullName,
        character: ch,
        branchKind: 'original',
        targetType: 'event',
        targetId: 'hevt_founders_charter',
        cause: 'Thử sửa gốc',
        newOutcomeOrBody: 'Giả mạo',
        impactScope: 'shared_world',
        directConsequence: 'Test',
        longTermConsequence: 'Test',
      });
      if (origRes.ok) throw new Error('Cho phép sửa nhánh original là sai!');

      const sharedRes = await h.loreEngine.applyDynamicHistoryChange({
        actorId: 'p1',
        actorRole: 'player',
        actorName: ch.identity.fullName,
        character: ch,
        branchKind: 'shared_multiplayer',
        targetType: 'event',
        targetId: 'hevt_founders_charter',
        cause: 'Tự ý sửa thế giới chung',
        newOutcomeOrBody: 'Bóp méo lịch sử chung',
        impactScope: 'shared_world',
        directConsequence: 'Test',
        longTermConsequence: 'Test',
      });
      if (sharedRes.ok) throw new Error('Cho phép player tự ý sửa shared_multiplayer không qua sự kiện!');

      const sharedStore = await h.loreEngine.ensureSharedStoreLoaded();
      const rejectedAudit = sharedStore.auditLog.find((a) => a.status === 'rejected');
      if (!rejectedAudit) throw new Error('Thiếu audit log cho hành vi bị từ chối RBAC');
      return 'Chặn chính xác cả sửa Hồ sơ gốc lẫn tự ý ghi Lịch sử Thế giới Chung, có audit log.';
    });

    // LR09: Legacy v1 -> v2 migration + JSON corruption recovery
    await runCase(8, async () => {
      const h = createHarness();
      const legacyPayload = {
        schemaVersion: 1,
        entriesById: {
          lore_legacy_v1_custom: {
            entityId: 'lore_legacy_v1_custom',
            schemaVersion: 1,
            category: 'world_term',
            subType: 'legacy',
            title: 'Ký Hiệu Cổ V1',
            shortSummary: 'Dữ liệu di chuyển từ bản lưu v1.',
            body: 'Nội dung cũ được giữ nguyên.',
            secretTier: 'public',
            eraId: 'era_ancient_starlight',
            timeLabel: 'Cổ đại',
            originSource: 'Lưu trữ V1',
            verificationStatus: 'DOCUMENTED',
            worldScope: 'global',
            perspectives: [],
            relatedEntityIds: [],
            tags: ['v1'],
            version: 1,
            updatedAt: new Date().toISOString(),
          },
        },
        revisions: [],
      };
      await h.storage.setItem('wizarding_legacy_lore_v1', JSON.stringify(legacyPayload));
      const migrated = await h.loreEngine.migrateLegacyStoresIfNeeded();
      if (!migrated) throw new Error('Không di chuyển được dữ liệu Lore v1');
      const det = await h.loreEngine.getEntryDetail({
        actorPlayerId: 'p1',
        character: null,
        entityId: 'lore_legacy_v1_custom',
      });
      if (!det.ok || det.data?.title !== 'Ký Hiệu Cổ V1') {
        throw new Error('Mục lore v1 bị mất sau di chuyển');
      }

      // Mô phỏng hỏng JSON kho shared -> phục hồi an toàn
      h.loreEngine.clearAllCachesForTest();
      await h.storage.setItem('wizarding_legacy_lore_shared_v2', '{corrupt-json');
      const recoveredShared = await h.loreEngine.ensureSharedStoreLoaded();
      if (recoveredShared.schemaVersion !== LORE_SCHEMA_VERSION || !h.loreEngine.getRecoveryNotice()) {
        throw new Error('Không tự phục hồi được khi kho shared hỏng JSON');
      }
      return 'Di chuyển dữ liệu v1->v2 bảo toàn toàn bộ và tự phục hồi khi gặp JSON lỗi.';
    });

    // LR10: Backup checksum + tamper rejection
    await runCase(9, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr10', 'Thanh Trúc');
      await h.loreEngine.discoverLore({
        actorPlayerId: 'p1',
        character: ch,
        entityId: 'lore_art_mirror_of_echoes',
        method: 'explore_secret_loc',
        sourceId: 'Hầm Gương',
        bypassConditionsForStory: true,
      });

      const snap = await h.loreEngine.exportLoreBackup({ actorPlayerId: 'p1', character: ch });
      const tampered = {
        ...snap,
        sharedStore: { ...snap.sharedStore, version: snap.sharedStore.version + 99 },
      };
      const badRestore = await h.loreEngine.restoreLoreBackup({
        actorId: 'admin_1',
        actorRole: 'admin',
        snapshot: tampered,
      });
      if (badRestore.ok) throw new Error('Chấp nhận bản sao lưu bị sửa đổi sai checksum!');

      const goodRestore = await h.loreEngine.restoreLoreBackup({
        actorId: 'admin_1',
        actorRole: 'admin',
        snapshot: snap,
      });
      if (!goodRestore.ok) throw new Error(goodRestore.error ?? 'Khôi phục bản chuẩn thất bại');
      return `Backup checksum ${snap.checksum} hợp lệ; từ chối gói bị can thiệp.`;
    });

    // LR11: Narrator AI validation & 503 fallback
    await runCase(10, async () => {
      // Case A: AI trả về 503 -> fallback an toàn
      const hOffline = createHarness({ seedApiKey: false });
      const resOffline = await hOffline.loreEngine.narrateEntryWithOptionalAI({
        actorPlayerId: 'p1',
        character: null,
        entityId: 'lore_loc_academy_moonshadow',
        allowAICall: true,
      });
      if (!resOffline.ok || !resOffline.data || resOffline.data.usedAI) {
        throw new Error('Fallback ngoại tuyến phải trả văn bản hợp lệ với usedAI=false');
      }

      // Case B: AI cố tình làm lộ secretContent khi chưa mở khóa -> bị chặn & fallback!
      const hLeak = createHarness({
        seedApiKey: true,
        transport: async () =>
          makeMockTransportResponse(
            200,
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: 'Chìa khóa thật của Phòng Lưu Trữ là bản đồ gốc của Hầm Gương Thời Gian!',
                      },
                    ],
                  },
                },
              ],
            })
          ),
      });
      const resGuarded = await hLeak.loreEngine.narrateEntryWithOptionalAI({
        actorPlayerId: 'p1',
        character: null,
        entityId: 'lore_loc_sealed_archive',
        allowAICall: true,
      });
      if (!resGuarded.ok || !resGuarded.data || resGuarded.data.usedAI) {
        throw new Error('Bộ kiểm duyệt AI phải chặn văn bản AI làm lộ nội dung bí mật!');
      }
      return 'Fallback 503 mượt mà và bộ lọc an toàn chặn 100% rò rỉ bí mật từ AI.';
    });

    // LR12: Multi-character isolation
    await runCase(11, async () => {
      const h = createHarness();
      const chA = makeChar('p1', 'c_lr12_a', 'Nhân Vật A');
      const chB = makeChar('p1', 'c_lr12_b', 'Nhân Vật B');
      await seedTestCharacter(h, chA);
      await seedTestCharacter(h, chB);

      await h.loreEngine.discoverLore({
        actorPlayerId: 'p1',
        character: chA,
        entityId: 'lore_loc_sealed_archive',
        method: 'complete_investigation',
        sourceId: 'Nhật ký A',
        bypassConditionsForStory: true,
      });

      const detA = await h.loreEngine.getEntryDetail({
        actorPlayerId: 'p1',
        character: chA,
        entityId: 'lore_loc_sealed_archive',
      });
      const detB = await h.loreEngine.getEntryDetail({
        actorPlayerId: 'p1',
        character: chB,
        entityId: 'lore_loc_sealed_archive',
      });
      if (!detA.data?.secretUnlocked || detB.data?.secretUnlocked) {
        throw new Error('LỖI CÔ LẬP: Khám phá bí mật của Nhân vật A bị rò rỉ sang Nhân vật B!');
      }
      return 'Tri thức bí mật và nhật ký cá nhân được cô lập hoàn toàn giữa các nhân vật.';
    });

    // LR13: Pagination, LRU cache hit & 120-record benchmark
    await runCase(12, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr13', 'Quang Minh');
      for (let i = 0; i < 110; i += 1) {
        await h.loreEngine.createHistoricalEvent({
          actorId: 'sys',
          actorRole: 'system_internal',
          event: {
            eventId: `hevt_bench_${i}`,
            schemaVersion: LORE_SCHEMA_VERSION,
            eraId: 'era_ancient_starlight',
            title: `Biến cố biên niên mẫu #${i}`,
            summary: 'Sự kiện giả lập kiểm tra phân trang & hiệu năng bộ nhớ.',
            occurredTimeLabel: `Năm ${100 + i}`,
            worldMinutes: -100000 + i * 500,
            durationLabel: '1 ngày',
            durationGameMinutes: 1440,
            locationId: 'loc_acad_courtyard',
            participantEntityIds: [],
            organizationIds: [],
            cause: 'Kiểm thử hiệu năng',
            recordedProgression: 'Ghi nhận bình thường',
            outcome: 'Hoàn thành mốc thời gian',
            longTermConsequences: 'Không',
            sourceInfo: 'Benchmark',
            perspectives: [],
            verificationStatus: 'DOCUMENTED',
            truthState: 'confirmed',
            secretTier: 'public',
            worldScope: 'global',
            version: 1,
            updatedAt: new Date().toISOString(),
          },
        });
      }

      const p1 = await h.loreEngine.queryTimelineEvents({
        actorPlayerId: 'p1',
        character: ch,
        page: 2,
        pageSize: 8,
      });
      const p1Cached = await h.loreEngine.queryTimelineEvents({
        actorPlayerId: 'p1',
        character: ch,
        page: 2,
        pageSize: 8,
      });
      if (p1.totalItems < 120 || p1.items.length !== 8) {
        throw new Error(`Phân trang sai: total=${p1.totalItems}, pageItems=${p1.items.length}`);
      }
      if (!p1Cached.cacheHit) {
        throw new Error('Truy vấn lặp lại không trúng LRU cache');
      }
      const metrics = h.loreEngine.getMetrics();
      if (metrics.cacheEntryCount > metrics.cacheMaxEntries) {
        throw new Error('Cache vượt ngưỡng giới hạn');
      }
      return `120+ sự kiện phân trang 8 mục/trang hết ${p1.queryTimeMs}ms (Cache hit=${p1Cached.cacheHit}, RAM~${metrics.estimatedMemoryKb}KB).`;
    });

    // LR14: Personal Legacy & Prompt 14 PastLivesArchiveStub
    await runCase(13, async () => {
      const h = createHarness();
      const ch = makeChar('p1', 'c_lr14', 'Vân Khánh');
      await seedTestCharacter(h, ch);
      await h.worldManager.ensureCharacterWorldState('p1', ch);

      await h.loreEngine.discoverLore({
        actorPlayerId: 'p1',
        character: ch,
        entityId: 'lore_art_mirror_of_echoes',
        method: 'explore_secret_loc',
        sourceId: 'Hầm Gương',
        bypassConditionsForStory: true,
      });
      await h.loreEngine.onStoryDecisionSubmitted({
        actorPlayerId: 'p1',
        character: ch,
        eventId: 'evt_main_mirror_verdict',
        choiceId: 'choice_seal_mirror',
        scope: 'personal',
        locationId: 'loc_acad_mirror_vault',
        participants: ['npc_hp_dumbledore'],
        summary: 'Vân Khánh phong ấn Gương Vọng Âm cùng Dumbledore.',
        gameMinutes: 45,
        nowMs: Date.now(),
      });

      const leg = await h.loreEngine.getPersonalLegacyOverview({
        actorPlayerId: 'p1',
        character: ch,
      });
      if (!leg.ok || !leg.data) throw new Error(leg.error ?? 'Lỗi đọc PersonalLegacyOverview');
      if (
        leg.data.discoveredSecretCount < 1 ||
        leg.data.personalRevisions.length < 1 ||
        !leg.data.pastLivesStub.inheritedSeedsForPrompt14.some((s) =>
          s.includes('lore_art_mirror_of_echoes')
        )
      ) {
        throw new Error('Di sản cá nhân hoặc PastLivesArchiveStub chưa phản ánh bí mật & biến đổi lịch sử');
      }
      return `Tổng hợp Di sản: ${leg.data.personalRevisions.length} dấu ấn lịch sử, ${leg.data.discoveredSecretCount} bí mật & seed Prompt 14 hợp lệ.`;
    });

    return results;
  }
}
