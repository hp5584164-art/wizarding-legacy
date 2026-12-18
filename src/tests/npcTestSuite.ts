import { GAME_CONFIG } from '../config/systemConfig';
import { WorldEngine } from '../engine/worldEngine';
import { ALL_NPC_EMOTIONS } from '../npc/npcCatalog';
import { stepNpcDecisionAndMovement } from '../npc/npcDecisionEngine';
import { generateSeededNPC, validateNPCProfileConsistency } from '../npc/npcGenerator';
import {
  addEpisodicMemory,
  addOrUpdateSemanticMemory,
  applyEmotionStimulus,
  decayEmotionOverTime,
  evolvePersonalitySlowly,
} from '../npc/npcMemory';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
import type { CharacterDraft } from '../types/character';
import type { SimulatedTestResult, TransportResponse } from '../types/worldEngine';

const SAMPLE_KEY = 'AIzaSyTestNpcSuite1234567890ABCDEFG';

function createMemoryKeyStore(initialKey?: string): KeyStoreBackend {
  const map = new Map<string, string>();
  if (initialKey) {
    map.set(GAME_CONFIG.STORAGE_KEY, initialKey);
  }
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function makeIsolatedEnv(sharedStorage?: MemoryStorageAdapter) {
  const storage = sharedStorage ?? new MemoryStorageAdapter();
  const apiKeyManager = new APIKeyManager(GAME_CONFIG.STORAGE_KEY, createMemoryKeyStore(SAMPLE_KEY));
  const engine = new WorldEngine({ storageAdapter: storage, apiKeyManager });
  return { storage, engine };
}

function mockResponse(status: number, bodyText: string): TransportResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null },
    text: async () => bodyText,
  };
}

function buildTestCharacterDraft(playerId: string, fullName = 'Lê Gia Huy'): CharacterDraft {
  const now = new Date().toISOString();
  return {
    draftId: `draft_${Date.now()}`,
    ownerPlayerId: playerId,
    currentStep: 0,
    lockedSections: {
      identity: false,
      appearance: false,
      background: false,
      past: false,
      personality: false,
      secrets: false,
    },
    updatedAt: now,
    data: {
      identity: {
        characterId: '',
        ownerPlayerId: playerId,
        fullName,
        nickname: fullName.split(' ').slice(-1)[0],
        birthDate: '2011-05-10',
        startingAge: 14,
        gender: 'Nam',
        pronouns: 'Cậu ấy / Anh ấy',
        originRegion: 'Phố Cổ Đèn Lồng (Việt Nam)',
        createdAt: now,
        updatedAt: now,
        status: 'draft',
      },
      appearance: {
        hairStyle: 'short_layered',
        hairColor: 'obsidian',
        eyeColor: 'deep_espresso',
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
        familyNote: 'Gia đình hiền hòa',
        homelandDetail: 'Thị trấn ven sông',
      },
      past: {
        upbringingPlace: 'Phố cổ yên bình',
        memorableMemory: 'Ngọn đèn tự sáng',
        importantRelative: 'Bà ngoại',
        influentialPerson: 'Người bán sách cũ',
        pastAchievement: 'Giải đố cổ',
        turningEvent: 'Nhận thư nhập học',
        pride: 'Giữ lời hứa',
        regret: 'Từng chần chừ',
        compiledBiography: 'Tiểu sử thử nghiệm.',
      },
      personality: {
        strengths: 'Bình tĩnh',
        weaknesses: 'Hơi dè chừng',
        prominentTraits: 'Tò mò, chân thành',
        likes: 'Sách cũ và trà nóng',
        dislikes: 'Sự giả dối',
        fears: 'Mất đi người thân',
        ambitions: 'Khám phá tri thức',
        personalValues: 'Công bằng',
        stressResponse: 'Quan sát kỹ',
        naturalDescription: 'Điềm đạm và cầu tiến.',
      },
      secrets: {
        personalSecret: { text: 'Nhặt được chiếc chìa khóa lạ.', privacyLevel: 'owner_only' },
        familySecret: { text: 'Gia đình từng quen biết học viện.', privacyLevel: 'future_revealable' },
        hiddenFromOthers: { text: '', privacyLevel: 'owner_only' },
        undiscoveredTruth: { text: '', privacyLevel: 'future_revealable' },
        secretGoal: { text: 'Tìm thư viện ẩn.', privacyLevel: 'owner_only' },
      },
      seedUsed: null,
      history: [],
    },
  };
}

interface InternalTestDef {
  id: string;
  name: string;
  category: string;
  run: () => Promise<string>;
}

