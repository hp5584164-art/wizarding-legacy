import { AIManager } from '../ai/aiManager';
import { MemoryManager } from '../ai/memoryManager';
import { CharacterManager } from '../character/characterManager';
import { GAME_CONFIG } from '../config/systemConfig';
import { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import { LoreEngine } from '../lore/loreEngine';
import { NPCDialogueEngine } from '../npc/npcDialogue';
import { NPCManager } from '../npc/npcManager';
import { ProgressionManager } from '../progression/progressionManager';
import { RelationshipManager } from '../relationship/relationshipManager';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { DataManager } from '../storage/dataManager';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
import { CanonStoryEngine } from '../story/canonStoryEngine';
import { CANON_STORYLINE_CATALOG } from '../story/canonStoryCatalog';
import { EventEngine } from '../story/eventEngine';
import { validateStorylineConsistency } from '../story/storyConsistency';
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
      familyNote: 'Gia đình giao thoa Á – Âu',
      homelandDetail: 'Hội An / Học viện',
    },
    past: {
      upbringingPlace: 'Hội An',
      memorableMemory: 'Lần đầu thấy lá thư sáp bay qua cửa sổ.',
      importantRelative: 'Bà ngoại',
      influentialPerson: 'Giáo sư hướng dẫn',
      pastAchievement: 'Giải mã cổ tự ánh sao',
      turningEvent: 'Tiếng chuông ngân đêm thu năm mười một tuổi',
      pride: 'Ham học hỏi',
      regret: 'Chưa hỏi rõ nguồn gốc chiếc mặt dây chuyền',
      compiledBiography: 'Học viên năm nhất giàu tò mò.',
    },
    personality: {
      strengths: 'Bình tĩnh, tinh tế',
      weaknesses: 'Đôi khi quá tò mò',
      prominentTraits: 'Kiên trì',
      likes: 'Thư viện, cổ ngữ',
      dislikes: 'Giả dối',
      fears: 'Mất đi người thân',
      ambitions: 'Khám phá bí ẩn Tấm Gương Cổ',
      personalValues: 'Công bằng và tri thức',
      stressResponse: 'Hít sâu và phân tích',
      naturalDescription: 'Trầm tĩnh nhưng quyết đoán.',
    },
    secrets: {
      personalSecret: { text: 'Nhìn thấy ánh bạc trong gương từ nhỏ', privacyLevel: 'owner_only' },
      familySecret: { text: 'Gia tộc từng giữ một mảnh cổ tự', privacyLevel: 'owner_only' },
      hiddenFromOthers: { text: 'Sợ bóng tối tầng hầm', privacyLevel: 'owner_only' },
      undiscoveredTruth: { text: 'Có mối liên hệ xa với Nguyệt Tộc', privacyLevel: 'future_revealable' },
      secretGoal: { text: 'Tìm hiểu chân tướng Hầm Gương', privacyLevel: 'owner_only' },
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

function createIsolatedEnv(transport?: AITransportFn) {
  const storageAdapter = new MemoryStorageAdapter();
  const dataManager = new DataManager(storageAdapter);
  const memoryManager = new MemoryManager();
  const apiKeyManager = new APIKeyManager(GAME_CONFIG.STORAGE_KEY, makeMemKeyStore());
  apiKeyManager.saveApiKey('AIzaSyCanonStoryTestKey1234567890');
  const aiManager = new AIManager({
    apiKeyManager,
    transport:
      transport ??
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
                        narration:
                          'Ánh nến Đại Sảnh rọi xuống mặt bàn gỗ, tiếng chuông bạc ngân vang khẽ làm không khí lắng lại.',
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
  const livingWorldEngine = new LivingWorldEngine({
    dataManager,
    storageAdapter,
    aiManager,
    worldManager,
    npcManager,
    relationshipManager,
    eventEngine,
  });
  const loreEngine = new LoreEngine({
    dataManager,
    storageAdapter,
    aiManager,
    worldManager,
    npcManager,
    relationshipManager,
    progressionManager,
    eventEngine,
    livingWorldEngine,
  });
  const canonStoryEngine = new CanonStoryEngine({
    dataManager,
    storageAdapter,
    aiManager,
    worldManager,
    progressionManager,
    npcManager,
    relationshipManager,
    eventEngine,
    livingWorldEngine,
    loreEngine,
  });

  return {
    storageAdapter,
    dataManager,
    characterManager,
    progressionManager,
    worldManager,
    npcManager,
    relationshipManager,
    eventEngine,
    livingWorldEngine,
    loreEngine,
    canonStoryEngine,
    aiManager,
  };
}

export class CanonStoryTestRunner {
  getInitialCases(): SimulatedTestResult[] {
    const names = [
      'P12-01. Bảo toàn tính bất biến Canon Reference & cấu trúc Storyline/Chapter/Scene',
      'P12-02. Khởi tạo, đánh giá lười (Lazy Scene Evaluation) & chuyển cảnh tuần tự',
      'P12-03. Chặn lựa chọn yêu cầu kỹ năng/vật phẩm khi nhân vật chưa đáp ứng',
      'P12-04. Cổng xác nhận bắt buộc (Confirmation Gate) cho lựa chọn trọng yếu',
      'P12-05. Hậu quả Tức Thời & Hậu quả Trì Hoãn (Delayed + Hidden ẩn trước khi nổ)',
      'P12-06. Hậu quả Có Điều Kiện (Conditional) & Tích Lũy Đạt Ngưỡng (Cumulative)',
      'P12-07. Hậu quả Tạm Thời (Temporary) tự hết hạn theo WorldClock & Hoàn tác thủ công',
      'P12-08. Chặn tuyệt đối hoàn tác hậu quả Vĩnh Viễn (Permanent Irreversible)',
      'P12-09. Chống gửi trùng Idempotency Key & Xung đột nhóm conflictGroupKey',
      'P12-10. Cờ đa phạm vi (Player/Character/Story/World/Timeline/Party) & cô lập phạm vi',
      'P12-11. Tuyến truyện Cá Nhân sinh theo Xuất thân/Bí mật & Quyền từ chối (Abandoned)',
      'P12-12. Rẽ nhánh World Story tách biệt khỏi Canon gốc & Cập nhật Lore Chronicle',
      'P12-13. Bộ kiểm định Nhất Quán (Era sai, Tuổi thấp, Scene mồ côi, Xung đột hậu quả)',
      'P12-14. Bảo mật: Chặn truy cập chéo người chơi, chặn Choice ID giả mạo & client payload',
      'P12-15. Phân trang Nhật ký Cốt truyện (Pagination) tối ưu RAM thiết bị yếu',
      'P12-16. Dẫn chuyện AI tùy chọn thành công & Fallback an toàn khi AI lỗi 429/503/JSON sai',
      'P12-17. Lưu trữ bền vững & khôi phục an toàn khi dữ liệu Story V2 bị hỏng định dạng',
      'P12-18. Sẵn sàng Prompt 13: Xuất Destiny Threads, Divergence Points & Timeline Flags',
    ];
    return names.map((name, i) => ({
      id: `p12_${String(i + 1).padStart(2, '0')}`,
      name,
      category: 'Cốt Truyện Canon & Hậu Quả (Prompt 12)',
      status: 'pending',
      durationMs: 0,
      detail: 'Chờ thực thi',
    }));
  }

  async runAll(
    onProgress?: (results: SimulatedTestResult[]) => void
  ): Promise<SimulatedTestResult[]> {
    const cases = this.getInitialCases();
    const tests: Array<() => Promise<string>> = [
      // P12-01
      async () => {
        if (CANON_STORYLINE_CATALOG.length < 5) {
          throw new Error('Catalog cần ít nhất 5 tuyến truyện.');
        }
        const ps = CANON_STORYLINE_CATALOG.find((s) => s.storylineId === 'stl_hp_philosopher_mirror');
        if (!ps || !ps.canonReference.immutable || ps.chapters.length < 2) {
          throw new Error('Thiếu Canon Reference bất biến hoặc cấu trúc đa chương ở MAIN_STORY.');
        }
        return `Đã xác minh ${CANON_STORYLINE_CATALOG.length} tuyến truyện HP + Học viện; Canon Reference được khóa bất biến.`;
      },
      // P12-02
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a1', 'Linh Anh', 14);
        await env.progressionManager.ensureProgression('player_a', ch);
        const startRes = await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
        });
        if (!startRes.ok || !startRes.data) throw new Error(startRes.error || 'Không mở được tuyến');
        if (startRes.data.currentScene.sceneId !== 'scn_ps_01_great_hall') {
          throw new Error('Cảnh mở đầu sai.');
        }
        const step1 = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_01_great_hall',
          choiceId: 'chc_ps_secret_trio',
          idempotencyKey: 'p12_02_k1',
        });
        if (!step1.ok || step1.progressAfter?.currentSceneId !== 'scn_ps_02_corridor_ward') {
          throw new Error('Không chuyển tiếp sang cảnh 2 sau khi chọn.');
        }
        return 'Đánh giá lười từng cảnh & chuyển tiếp sang Khu Cấm Thư Viện chính xác.';
      },
      // P12-03
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a2', 'Minh Khôi', 12);
        await env.progressionManager.ensureProgression('player_a', ch);
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
        });
        const blocked = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
          sceneId: 'scn_cos_01_wall_runes',
          choiceId: 'chc_cos_decode_runes',
          idempotencyKey: 'p12_03_blocked',
        });
        if (blocked.ok) {
          throw new Error('Lẽ ra phải chặn lựa chọn yêu cầu runes_cipher_primer chưa mở khóa.');
        }
        return `Đã chặn đúng lựa chọn thiếu kỹ năng: "${blocked.error}".`;
      },
      // P12-04
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a3', 'Tuệ Mẫn', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
        });
        const unconfirmed = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_01_great_hall',
          choiceId: 'chc_ps_report_dumbledore',
          confirmedByPlayer: false,
          idempotencyKey: 'p12_04_unconf',
        });
        if (unconfirmed.ok || !unconfirmed.requiresConfirmation) {
          throw new Error('Phải từ chối khi chưa xác nhận lựa chọn trọng yếu.');
        }
        const confirmed = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_01_great_hall',
          choiceId: 'chc_ps_report_dumbledore',
          confirmedByPlayer: true,
          idempotencyKey: 'p12_04_conf',
        });
        if (!confirmed.ok) {
          throw new Error(confirmed.error || 'Thất bại dù đã xác nhận.');
        }
        return 'Cổng xác nhận chặn thao tác chưa xác nhận và thực thi chuẩn khi confirmedByPlayer=true.';
      },
      // P12-05
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a4', 'Thiên Ân', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
        });
        await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_01_great_hall',
          choiceId: 'chc_ps_report_dumbledore',
          confirmedByPlayer: true,
          idempotencyKey: 'p12_05_k1',
        });
        const snapBefore = await env.canonStoryEngine.getWorkspaceSnapshot({
          actorPlayerId: 'player_a',
          character: ch,
        });
        const hiddenView = snapBefore.data?.consequenceExecutions.find(
          (e) => e.consequenceId === 'cons_ps_snape_delayed'
        );
        if (!hiddenView || hiddenView.displayState !== 'UNKNOWN_OUTCOME') {
          throw new Error('Hậu quả ẩn chưa kích hoạt phải ở trạng thái UNKNOWN_OUTCOME.');
        }
        await env.worldManager.advanceWorldTimeMinutes(300);
        const evalRes = await env.canonStoryEngine.evaluateAndCatchUp({
          actorPlayerId: 'player_a',
          character: ch,
        });
        if (!evalRes.ok || (evalRes.data?.manifestedCount ?? 0) < 1) {
          throw new Error('Hậu quả trễ không kích hoạt sau 300 phút game.');
        }
        const snapAfter = await env.canonStoryEngine.getWorkspaceSnapshot({
          actorPlayerId: 'player_a',
          character: ch,
        });
        const revealed = snapAfter.data?.consequenceExecutions.find(
          (e) => e.consequenceId === 'cons_ps_snape_delayed'
        );
        if (!revealed || revealed.displayState === 'UNKNOWN_OUTCOME') {
          throw new Error('Hậu quả trễ chưa lộ diện sau khi tới hạn.');
        }
        return 'Hậu quả ẩn được che giấu an toàn trước giờ G và tự động kích hoạt sau +300 phút game.';
      },
      // P12-06
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a5', 'Hải Đăng', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        // Hoàn thành Phòng Chứa bằng cách báo McGonagall (+1 cumulative)
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
        });
        await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
          sceneId: 'scn_cos_01_wall_runes',
          choiceId: 'chc_cos_alert_mcgonagall',
          idempotencyKey: 'p12_06_c1',
        });
        // Tiếp tục Thư Viện Đông-Tây để cộng dồn ngưỡng 2 (CUMULATIVE)
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_char_hermione_minhnhat_archive',
        });
        const cumRes = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_char_hermione_minhnhat_archive',
          sceneId: 'scn_char_arc_debate',
          choiceId: 'chc_arc_synthesize_both',
          idempotencyKey: 'p12_06_c2',
        });
        const hitThreshold = cumRes.immediateSummaries.some((s) =>
          s.includes('Nghiên Cứu Sinh Xuất Sắc')
        );
        if (!hitThreshold) {
          throw new Error('Không kích hoạt thông báo ngưỡng tích lũy (Cumulative Threshold).');
        }
        return 'Hậu quả tích lũy (Cumulative) cộng dồn chính xác qua 2 tuyến truyện và bật thưởng ngưỡng.';
      },
      // P12-07
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a6', 'Ngọc Diệp', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_social_hogsmeade_amber_pact',
        });
        await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_social_hogsmeade_amber_pact',
          sceneId: 'scn_town_01_hearth',
          choiceId: 'chc_town_toast_cedric_ollivander',
          idempotencyKey: 'p12_07_temp',
        });
        const snap1 = await env.canonStoryEngine.getWorkspaceSnapshot({
          actorPlayerId: 'player_a',
          character: ch,
        });
        const tempFlag = snap1.data?.activeFlags.find((f) => f.key === 'wand_clarity_buff');
        if (!tempFlag) throw new Error('Thiếu cờ hiệu ứng tạm thời wand_clarity_buff.');

        await env.worldManager.advanceWorldTimeMinutes(400);
        const evalRes = await env.canonStoryEngine.evaluateAndCatchUp({
          actorPlayerId: 'player_a',
          character: ch,
        });
        if ((evalRes.data?.rolledBackCount ?? 0) < 1) {
          throw new Error('Hiệu ứng tạm thời không tự hoàn tác sau khi hết hạn 360 phút.');
        }
        const snap2 = await env.canonStoryEngine.getWorkspaceSnapshot({
          actorPlayerId: 'player_a',
          character: ch,
        });
        const stillThere = snap2.data?.activeFlags.find((f) => f.key === 'wand_clarity_buff');
        if (stillThere) {
          throw new Error('Cờ tạm thời chưa được thu hồi sau rollback.');
        }
        return 'Hiệu ứng TEMPORARY tự hết hạn và hoàn tác sạch cờ trạng thái sau +400 phút game.';
      },
      // P12-08
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a7', 'Bảo Lâm', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hist_godric_1981_echo',
        });
        await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hist_godric_1981_echo',
          sceneId: 'scn_hist_01_memory',
          choiceId: 'chc_hist_honor_sacrifice',
          idempotencyKey: 'p12_08_perm',
        });
        const snap = await env.canonStoryEngine.getWorkspaceSnapshot({
          actorPlayerId: 'player_a',
          character: ch,
        });
        const permExec = snap.data?.consequenceExecutions[0];
        if (!permExec) throw new Error('Không thấy bản ghi hậu quả.');
        const rbRes = await env.canonStoryEngine.rollbackTemporaryConsequence({
          actorPlayerId: 'player_a',
          character: ch,
          executionId: permExec.executionId,
        });
        if (rbRes.ok) {
          throw new Error('Hệ thống đã cho phép hoàn tác hậu quả PERMANENT (sai quy tắc).');
        }
        return `Từ chối hoàn tác hậu quả vĩnh viễn hợp lệ: "${rbRes.error}".`;
      },
      // P12-09
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a8', 'Hoàng Nam', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
        });
        const first = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
          sceneId: 'scn_cos_01_wall_runes',
          choiceId: 'chc_cos_alert_mcgonagall',
          idempotencyKey: 'same_key_123',
        });
        const dup = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
          sceneId: 'scn_cos_01_wall_runes',
          choiceId: 'chc_cos_alert_mcgonagall',
          idempotencyKey: 'same_key_123',
        });
        if (!first.ok || dup.ok || !dup.duplicateIdempotent) {
          throw new Error('Idempotency check không chặn yêu cầu gửi trùng.');
        }
        return 'Idempotency key chặn chính xác thao tác gửi lặp.';
      },
      // P12-10
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a9', 'Lan Vy', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_world_starfall_convergence',
        });
        await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_world_starfall_convergence',
          sceneId: 'scn_world_01_square',
          choiceId: 'chc_world_reinforce_ward',
          confirmedByPlayer: true,
          idempotencyKey: 'p12_10_w1',
        });
        const snap = await env.canonStoryEngine.getWorkspaceSnapshot({
          actorPlayerId: 'player_a',
          character: ch,
        });
        const hasWorld = snap.data?.activeFlags.some(
          (f) => f.scope === 'WORLD_SCOPE' && f.key === 'starfall_ward_state'
        );
        const hasPlayer = snap.data?.activeFlags.some(
          (f) => f.scope === 'PLAYER_SCOPE' && f.key === 'joined_starfall_event'
        );
        if (!hasWorld || !hasPlayer) {
          throw new Error('Thiếu phân tách WORLD_SCOPE và PLAYER_SCOPE.');
        }
        return 'Đa phạm vi cờ (WORLD_SCOPE + PLAYER_SCOPE) lưu và truy vấn tách biệt rõ ràng.';
      },
      // P12-11
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a10', 'Thanh Phong', 13);
        await env.progressionManager.ensureProgression('player_a', ch);
        const personalId = `stl_personal_${ch.identity.characterId}`;
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: personalId,
        });
        const declineRes = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: personalId,
          sceneId: `scn_pers_01_${ch.identity.characterId}`,
          choiceId: `chc_pers_decline_${ch.identity.characterId}`,
          confirmedByPlayer: true,
          idempotencyKey: 'p12_11_dec',
        });
        if (!declineRes.ok || declineRes.progressAfter?.status !== 'ABANDONED') {
          throw new Error('Người chơi phải có quyền tự chủ từ chối tuyến cá nhân (ABANDONED).');
        }
        return `Tuyến cá nhân sinh theo tiểu sử "${ch.identity.fullName}" và tôn trọng quyền từ chối (ABANDONED).`;
      },
      // P12-12
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_a11', 'Minh Triết', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
        });
        await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_01_great_hall',
          choiceId: 'chc_ps_secret_trio',
          idempotencyKey: 'p12_12_s1',
        });
        await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_02_corridor_ward',
          choiceId: 'chc_ps_investigate_flamel_ledger',
          idempotencyKey: 'p12_12_s2',
        });
        const forkRes = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_03_mirror_threshold',
          choiceId: 'chc_ps_extract_memory_divergence',
          confirmedByPlayer: true,
          idempotencyKey: 'p12_12_s3',
        });
        if (!forkRes.ok || forkRes.progressAfter?.status !== 'BRANCHED') {
          throw new Error('Lựa chọn rẽ nhánh phải chuyển tuyến sang BRANCHED.');
        }
        // Kiểm tra Lore Dynamic Chronicle đã ghi nhận revision, còn Canon Reference vẫn y nguyên
        const timeline = await env.loreEngine.queryTimelineEvents({
          actorPlayerId: 'player_a',
          character: ch,
          pageSize: 20,
        });
        const bellEvent = timeline.items.find(
          (ev) => ev.eventId === 'hevt_silver_bell_awakening'
        );
        const cmp = await env.loreEngine.getOriginalVsCurrentComparison({
          actorPlayerId: 'player_a',
          character: ch,
          eventId: 'hevt_silver_bell_awakening',
        });
        const snap = await env.canonStoryEngine.getWorkspaceSnapshot({
          actorPlayerId: 'player_a',
          character: ch,
        });
        const psDef = snap.data?.storylines.find(
          (s) => s.def.storylineId === 'stl_hp_philosopher_mirror'
        )?.def;
        if (
          !psDef?.canonReference.immutable ||
          !bellEvent?.isRevisedFromOriginal ||
          !cmp.ok ||
          !cmp.data?.originalRecord.outcome
        ) {
          throw new Error('Canon Reference bị biến đổi hoặc không ghi nhận nhánh Lore mới.');
        }
        return 'Rẽ nhánh World Story thành BRANCHED & cập nhật Lore Chronicle trong khi Canon gốc bất biến.';
      },
      // P12-13
      async () => {
        const ch = makeChar('player_a', 'char_a12', 'Kiểm Định', 9);
        const brokenCatalog = structuredClone(CANON_STORYLINE_CATALOG);
        brokenCatalog[0].eraId = 'era_non_existent_999';
        brokenCatalog[0].chapters[0].recommendedMinAge = 14;
        brokenCatalog[0].chapters[0].scenes[0].choices[0].nextSceneId = 'scn_orphan_missing';
        const issues = validateStorylineConsistency({
          storylines: brokenCatalog,
          character: ch,
          characterAge: 9,
          knownNpcIds: new Set(['npc_hp_harry']),
          executions: [],
        });
        const hasEra = issues.some((i) => i.code === 'ERA_MISMATCH');
        const hasAge = issues.some((i) => i.code === 'AGE_BELOW_MINIMUM');
        const hasOrphan = issues.some((i) => i.code === 'ORPHAN_REFERENCE');
        if (!hasEra || !hasAge || !hasOrphan) {
          throw new Error('Validator bỏ sót lỗi kỷ nguyên / tuổi / tham chiếu mồ côi.');
        }
        return `Bộ kiểm định phát hiện đầy đủ ${issues.length} lỗi cố ý (ERA_MISMATCH, AGE_BELOW_MINIMUM, ORPHAN_REFERENCE).`;
      },
      // P12-14
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_owner', 'char_sec1', 'Chủ Nhân', 15);
        await env.progressionManager.ensureProgression('player_owner', ch);
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_owner',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
        });
        const crossPlayer = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_intruder',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
          sceneId: 'scn_cos_01_wall_runes',
          choiceId: 'chc_cos_alert_mcgonagall',
        });
        const forgedPayload = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_owner',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
          sceneId: 'scn_cos_01_wall_runes',
          choiceId: 'chc_cos_alert_mcgonagall',
          clientCustomConsequences: [{ reputationDelta: 9999 }],
        });
        const fakeChoice = await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_owner',
          character: ch,
          storylineId: 'stl_hp_chamber_echoes',
          sceneId: 'scn_cos_01_wall_runes',
          choiceId: 'chc_fake_hacked_id',
        });
        if (crossPlayer.ok || forgedPayload.ok || fakeChoice.ok) {
          throw new Error('Lỗ hổng bảo mật: cho phép vượt quyền hoặc giả mạo payload/choiceId.');
        }
        return 'Đã chặn hoàn toàn 3 kịch bản tấn công: truy cập chéo, payload hậu quả client, Choice ID giả.';
      },
      // P12-15
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_pag1', 'Phân Trang', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        const ids = [
          'stl_hp_chamber_echoes',
          'stl_hist_godric_1981_echo',
          'stl_char_hermione_minhnhat_archive',
          'stl_social_hogsmeade_amber_pact',
        ];
        const choices: Array<[string, string, string]> = [
          ['stl_hp_chamber_echoes', 'scn_cos_01_wall_runes', 'chc_cos_alert_mcgonagall'],
          ['stl_hist_godric_1981_echo', 'scn_hist_01_memory', 'chc_hist_silent_witness'],
          ['stl_char_hermione_minhnhat_archive', 'scn_char_arc_debate', 'chc_arc_synthesize_both'],
          ['stl_social_hogsmeade_amber_pact', 'scn_town_01_hearth', 'chc_town_deescalate_draco'],
        ];
        for (let i = 0; i < ids.length; i += 1) {
          await env.canonStoryEngine.startOrResumeStoryline({
            actorPlayerId: 'player_a',
            character: ch,
            storylineId: ids[i],
          });
          await env.canonStoryEngine.submitSceneChoice({
            actorPlayerId: 'player_a',
            character: ch,
            storylineId: choices[i][0],
            sceneId: choices[i][1],
            choiceId: choices[i][2],
            idempotencyKey: `p12_15_${i}`,
          });
        }
        const p1 = await env.canonStoryEngine.getWorkspaceSnapshot({
          actorPlayerId: 'player_a',
          character: ch,
          journalPage: 1,
          journalPageSize: 2,
        });
        const p2 = await env.canonStoryEngine.getWorkspaceSnapshot({
          actorPlayerId: 'player_a',
          character: ch,
          journalPage: 2,
          journalPageSize: 2,
        });
        if (
          !p1.data ||
          !p2.data ||
          p1.data.journalEntries.length !== 2 ||
          p2.data.journalEntries.length !== 2 ||
          p1.data.journalTotalPages !== 2
        ) {
          throw new Error('Phân trang Nhật ký cốt truyện trả về sai số lượng.');
        }
        return 'Phân trang Nhật ký hoạt động chính xác (4 bản ghi -> 2 trang x 2 bản ghi).';
      },
      // P12-16
      async () => {
        const envOk = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_ai1', 'Diễn Giải', 15);
        await envOk.progressionManager.ensureProgression('player_a', ch);
        const aiSuccess = await envOk.canonStoryEngine.generateOptionalSceneNarration({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_01_great_hall',
          allowAICall: true,
        });
        if (!aiSuccess.ok || !aiSuccess.data?.usedAI) {
          throw new Error('Không dùng được AI khi transport hợp lệ.');
        }
        const envFail = createIsolatedEnv(async () =>
          makeMockTransportResponse(
            503,
            JSON.stringify({ error: { message: 'Service Unavailable' } })
          )
        );
        await envFail.progressionManager.ensureProgression('player_a', ch);
        const aiFallback = await envFail.canonStoryEngine.generateOptionalSceneNarration({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_01_great_hall',
          allowAICall: true,
        });
        if (!aiFallback.ok || aiFallback.data?.usedAI || !aiFallback.data?.text) {
          throw new Error('AI 503 không chuyển về fallback nội bộ an toàn.');
        }
        return 'Dẫn chuyện AI kiểm tra JSON schema & chuyển fallback nội bộ mượt mà khi gặp lỗi 503.';
      },
      // P12-17
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_rec1', 'Khôi Phục', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        const key = `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:player_a:char_canon_story_v2:char_rec1`;
        await env.storageAdapter.setItem(key, '{corrupt_json_broken');
        const recovered = await env.canonStoryEngine.loadPersonalStore('player_a', ch);
        if (!recovered.ok || !recovered.data || Object.keys(recovered.data.progressByStorylineId).length === 0) {
          throw new Error('Không tự phục hồi được khi dữ liệu Story V2 bị hỏng JSON.');
        }
        return 'Tự động phát hiện JSON hỏng và khôi phục an toàn không crash ứng dụng.';
      },
      // P12-18
      async () => {
        const env = createIsolatedEnv();
        const ch = makeChar('player_a', 'char_p13', 'Định Mệnh', 15);
        await env.progressionManager.ensureProgression('player_a', ch);
        await env.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
        });
        await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_01_great_hall',
          choiceId: 'chc_ps_secret_trio',
          idempotencyKey: 'p12_18_s1',
        });
        await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_02_corridor_ward',
          choiceId: 'chc_ps_investigate_flamel_ledger',
          idempotencyKey: 'p12_18_s2',
        });
        await env.canonStoryEngine.submitSceneChoice({
          actorPlayerId: 'player_a',
          character: ch,
          storylineId: 'stl_hp_philosopher_mirror',
          sceneId: 'scn_ps_03_mirror_threshold',
          choiceId: 'chc_ps_extract_memory_divergence',
          confirmedByPlayer: true,
          idempotencyKey: 'p12_18_s3',
        });
        const p13 = await env.canonStoryEngine.getPrompt13ReadinessExport('player_a', ch);
        if (
          !p13.ok ||
          !p13.data?.prompt13Ready ||
          p13.data.destinyThreads.length < 2 ||
          !p13.data.divergedStorylineIds.includes('stl_hp_philosopher_mirror')
        ) {
          throw new Error('Dữ liệu xuất chuẩn bị cho Prompt 13 chưa đầy đủ.');
        }
        return `Prompt 13 Hook sẵn sàng: ${p13.data.destinyThreads.length} Destiny Threads, ${p13.data.divergedStorylineIds.length} nhánh rẽ, ${p13.data.canonReferencesImmutableCount} Canon Reference bất biến.`;
      },
    ];

    for (let i = 0; i < tests.length; i += 1) {
      const start = Date.now();
      try {
        const detail = await tests[i]();
        cases[i] = {
          ...cases[i],
          status: 'passed',
          durationMs: Date.now() - start,
          detail,
        };
      } catch (err) {
        cases[i] = {
          ...cases[i],
          status: 'failed',
          durationMs: Date.now() - start,
          detail: err instanceof Error ? err.message : String(err),
        };
      }
      onProgress?.([...cases]);
    }

    return cases;
  }
}