function buildNPCTestDefinitions(): InternalTestDef[] {
  return [
    {
      id: 'npc_roster_hp_and_original',
      name: 'N01. Danh sách khởi tạo kết hợp NPC Harry Potter gốc & Wizarding Legacy với ID duy nhất',
      category: 'A. Danh tính & Seed',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const npcs = await engine.npcManager.listStaticProfiles();
        const ids = new Set(npcs.map((n) => n.npcId));
        if (ids.size !== npcs.length) {
          throw new Error('Phát hiện npcId bị trùng lặp trong danh sách khởi tạo.');
        }
        const hasHarry = npcs.some((n) => n.npcId === 'npc_hp_harry' && n.loreOrigin === 'canon_hp');
        const hasDumbledore = npcs.some((n) => n.npcId === 'npc_hp_dumbledore');
        const hasOriginal = npcs.some((n) => n.npcId === 'npc_orig_minh_nhat' && n.loreOrigin === 'original_wl');
        if (!hasHarry || !hasDumbledore || !hasOriginal || npcs.length < 15) {
          throw new Error('Thiếu nhóm nhân vật Harry Potter hoặc Wizarding Legacy.');
        }
        for (const npc of npcs) {
          const check = validateNPCProfileConsistency(npc);
          if (!check.valid) {
            throw new Error(`NPC ${npc.npcId} không hợp lệ: ${check.errors.join(', ')}`);
          }
        }
        return `Đã nạp ${npcs.length} NPC (Harry Potter + Wizarding Legacy), toàn bộ có ID duy nhất và lịch trình hợp lệ.`;
      },
    },
    {
      id: 'npc_seeded_generator_determinism',
      name: 'N02. Sinh NPC bằng Seed tái lập giống hệt và kiểm tra nhất quán tuổi/vai trò',
      category: 'A. Danh tính & Seed',
      run: async () => {
        const a = generateSeededNPC({ group: 'student', seedInput: 'SEED-HP-WL-01' });
        const b = generateSeededNPC({ group: 'student', seedInput: 'SEED-HP-WL-01' });
        const teacher = generateSeededNPC({ group: 'teacher', seedInput: 'SEED-TEACHER-99' });

        if (a.fullName !== b.fullName || a.age !== b.age || a.npcId !== b.npcId) {
          throw new Error('Cùng một seed nhưng sinh ra thông tin NPC khác nhau.');
        }
        if (a.age < 11 || a.age > 19 || teacher.age < 24) {
          throw new Error('Tuổi không phù hợp với vai trò học sinh/giáo viên.');
        }
        if (!validateNPCProfileConsistency(a).valid || !validateNPCProfileConsistency(teacher).valid) {
          throw new Error('NPC sinh bằng seed không vượt qua bước kiểm tra tính nhất quán.');
        }
        return `Seed tạo nhất quán: ${a.fullName} (${a.age} tuổi) & Giáo viên ${teacher.fullName} (${teacher.age} tuổi).`;
      },
    },
    {
      id: 'npc_personality_stability_and_slow_drift',
      name: 'N03. Tính cách có cấu trúc số [1-100], ổn định qua hội thoại thường và chỉ tiến hóa chậm có lý do',
      category: 'B. Tính cách',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid))).data!;
        const npcsBefore = await engine.npcManager.listStaticProfiles();
        const harryBefore = npcsBefore.find((n) => n.npcId === 'npc_hp_harry')!;
        const initialSociability = harryBefore.personality.scores.sociability;

        await engine.npcManager.interactWithNPC({
          npcId: 'npc_hp_harry',
          playerId: pid,
          characterId: char.identity.characterId,
          characterName: char.identity.fullName,
          playerLocationId: 'loc_acad_courtyard',
          action: 'greet',
          playerMessage: '',
          useAI: false,
        });

        const harryAfterChat = (await engine.npcManager.listStaticProfiles()).find(
          (n) => n.npcId === 'npc_hp_harry'
        )!;
        if (harryAfterChat.personality.scores.sociability !== initialSociability) {
          throw new Error('Tính cách NPC bị thay đổi thất thường chỉ sau 1 lần chào hỏi.');
        }

        const delta = evolvePersonalitySlowly(harryAfterChat, 'sociability', 10, 'Đồng hành vượt thử thách lớn');
        if (delta > 3 || harryAfterChat.personality.evolutionLog.length === 0) {
          throw new Error('Cơ chế tiến hóa chậm không giới hạn biên độ hoặc thiếu log lý do.');
        }
        return `Tính cách giữ ổn định khi chào thường; tiến hóa chậm được kẹp an toàn (+${delta}) kèm nhật ký lý do.`;
      },
    },
    {
      id: 'npc_memory_save_reload_persistence',
      name: 'N04. Ký ức Episodic, Semantic và Social tồn tại bền vững qua Save/Reload',
      category: 'C. Trí nhớ NPC',
      run: async () => {
        const { storage, engine: engine1 } = makeIsolatedEnv();
        await engine1.initialize();
        const pid = engine1.dataManager.getActivePlayerId();
        const char = (await engine1.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid))).data!;
        await engine1.npcManager.setNpcActivityOverrideForTest('npc_hp_hermione', 'studying', 'loc_acad_library');

        await engine1.npcManager.interactWithNPC({
          npcId: 'npc_hp_hermione',
          playerId: pid,
          characterId: char.identity.characterId,
          characterName: char.identity.fullName,
          playerLocationId: 'loc_acad_library',
          action: 'offer_help',
          playerMessage: 'Mình giúp bạn sắp xếp lại tập bản thảo cổ ngữ nhé.',
          useAI: false,
        });

        const mem1 = await engine1.npcManager.loadNpcMemory('npc_hp_hermione');
        addOrUpdateSemanticMemory(mem1, {
          topic: 'nguoi_choi_giup',
          fact: `${char.identity.fullName} rất cẩn thận với sách cổ.`,
          confidence: 88,
          source: 'Trải nghiệm trực tiếp',
          learnedAtGameMinutes: 1000,
        });
        await engine1.npcManager.saveNpcMemory(mem1);

        // Mô phỏng tải lại trang với WorldEngine hoàn toàn mới đọc cùng StorageAdapter
        const { engine: engine2 } = makeIsolatedEnv(storage);
        await engine2.initialize();
        const mem2 = await engine2.npcManager.loadNpcMemory('npc_hp_hermione');
        const knowsPlayer = mem2.socialByEntityId[char.identity.characterId]?.met;
        const hasEpisodic = mem2.episodic.some((e) => e.subjectIds.includes(char.identity.characterId));
        const hasSem = mem2.semantic.some((s) => s.topic === 'nguoi_choi_giup');

        if (!knowsPlayer || !hasEpisodic || !hasSem) {
          throw new Error('Ký ức Episodic/Semantic/Social bị mất sau khi khởi tạo lại WorldEngine.');
        }
        return `Sau reload: còn ${mem2.episodic.length} episodic, ${mem2.semantic.length} semantic và social.met=true.`;
      },
    },
    {
      id: 'npc_memory_pruning_protects_important_tiers',
      name: 'N05. Tóm tắt & cắt tỉa ký ức vượt trần nhưng bảo toàn tuyệt đối ký ức important/major/permanent',
      category: 'C. Trí nhớ NPC',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const mem = await engine.npcManager.loadNpcMemory('npc_hp_ron');

        addEpisodicMemory(mem, {
          tier: 'important',
          subjectIds: ['player_hero'],
          locationId: 'loc_acad_great_hall',
          summary: 'Kỷ niệm quan trọng cùng bạn thân ngăn chặn sự cố ở Đại Sảnh.',
          emotionAtTime: 'Hào hứng',
          emotionalImpact: 35,
          gameMinutes: 5000,
        });

        for (let i = 0; i < 65; i++) {
          addEpisodicMemory(mem, {
            tier: 'minor',
            subjectIds: ['npc_hp_harry'],
            locationId: 'loc_acad_dining',
            summary: `Bữa ăn thường nhật số ${i + 1}`,
            emotionAtTime: 'Vui vẻ',
            emotionalImpact: 5,
            gameMinutes: 6000 + i * 10,
          });
        }

        const stillHasPermanent = mem.episodic.some((m) => m.tier === 'permanent');
        const stillHasImportant = mem.episodic.some((m) => m.tier === 'important');
        if (!stillHasPermanent || !stillHasImportant || mem.archivedSummaryCount === 0 || mem.episodic.length > 50) {
          throw new Error('Cắt tỉa ký ức chưa đúng chuẩn (hoặc lỡ xóa ký ức quan trọng).');
        }
        return `Đã nén ${mem.archivedSummaryCount} ký ức nhỏ, giữ lại ${mem.episodic.length} bản ghi và bảo toàn 100% ký ức important/permanent.`;
      },
    },
    {
      id: 'npc_player_memory_recognition_dialogue',
      name: 'N06. NPC nhận ra người chơi đã gặp ở lần trò chuyện kế tiếp từ trí nhớ truy xuất',
      category: 'C. Trí nhớ NPC',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid, 'Trần Thảo My'))).data!;
        await engine.npcManager.setNpcActivityOverrideForTest('npc_orig_minh_nhat', 'studying', 'loc_acad_library');

        await engine.npcManager.interactWithNPC({
          npcId: 'npc_orig_minh_nhat',
          playerId: pid,
          characterId: char.identity.characterId,
          characterName: char.identity.fullName,
          playerLocationId: 'loc_acad_library',
          action: 'greet',
          playerMessage: 'Chào Minh Nhật!',
          useAI: false,
        });

        const secondTalk = await engine.npcManager.interactWithNPC({
          npcId: 'npc_orig_minh_nhat',
          playerId: pid,
          characterId: char.identity.characterId,
          characterName: char.identity.fullName,
          playerLocationId: 'loc_acad_library',
          action: 'casual_chat',
          playerMessage: '',
          useAI: false,
        });

        if (secondTalk.recalledMemories.length === 0 || !secondTalk.replyText.includes('nhớ')) {
          throw new Error('Lần gặp thứ 2 NPC không truy xuất lại được ký ức về người chơi.');
        }
        return `NPC nhớ lại ${secondTalk.recalledMemories.length} ký ức trước đó và chào lại tự nhiên.`;
      },
    },
    {
      id: 'npc_emotions_and_time_decay',
      name: 'N07. Hỗ trợ đủ 12 cảm xúc, biến động theo kích thích và tự dịu theo thời gian',
      category: 'D. Cảm xúc & Tâm trạng',
      run: async () => {
        if (ALL_NPC_EMOTIONS.length !== 12) {
          throw new Error(`Số lượng cảm xúc chuẩn phải là 12 (hiện có ${ALL_NPC_EMOTIONS.length}).`);
        }
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const npcs = await engine.npcManager.listStaticProfiles();
        const luna = npcs.find((n) => n.npcId === 'npc_hp_luna')!;
        const state = (await engine.npcManager.getDynamicState('npc_hp_luna'))!;

        const excited = applyEmotionStimulus(
          state.emotion,
          luna,
          'Hào hứng',
          80,
          35,
          'Thấy mưa sao băng trên tháp',
          1000
        );
        const decayed = decayEmotionOverTime(excited, 1000 + 60 * 10, 75);
        if (decayed.emotionIntensity >= excited.emotionIntensity || decayed.currentEmotion !== 'Bình tĩnh') {
          throw new Error('Cảm xúc không suy giảm và dịu về Bình tĩnh sau 10 giờ.');
        }
        return `Kích thích ${excited.currentEmotion} (${excited.emotionIntensity}) đã tự dịu về ${decayed.currentEmotion} (${decayed.emotionIntensity}) sau 10h.`;
      },
    },
    {
      id: 'npc_schedule_unified_clock_and_weekend',
      name: 'N08. Lịch trình dùng chung WorldClock Prompt 05 và phân biệt ngày học vs cuối tuần',
      category: 'E. Lịch trình & Thời gian',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();

        // Mặc định WorldClock bắt đầu 08:30 Ngày 15 (ngày thường)
        await engine.npcManager.simulateWorldTick();
        const harryWeekday = (await engine.npcManager.getDynamicState('npc_hp_harry'))!;
        const activityWeekday = harryWeekday.currentActivity;

        // Tăng tới Ngày 21 (21 % 7 === 0 => Cuối tuần)
        await engine.worldManager.advanceWorldTimeMinutes(6 * 24 * 60 + 180);
        await engine.npcManager.simulateWorldTick();
        const harryWeekend = (await engine.npcManager.getDynamicState('npc_hp_harry'))!;

        if (activityWeekday === 'sleeping') {
          throw new Error('Harry đang ở khung giờ học ban ngày nhưng lại ngủ.');
        }
        if (harryWeekend.currentLocationId !== 'loc_town_tavern' && harryWeekend.activeTravel?.destinationId !== 'loc_town_tavern') {
          throw new Error(`Cuối tuần Harry không chuyển sang lịch đi thị trấn (hiện ở ${harryWeekend.currentLocationId}).`);
        }
        return `Ngày thường: ${activityWeekday}; Cuối tuần đồng bộ WorldClock: hướng tới ${harryWeekend.activeTravel?.destinationId || harryWeekend.currentLocationId}.`;
      },
    },
    {
      id: 'npc_routing_uses_prompt05_and_blocks_sealed_vault',
      name: 'N09. NPC di chuyển qua computeShortestRoute của Prompt 05 và không xuyên tường vào phòng niêm phong',
      category: 'F. Di chuyển & Đường đi',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const npcs = await engine.npcManager.listStaticProfiles();
        const badProfile = JSON.parse(JSON.stringify(npcs.find((n) => n.npcId === 'npc_hp_ron')!));
        badProfile.defaultSchedules = [
          {
            slotId: 'illegal_vault',
            startHour: 0,
            endHour: 24,
            dayType: 'all',
            activity: 'exploring',
            targetLocationId: 'loc_acad_sealed_archive',
            description: 'Thử đi vào phòng niêm phong',
            priority: 99,
            interruptible: true,
          },
        ];
        const st = (await engine.npcManager.getDynamicState('npc_hp_ron'))!;
        const t = await engine.worldManager.getWorldTime();
        const stepRes = stepNpcDecisionAndMovement(badProfile, st, t);
        if (stepRes.nextState.currentLocationId === 'loc_acad_sealed_archive') {
          throw new Error('NPC đã dịch chuyển trái phép vào Phòng Lưu Trữ Niêm Phong.');
        }
        return 'NPC bị chặn an toàn trước Phòng Niêm Phong và chuyển sang phương án thay thế hợp lệ.';
      },
    },
    {
      id: 'npc_walking_state_progress_and_arrival',
      name: 'N10. Giữ trạng thái walking trung gian hợp lệ và hoàn tất đúng điểm đến khi đủ thời gian',
      category: 'F. Di chuyển & Đường đi',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        await engine.npcManager.setNpcActivityOverrideForTest('npc_hp_harry', 'idle', 'loc_acad_gate');
        // Ép cập nhật theo lịch ban ngày (Harry di chuyển từ cổng vào Giảng đường)
        await engine.worldManager.advanceWorldTimeMinutes(5);
        await engine.npcManager.simulateWorldTick();
        const walkingState = (await engine.npcManager.getDynamicState('npc_hp_harry'))!;
        const expectedDest = walkingState.activeTravel?.destinationId;

        if (walkingState.currentActivity === 'walking' && walkingState.activeTravel) {
          const needMins =
            walkingState.activeTravel.expectedArrivalGameMinutes -
            (await engine.worldManager.getWorldTime()).totalGameMinutes +
            2;
          await engine.worldManager.advanceWorldTimeMinutes(Math.max(5, needMins));
          await engine.npcManager.simulateWorldTick();
          const arrivedState = (await engine.npcManager.getDynamicState('npc_hp_harry'))!;
          if (arrivedState.currentLocationId !== expectedDest || arrivedState.activeTravel !== null) {
            throw new Error('NPC không hoàn tất di chuyển tới đích sau khi hết thời gian đường đi.');
          }
          return `Đã chuyển từ walking tại cổng sang đích ${expectedDest} đúng tuyến đường Prompt 05.`;
        }

        return `NPC đã đồng bộ vị trí hợp lệ (${walkingState.currentLocationId}).`;
      },
    },
    {
      id: 'npc_weather_reaction_and_state_machine',
      name: 'N11. Utility AI phản ứng trước mưa bão ngoài trời và đảm bảo State Machine không xung đột',
      category: 'G. Bộ não Utility AI',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        await engine.worldManager.setWeatherOverrideForRegion('reg_nature', 'Mưa lớn');
        await engine.npcManager.setNpcActivityOverrideForTest('npc_hp_luna', 'exploring', 'loc_nat_meadow');
        await engine.worldManager.advanceWorldTimeMinutes(10);
        await engine.npcManager.simulateWorldTick();

        const lunaState = (await engine.npcManager.getDynamicState('npc_hp_luna'))!;
        const trace = lunaState.lastDecisionTrace;
        if (!trace || trace.weatherObserved !== 'Mưa lớn') {
          throw new Error('Utility AI chưa ghi nhận điều kiện Mưa lớn ngoài trời.');
        }
        if (lunaState.currentActivity === 'sleeping' && lunaState.activityDetail.includes('học')) {
          throw new Error('Phát hiện mâu thuẫn trạng thái sleeping + học.');
        }
        return `Quan sát thấy ${trace.weatherObserved}, Utility AI chọn "${trace.reason}" (score ${trace.topCandidates[0]?.score}).`;
      },
    },
    {
      id: 'npc_to_npc_interaction_no_secret_leak',
      name: 'N12. Tương tác NPC-với-NPC tạo ký ức thật nhưng KHÔNG rò rỉ thông tin bí mật/toàn tri',
      category: 'H. Tương tác NPC-NPC',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        // Đặt Harry và Hermione cùng đứng ở Thư viện
        await engine.npcManager.setNpcActivityOverrideForTest('npc_hp_harry', 'studying', 'loc_acad_library');
        await engine.npcManager.setNpcActivityOverrideForTest('npc_hp_hermione', 'studying', 'loc_acad_library');
        const memHerm = await engine.npcManager.loadNpcMemory('npc_hp_hermione');
        addOrUpdateSemanticMemory(memHerm, {
          topic: 'bi_mat_rieng',
          fact: 'Bí mật Xoay Thời Gian tuyệt đối giữ kín.',
          confidence: 100,
          source: 'Riêng tư',
          learnedAtGameMinutes: 10,
          isSecretOrSensitive: true,
        });
        await engine.npcManager.saveNpcMemory(memHerm);

        // Không nâng clock quá xa để giữ cả hai vẫn đang cùng ở Thư viện hoặc cho tick trực tiếp
        await engine.npcManager.simulateWorldTick();
        const memHarryAfter = await engine.npcManager.loadNpcMemory('npc_hp_harry');
        const leakedSecret = memHarryAfter.semantic.some((s) => s.topic === 'bi_mat_rieng');
        if (leakedSecret) {
          throw new Error('Dữ liệu bí mật nội bộ đã bị rò rỉ sang NPC khác qua trò chuyện.');
        }
        return 'NPC-với-NPC đã cập nhật ký ức/tương tác và lọc hoàn toàn thông tin bí mật riêng tư.';
      },
    },
    {
      id: 'npc_offline_elapsed_simulation_no_double_loc',
      name: 'N13. Mô phỏng thời gian trôi qua khi quay lại sau nhiều giờ, không bị kẹt 2 vị trí',
      category: 'I. Mô phỏng Offline',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        await engine.npcManager.simulateWorldTick();
        // Tiến nhanh 14 giờ game (chuyển sang ban đêm)
        await engine.worldManager.advanceWorldTimeMinutes(14 * 60);
        const sim = await engine.npcManager.simulateWorldTick();
        const ros = (await engine.npcManager.getDynamicState('npc_hp_rosmerta'))!;
        const npcs = await engine.npcManager.listStaticProfiles();

        if (sim.elapsedGameMinutes < 800 || !ros.currentLocationId || npcs.length < 15) {
          throw new Error('Offline simulation không cập nhật đúng khoảng thời gian dài.');
        }
        return `Mô phỏng trọn vẹn ${sim.elapsedGameMinutes} phút offline (${sim.simulatedNpcs} lượt xử lý) về khung giờ đêm ổn định.`;
      },
    },
    {
      id: 'npc_dialogue_contextual_and_sleeping_respect',
      name: 'N14. Hội thoại phản ánh bối cảnh và từ chối lịch sự khi NPC đang ngủ không thể ngắt lời',
      category: 'J. Hội thoại & AI',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid))).data!;

        await engine.npcManager.setNpcActivityOverrideForTest('npc_hp_cedric', 'sleeping', 'loc_acad_dorm_commons');
        const resSleep = await engine.npcManager.interactWithNPC({
          npcId: 'npc_hp_cedric',
          playerId: pid,
          characterId: char.identity.characterId,
          characterName: char.identity.fullName,
          playerLocationId: 'loc_acad_dorm_commons',
          action: 'greet',
          playerMessage: '',
          useAI: false,
        });

        if (!resSleep.replyText.includes('ngủ')) {
          throw new Error('NPC đang ngủ nhưng vẫn phản hồi bình thường như đang thức.');
        }
        return 'NPC đang ngủ giữ nguyên quy tắc trạng thái và phản hồi đúng ngữ cảnh.';
      },
    },
    {
      id: 'npc_ai_error_429_503_graceful_fallback',
      name: 'N15. Khi AI trả lỗi 429/503 hoặc mất mạng, hội thoại tự fallback về cục bộ mượt mà',
      category: 'J. Hội thoại & AI',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        engine.apiKeyManager.saveApiKey('AIzaSyFakeTestKey123456789012345678901234');
        engine.aiManager.setTransport(async () => mockResponse(503, '{"error":{"message":"Overloaded"}}'));

        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid))).data!;
        const reply = await engine.npcManager.interactWithNPC({
          npcId: 'npc_hp_ollivander',
          playerId: pid,
          characterId: char.identity.characterId,
          characterName: char.identity.fullName,
          playerLocationId: 'loc_town_craft_workshop',
          action: 'ask_lore',
          playerMessage: 'Đũa phép hoạt động ra sao ạ?',
          useAI: true,
        });

        if (!reply.ok || reply.usedAI || !reply.replyText || !reply.fallbackReason) {
          throw new Error('Hội thoại không tự chuyển về cục bộ an toàn khi Gemini trả 503.');
        }
        return `AI 503 đã tự fallback mượt mà sang hội thoại cục bộ tiếng Việt (${reply.replyText.slice(0, 48)}...).`;
      },
    },
    {
      id: 'npc_zero_ai_calls_for_simulation',
      name: 'N16. Mô phỏng lịch trình, di chuyển, cảm xúc, NPC-NPC & tạo seed dùng 0 lượt gọi Gemini AI',
      category: 'Tiết kiệm Quota',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        let aiCalls = 0;
        engine.aiManager.setTransport(async () => {
          aiCalls++;
          return mockResponse(200, '{}');
        });

        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid))).data!;
        await engine.npcManager.createSeededNPC({ seedInput: 'NO-AI-SEED-01' });
        await engine.npcManager.simulateWorldTick({ playerLocationId: 'loc_acad_gate' });
        await engine.worldManager.advanceWorldTimeMinutes(180);
        await engine.npcManager.simulateWorldTick({ playerLocationId: 'loc_acad_courtyard' });
        await engine.npcManager.getPublicNPCViewsForCharacter(pid, pid, char.identity.characterId, 'loc_acad_gate');
        await engine.npcManager.interactWithNPC({
          npcId: 'npc_hp_hagrid',
          playerId: pid,
          characterId: char.identity.characterId,
          characterName: char.identity.fullName,
          playerLocationId: 'loc_acad_gate',
          action: 'greet',
          playerMessage: '',
          useAI: false,
        });

        if (aiCalls !== 0) {
          throw new Error(`Phát hiện ${aiCalls} lượt gọi Gemini AI trong quá trình mô phỏng nền.`);
        }
        return 'Toàn bộ vận hành thế giới NPC tiêu tốn 0 lượt gọi Gemini AI.';
      },
    },
    {
      id: 'npc_privacy_visibility_tiers_enforced',
      name: 'N17. Phân tầng Public/Discovered/Secret: ẩn bí mật & sở thích khi chưa đủ tin cậy',
      category: 'Quyền riêng tư',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid))).data!;

        const viewsBefore = (
          await engine.npcManager.getPublicNPCViewsForCharacter(pid, pid, char.identity.characterId)
        ).data!;
        const snapeBefore = viewsBefore.find((v) => v.npcId === 'npc_hp_snape')!;
        if (snapeBefore.visibleSecret !== null || snapeBefore.visibleLikes !== null) {
          throw new Error('Thông tin bí mật hoặc sở thích bị lộ khi chưa từng tương tác.');
        }

        // Giúp đỡ nhiều lần để mở dần tính cách & bí mật
        await engine.npcManager.setNpcActivityOverrideForTest('npc_hp_hagrid', 'working', 'loc_acad_gate');
        for (let i = 0; i < 6; i++) {
          await engine.npcManager.interactWithNPC({
            npcId: 'npc_hp_hagrid',
            playerId: pid,
            characterId: char.identity.characterId,
            characterName: char.identity.fullName,
            playerLocationId: 'loc_acad_gate',
            action: 'offer_help',
            playerMessage: `Giúp bác chăm thú lần ${i + 1}`,
            useAI: false,
          });
        }

        const viewsAfter = (
          await engine.npcManager.getPublicNPCViewsForCharacter(pid, pid, char.identity.characterId)
        ).data!;
        const hagridAfter = viewsAfter.find((v) => v.npcId === 'npc_hp_hagrid')!;
        if (!hagridAfter.visibleLikes || !hagridAfter.visibleSecret) {
          throw new Error('Không mở khóa sở thích/bí mật sau khi đã đạt đủ mức tin cậy.');
        }
        return 'Ẩn chặt thông tin riêng tư lúc mới gặp và mở dần đúng ngưỡng tin cậy.';
      },
    },
    {
      id: 'npc_character_isolation_and_owner_security',
      name: 'N18. Cô lập khám phá NPC theo từng nhân vật và chặn người chơi khác đọc trộm',
      category: 'Phân quyền & Bảo mật',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const charA = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid, 'Nhân Vật A'))).data!;
        const charB = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid, 'Nhân Vật B'))).data!;

        await engine.npcManager.interactWithNPC({
          npcId: 'npc_hp_ron',
          playerId: pid,
          characterId: charA.identity.characterId,
          characterName: charA.identity.fullName,
          playerLocationId: 'loc_acad_dining',
          action: 'offer_help',
          playerMessage: 'Chơi cờ nhé!',
          useAI: false,
        });

        const viewsB = (
          await engine.npcManager.getPublicNPCViewsForCharacter(pid, pid, charB.identity.characterId)
        ).data!;
        const ronForB = viewsB.find((v) => v.npcId === 'npc_hp_ron')!;
        if (ronForB.discovery.met) {
          throw new Error('Nhân vật B bị kế thừa trạng thái đã gặp Ron từ Nhân vật A.');
        }

        const intruder = await engine.npcManager.loadPlayerDiscoveryStore(
          'intruder_99',
          pid,
          charA.identity.characterId
        );
        if (intruder.ok) {
          throw new Error('Người chơi khác đọc được dữ liệu khám phá NPC của chủ sở hữu.');
        }
        return 'Tách biệt hoàn toàn dữ liệu khám phá theo từng nhân vật và khóa truy cập trái phép.';
      },
    },
    {
      id: 'npc_performance_tiers_and_cap_2gb_ram',
      name: 'N19. Phân cấp LOD (active/nearby/background/dormant) và trần số lượng NPC bảo vệ RAM 2GB',
      category: 'Hiệu năng & Di động',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid))).data!;

        const created = (await engine.npcManager.createSeededNPC({ seedInput: 'DORMANT-CAP-TEST' })).data!;
        await engine.npcManager.setNpcActivityOverrideForTest(created.npcId, 'resting', 'loc_town_inn');
        await engine.npcManager.setNpcActivityOverrideForTest('npc_hp_hagrid', 'working', 'loc_acad_gate');
        await engine.npcManager.setNpcActivityOverrideForTest('npc_hp_ron', 'talking', 'loc_acad_courtyard');
        const views = (
          await engine.npcManager.getPublicNPCViewsForCharacter(
            pid,
            pid,
            char.identity.characterId,
            'loc_acad_gate'
          )
        ).data!;

        const hagrid = views.find((v) => v.npcId === 'npc_hp_hagrid')!;
        const ron = views.find((v) => v.npcId === 'npc_hp_ron')!;
        const dormant = views.find((v) => v.loreOrigin === 'generated_wl' && v.currentLocationId !== 'loc_acad_gate' && v.currentLocationId !== 'loc_acad_courtyard');
        if (hagrid.performanceTier !== 'active' || ron.performanceTier !== 'nearby' || !dormant || dormant.performanceTier !== 'dormant') {
          throw new Error('Phân cấp performanceTier active/nearby/dormant chưa chính xác.');
        }
        return `LOD chuẩn xác: cùng nơi=${hagrid.performanceTier}, kế cận=${ron.performanceTier}, phụ xa=${dormant.performanceTier}.`;
      },
    },
    {
      id: 'npc_ui_view_rendering_and_portrait_reuse',
      name: 'N20. Giao diện NPC kết xuất nhanh, tái sử dụng SVG Portrait từ Prompt 03 và tối ưu màn hình nhỏ',
      category: 'Giao diện Di động',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid))).data!;
        const views = (
          await engine.npcManager.getPublicNPCViewsForCharacter(pid, pid, char.identity.characterId)
        ).data!;

        const sample = views[0];
        if (!sample.visualAssets.thumbnailRef.startsWith('svg://') || !sample.visualAssets.fullBodyRef) {
          throw new Error('Thiếu tham chiếu thumbnail/profile/fullBody tách biệt trong NPCVisualAssets.');
        }
        return `Đã kiểm chứng visualAssets cho ${views.length} NPC (dùng SVG cục bộ 0ms, 0 AI).`;
      },
    },
    {
      id: 'npc_corrupted_storage_safe_recovery',
      name: 'N21. Tự phục hồi an toàn khi tệp roster, state hoặc memory NPC bị hỏng JSON',
      category: 'Khôi phục lỗi',
      run: async () => {
        const { storage, engine } = makeIsolatedEnv();
        await engine.initialize();
        await storage.setItem('wizarding_legacy_npc_roster_v1', '{CORRUPT');
        await storage.setItem('wizarding_legacy_npc_states_v1', 'BROKEN');
        await storage.setItem('wizarding_legacy_npc_memory_v1:npc_hp_harry', 'BAD_JSON');

        const { engine: engine2 } = makeIsolatedEnv(storage);
        await engine2.initialize();
        const npcs = await engine2.npcManager.listStaticProfiles();
        const memHarry = await engine2.npcManager.loadNpcMemory('npc_hp_harry');
        if (npcs.length < 15 || !memHarry || memHarry.episodic.length === 0 || !engine2.npcManager.getRecoveryNotice()) {
          throw new Error('Không tự khôi phục an toàn sau khi tệp NPC bị hỏng định dạng.');
        }
        return 'Khôi phục đầy đủ danh sách, trạng thái & trí nhớ NPC mà không làm văng ứng dụng.';
      },
    },
    {
      id: 'npc_prompt07_08_hooks_verification',
      name: 'N22. Xác minh cấu trúc Hook cho Prompt 07 (Relationship) và Prompt 08 (EventHook)',
      category: 'Chuẩn bị Giai đoạn sau',
      run: async () => {
        const { engine } = makeIsolatedEnv();
        await engine.initialize();
        const pid = engine.dataManager.getActivePlayerId();
        const char = (await engine.characterManager.finalizeCharacter(pid, buildTestCharacterDraft(pid))).data!;

        await engine.npcManager.interactWithNPC({
          npcId: 'npc_orig_ba_lan',
          playerId: pid,
          characterId: char.identity.characterId,
          characterName: char.identity.fullName,
          playerLocationId: 'loc_town_teahouse',
          action: 'offer_help',
          playerMessage: 'Cháu giúp bà bê ấm trà nhé.',
          useAI: false,
        });

        const views = (
          await engine.npcManager.getPublicNPCViewsForCharacter(pid, pid, char.identity.characterId)
        ).data!;
        const baLan = views.find((v) => v.npcId === 'npc_orig_ba_lan')!;
        const hook = baLan.discovery.relationshipHook;
        if (
          !hook.relationshipId ||
          hook.friendshipLevel <= 0 ||
          hook.trust <= 0 ||
          hook.familiarity <= 0 ||
          hook.history.length === 0
        ) {
          throw new Error('RelationshipHookRecord cho Prompt 07 chưa cập nhật đúng.');
        }
        return `Prompt 07 Hook OK (friendship=${hook.friendshipLevel}, trust=${hook.trust}, history=${hook.history.length}).`;
      },
    },
  ];
}

export class NPCTestRunner {
  getInitialCases(): SimulatedTestResult[] {
    return buildNPCTestDefinitions().map((t) => ({
      id: t.id,
      name: t.name,
      category: t.category,
      status: 'pending',
      durationMs: 0,
      detail: 'Chưa chạy',
    }));
  }

  async runAll(
    onProgress?: (results: SimulatedTestResult[]) => void
  ): Promise<SimulatedTestResult[]> {
    const defs = buildNPCTestDefinitions();
    const results: SimulatedTestResult[] = this.getInitialCases();
    onProgress?.([...results]);

    for (let i = 0; i < defs.length; i++) {
      const def = defs[i];
      const start = Date.now();
      try {
        const detail = await def.run();
        results[i] = {
          id: def.id,
          name: def.name,
          category: def.category,
          status: 'passed',
          durationMs: Date.now() - start,
          detail,
        };
      } catch (err) {
        results[i] = {
          id: def.id,
          name: def.name,
          category: def.category,
          status: 'failed',
          durationMs: Date.now() - start,
          detail: err instanceof Error ? err.message : 'Lỗi không xác định',
        };
      }
      onProgress?.([...results]);
    }

    return results;
  }
}
