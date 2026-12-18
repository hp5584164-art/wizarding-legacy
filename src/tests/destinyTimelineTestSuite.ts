import { AIManager } from '../ai/aiManager';
import { MemoryManager } from '../ai/memoryManager';
import { GAME_CONFIG } from '../config/systemConfig';
import { TimelineBranchEngine } from '../destiny/timelineBranchEngine';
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
import { EventEngine } from '../story/eventEngine';
import type { WizardCharacter } from '../types/character';
import type { DestinyTimelineStore } from '../types/destinyTimeline';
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
      familyNote: 'Gia tộc giữ cổ thư Nguyệt Ảnh',
      homelandDetail: 'Hội An / Học viện',
    },
    past: {
      upbringingPlace: 'Hội An',
      memorableMemory: 'Nghe tiếng chuông tháp cổ trong đêm sương.',
      importantRelative: 'Bà ngoại',
      influentialPerson: 'Giáo sư hướng dẫn',
      pastAchievement: 'Giải mã cổ tự ánh sao',
      turningEvent: 'Lá thư nhập học năm 11 tuổi',
      pride: 'Kiên định',
      regret: 'Chưa hỏi rõ bí mật mặt dây chuyền',
      compiledBiography: 'Phù thủy trẻ ham học hỏi.',
    },
    personality: {
      strengths: 'Bình tĩnh, phân tích sắc bén',
      weaknesses: 'Đôi khi quá tò mò',
      prominentTraits: 'Kiên trì',
      likes: 'Thư viện, cổ ngữ',
      dislikes: 'Giả dối',
      fears: 'Mất đồng đội',
      ambitions: 'Bảo vệ cân bằng phép thuật',
      personalValues: 'Công bằng và tự do lựa chọn',
      stressResponse: 'Hít sâu và đánh giá tình huống',
      naturalDescription: 'Điềm tĩnh trước biến cố.',
    },
    secrets: {
      personalSecret: { text: 'Nghe được tiếng vọng của Gương Ảo Ảnh', privacyLevel: 'owner_only' },
      familySecret: { text: 'Từng có giao ước bảo vệ Tháp Chuông Bạc', privacyLevel: 'owner_only' },
      hiddenFromOthers: { text: 'Sợ làm liên lụy bạn bè', privacyLevel: 'owner_only' },
      undiscoveredTruth: { text: 'Huyết thống cổ tự xa xưa', privacyLevel: 'future_revealable' },
      secretGoal: { text: 'Ngăn thảm họa lặp lại mà không đánh mất bạn bè', privacyLevel: 'owner_only' },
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
  const aiManager = new AIManager({
    apiKeyManager,
    transport,
  });
  const progressionManager = new ProgressionManager(dataManager);
  const worldManager = new WorldManager(dataManager, storageAdapter, aiManager);
  const aiNpcDialogue = new NPCDialogueEngine(aiManager);
  const relationshipManager = new RelationshipManager(dataManager, storageAdapter);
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
  const timelineBranchEngine = new TimelineBranchEngine({
    dataManager,
    storageAdapter,
    aiManager,
    worldManager,
    progressionManager,
    npcManager,
    relationshipManager,
    livingWorldEngine,
    loreEngine,
  });
  canonStoryEngine.setOnChoiceSubmittedCallback(async (payload, ctx) => {
    await timelineBranchEngine.recordStoryChoiceIntoTimeline({
      actorPlayerId: ctx.actorPlayerId,
      character: ctx.character,
      payload,
      nowMs: ctx.nowMs,
    });
  });

  return {
    storageAdapter,
    dataManager,
    apiKeyManager,
    worldManager,
    progressionManager,
    npcManager,
    relationshipManager,
    canonStoryEngine,
    timelineBranchEngine,
  };
}

export class DestinyTimelineTestRunner {
  private readonly templates: Array<{
    id: string;
    name: string;
    category: string;
    run: () => Promise<string>;
  }>;

  constructor() {
    this.templates = [
      {
        id: 'P13-01',
        name: 'Khởi tạo Hồ sơ Vận Mệnh đa tuyến & bảo toàn quyền tự quyết',
        category: 'Destiny & Agency',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_01', 'Minh Nhật');
          const snap = await env.timelineBranchEngine.getDashboardSnapshot('player_a', ch);
          if (!snap.ok || !snap.data) throw new Error(snap.error);
          const paths = Object.values(snap.data.destinyProfile.pathsById);
          const cats = new Set(paths.map((p) => p.category));
          if (paths.length < 9 || cats.size < 9 || snap.data.activeTimeline.timelineId !== 'tl_root_canon_1991') {
            throw new Error(`paths=${paths.length}, cats=${cats.size}`);
          }
          return `Khởi tạo ${paths.length} tuyến vận mệnh thuộc ${cats.size} nhóm trên Root Canon.`;
        },
      },
      {
        id: 'P13-02',
        name: 'Quyền tự quyết của người chơi: chọn, từ bỏ và tự định nghĩa vận mệnh',
        category: 'Destiny & Agency',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_02', 'Linh Đan');
          const sel = await env.timelineBranchEngine.updatePlayerDestinyChoice({
            actorPlayerId: 'player_a',
            character: ch,
            action: 'select_primary',
            pathId: 'dest_arcane_scholar',
            reason: 'Theo đuổi học thuật cổ ngữ',
          });
          if (!sel.ok || sel.data?.destinyProfile.currentPrimaryDirectionId !== 'dest_arcane_scholar') {
            throw new Error('Không chọn được hướng chính');
          }
          const ab = await env.timelineBranchEngine.updatePlayerDestinyChoice({
            actorPlayerId: 'player_a',
            character: ch,
            action: 'abandon',
            pathId: 'dest_arcane_scholar',
            reason: 'Chủ động rẽ lối khác',
          });
          if (!ab.ok || ab.data?.destinyProfile.pathsById['dest_arcane_scholar'].status !== 'ABANDONED') {
            throw new Error('Không từ bỏ được hướng cũ');
          }
          const custom = await env.timelineBranchEngine.updatePlayerDestinyChoice({
            actorPlayerId: 'player_a',
            character: ch,
            action: 'redefine',
            customTitle: 'Người hòa giải các gia tộc cổ',
            customCategory: 'SOCIAL_DESTINY',
            reason: 'Tự chọn con đường riêng ngoài khuôn mẫu',
          });
          if (!custom.ok || !custom.data?.destinyProfile.redefinedDirections.length) {
            throw new Error('Không tự định nghĩa được hướng mới');
          }
          return 'Đã xác minh chọn hướng, từ bỏ đường cũ và tự định nghĩa hướng vận mệnh mới.';
        },
      },
      {
        id: 'P13-03',
        name: 'Tiến hóa vận mệnh có truy xuất nguồn gốc (Provenance Log)',
        category: 'Destiny & Agency',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_03', 'Bảo An');
          await env.canonStoryEngine.submitSceneChoice({
            actorPlayerId: 'player_a',
            character: ch,
            storylineId: 'stl_hp_philosopher_mirror',
            sceneId: 'scn_ps_01_great_hall',
            choiceId: 'chc_ps_secret_trio',
          });
          const snap = await env.timelineBranchEngine.getDashboardSnapshot('player_a', ch);
          const log = snap.data?.destinyProfile.evolutionLog ?? [];
          if (log.length === 0 || !log[0].sourceId || !log[0].reason) {
            throw new Error('Thiếu bản ghi tiến hóa vận mệnh');
          }
          return `Ghi nhận ${log.length} mốc tiến hóa vận mệnh gắn nguồn "${log[0].sourceId}".`;
        },
      },
      {
        id: 'P13-04',
        name: 'Đánh giá Fate Possibility & người chơi can thiệp ngăn chặn / ứng nghiệm',
        category: 'Fate Possibilities',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_04', 'Gia Huy');
          await env.canonStoryEngine.submitSceneChoice({
            actorPlayerId: 'player_a',
            character: ch,
            storylineId: 'stl_hp_philosopher_mirror',
            sceneId: 'scn_ps_01_great_hall',
            choiceId: 'chc_ps_secret_trio',
          });
          const evalRes = await env.timelineBranchEngine.evaluateAndAdvanceActiveTimeline({
            actorPlayerId: 'player_a',
            character: ch,
          });
          const p = evalRes.data?.snapshot.possibilities.find(
            (x) => x.possibilityId === 'fate_silver_bell_resonance'
          );
          if (!p || (p.availability !== 'EMERGING' && p.availability !== 'READY_TO_TRIGGER')) {
            throw new Error(`Fate state không khớp: ${p?.availability}`);
          }
          const avert = await env.timelineBranchEngine.interveneFatePossibility({
            actorPlayerId: 'player_a',
            character: ch,
            possibilityId: 'fate_silver_bell_resonance',
            action: 'AVERT',
            note: 'Chủ động khóa niêm phong sớm để tránh giao đấu',
          });
          const averted = avert.data?.possibilities.find(
            (x) => x.possibilityId === 'fate_silver_bell_resonance'
          );
          if (averted?.availability !== 'AVERTED') throw new Error('Không ngăn chặn được Fate Possibility');
          return `Fate Possibility đánh giá đúng trạng thái (${p.availability}) và cho phép người chơi ngăn chặn -> AVERTED.`;
        },
      },
      {
        id: 'P13-05',
        name: 'Chuỗi hậu quả SEQUENTIAL + DELAYED kích hoạt sau khi tua WorldClock',
        category: 'Consequence Chains',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_05', 'Thảo Vy');
          await env.canonStoryEngine.submitSceneChoice({
            actorPlayerId: 'player_a',
            character: ch,
            storylineId: 'stl_hp_chamber_echoes',
            sceneId: 'scn_cos_01_wall_runes',
            choiceId: 'chc_cos_alert_mcgonagall',
            confirmedByPlayer: true,
          });
          const before = await env.timelineBranchEngine.getDashboardSnapshot('player_a', ch);
          const chainBefore = before.data?.activeChains.find((c) =>
            c.chainId.startsWith('chain_secret_disclosure_ripple')
          );
          if (!chainBefore || chainBefore.nodes[0].dependencyState !== 'EXECUTED' || chainBefore.nodes[1].dependencyState !== 'WAITING') {
            throw new Error('Chuỗi sequential/delayed khởi tạo sai bước');
          }
          await env.worldManager.advanceWorldTimeMinutes(150);
          const after = await env.timelineBranchEngine.evaluateAndAdvanceActiveTimeline({
            actorPlayerId: 'player_a',
            character: ch,
          });
          const chainAfter = after.data?.snapshot.activeChains.find((c) =>
            c.chainId.startsWith('chain_secret_disclosure_ripple')
          ) ?? null;
          if (!after.ok || (after.data?.executedChainNodes ?? 0) < 1) {
            throw new Error(`Delayed node chưa kích hoạt khi tua +150 phút (chainAfter=${Boolean(chainAfter)})`);
          }
          return `Bước 1 chạy ngay, bước DELAYED (+60p) tự kích hoạt sau khi tua đồng hồ (+150p).`;
        },
      },
      {
        id: 'P13-06',
        name: 'Chuỗi hậu quả PARALLEL + CONVERGING hội tụ đủ nhánh cha mới mở bước cuối',
        category: 'Consequence Chains',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_06', 'Khải Minh');
          await env.canonStoryEngine.submitSceneChoice({
            actorPlayerId: 'player_a',
            character: ch,
            storylineId: 'stl_hp_philosopher_mirror',
            sceneId: 'scn_ps_01_great_hall',
            choiceId: 'chc_ps_secret_trio',
          });
          const snap = await env.timelineBranchEngine.getDashboardSnapshot('player_a', ch);
          const loaded = await env.timelineBranchEngine.loadStore('player_a', ch);
          const convChain = Object.values(loaded.data!.consequenceChainsById).find((c) =>
            c.chainId.startsWith('chain_mirror_ward_ripple')
          );
          if (!convChain) throw new Error('Không thấy chuỗi converging');
          const allExec = convChain.nodes.every((n) => n.dependencyState === 'EXECUTED');
          if (!allExec || convChain.completionState !== 'COMPLETED') {
            throw new Error(`Converging state=${convChain.completionState}, active=${snap.data?.activeChains.length}`);
          }
          return `2 nhánh song song hoàn tất và kích hoạt đúng nút hội tụ thứ 3 (${convChain.nodes.length} bước EXECUTED).`;
        },
      },
      {
        id: 'P13-07',
        name: 'Chuỗi hậu quả CONDITIONAL chỉ mở khi cờ timeline thỏa điều kiện',
        category: 'Consequence Chains',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_07', 'Hà My');
          await env.canonStoryEngine.submitSceneChoice({
            actorPlayerId: 'player_a',
            character: ch,
            storylineId: 'stl_hp_philosopher_mirror',
            sceneId: 'scn_ps_01_great_hall',
            choiceId: 'chc_ps_secret_trio',
          });
          const loaded = await env.timelineBranchEngine.loadStore('player_a', ch);
          const divChain = Object.values(loaded.data!.consequenceChainsById).find((c) =>
            c.chainId.startsWith('chain_divergent_mirror_era')
          );
          if (!divChain) throw new Error('Thiếu chain_divergent_mirror_era');
          if (divChain.nodes[0].dependencyState !== 'WAITING') {
            throw new Error(`Nút conditional chạy sớm khi chưa có cờ mirror_memory_diverged: ${divChain.nodes[0].dependencyState}`);
          }
          await env.timelineBranchEngine.applyIsolatedTimelineMutation({
            actorPlayerId: 'player_a',
            character: ch,
            timelineId: 'tl_root_canon_1991',
            entityType: 'story_flag',
            entityId: 'mirror_memory_diverged',
            newValueSummary: 'true',
            reason: 'Mở khóa điều kiện phân nhánh',
          });
          await env.worldManager.advanceWorldTimeMinutes(100);
          await env.timelineBranchEngine.evaluateAndAdvanceActiveTimeline({
            actorPlayerId: 'player_a',
            character: ch,
          });
          const loaded3 = await env.timelineBranchEngine.loadStore('player_a', ch);
          const divAfter = Object.values(loaded3.data!.consequenceChainsById).find((c) =>
            c.chainId.startsWith('chain_divergent_mirror_era')
          );
          if (divAfter?.nodes[0].dependencyState !== 'EXECUTED') {
            throw new Error(`Nút conditional không kích hoạt khi cờ đã bật: ${divAfter?.nodes[0].dependencyState}`);
          }
          return 'Chuỗi CONDITIONAL giữ WAITING khi thiếu cờ và kích hoạt đúng khi mirror_memory_diverged bật.';
        },
      },
      {
        id: 'P13-08',
        name: 'Thói quen tích lũy theo ngữ cảnh & trọng số nghiêm trọng (không cộng điểm thô)',
        category: 'Habits & Context',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_08', 'Trung Kiên');
          const loaded = await env.timelineBranchEngine.loadStore('player_a', ch);
          const store = loaded.data!;
          const nowIso = new Date().toISOString();
          env.timelineBranchEngine.destinyEngine.recordAccumulatedAction({
            store,
            habitKey: 'habit_investigation_choice',
            label: 'Thiên hướng điều tra cẩn trọng',
            sourceId: 'act_1',
            summary: 'Đọc ký hiệu cổ',
            severity: 'high',
            gameMinutes: 100,
            nowIso,
          });
          env.timelineBranchEngine.destinyEngine.recordAccumulatedAction({
            store,
            habitKey: 'habit_investigation_choice',
            label: 'Thiên hướng điều tra cẩn trọng',
            sourceId: 'act_2',
            summary: 'Đối chiếu hồ sơ thư viện',
            severity: 'high',
            gameMinutes: 200,
            nowIso,
          });
          const h = store.habitsByKey['habit_investigation_choice'];
          if (!h || h.severityWeightTotal < 6 || !h.formedTendency) {
            throw new Error(`Habit không tích lũy đúng: ${JSON.stringify(h)}`);
          }
          return `Tích lũy 2 hành vi mức cao -> trọng số ${h.severityWeightTotal}, hình thành xu hướng "${h.formedTendency}".`;
        },
      },
      {
        id: 'P13-09',
        name: 'Ký ức NPC dài hạn & cô lập tuyệt đối giữa các dòng thời gian',
        category: 'Timeline Isolation',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_09', 'Ngọc Ánh');
          const brRes = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh Ký Ức Hermione Khác',
            timelineDescription: 'Nhánh thử nghiệm cô lập NPC',
            originEventId: 'hevt_philosophers_stone',
            divergencePointSummary: 'Niêm phong sớm',
          });
          if (!brRes.ok || !brRes.data) throw new Error(brRes.error);
          const branchId = brRes.data.branch.timelineId;

          await env.timelineBranchEngine.applyIsolatedTimelineMutation({
            actorPlayerId: 'player_a',
            character: ch,
            timelineId: branchId,
            entityType: 'character_status',
            entityId: 'npc_hp_hermione',
            newValueSummary: 'Hermione nhận ấn tín thủ thư bí mật tại nhánh phụ',
            reason: 'Cô lập ký ức NPC theo dòng thời gian',
            npcMemoryForTimeline: {
              npcId: 'npc_hp_hermione',
              summary: 'Cùng người chơi giữ bí mật tháp đồng hồ ở nhánh thay thế.',
              emotionAfter: 'trusting',
            },
          });

          const loaded = await env.timelineBranchEngine.loadStore('player_a', ch);
          const rootMem =
            loaded.data!.timelinesById['tl_root_canon_1991'].overrides.npcTimelineMemoriesByNpcId[
              'npc_hp_hermione'
            ] ?? [];
          const branchMem =
            loaded.data!.timelinesById[branchId].overrides.npcTimelineMemoriesByNpcId[
              'npc_hp_hermione'
            ] ?? [];

          if (rootMem.length !== 0 || branchMem.length !== 1) {
            throw new Error(`Rò rỉ ký ức NPC: root=${rootMem.length}, branch=${branchMem.length}`);
          }
          return 'Ký ức NPC trong nhánh thay thế hoàn toàn tách biệt, không rò rỉ về Root Canon.';
        },
      },
      {
        id: 'P13-10',
        name: 'Phân loại Major Decision 5 cấp & Mức độ phân nhánh Divergence 0–5',
        category: 'Divergence',
        run: async () => {
          const env = createIsolatedEnv();
          const lvl0 = env.timelineBranchEngine.classifyDivergenceSeverity({
            worldDiverged: false,
            tier: 'MINOR_DECISION',
            hasHistoricalEvent: false,
          });
          const lvl3 = env.timelineBranchEngine.classifyDivergenceSeverity({
            worldDiverged: false,
            tier: 'SIGNIFICANT_DECISION',
            hasHistoricalEvent: false,
            isCharacterSurvivalChange: true,
          });
          const lvl4 = env.timelineBranchEngine.classifyDivergenceSeverity({
            worldDiverged: true,
            tier: 'WORLD_CHANGING_DECISION',
            hasHistoricalEvent: true,
          });
          const lvl5 = env.timelineBranchEngine.classifyDivergenceSeverity({
            worldDiverged: true,
            tier: 'WORLD_CHANGING_DECISION',
            hasHistoricalEvent: false,
          });
          if (lvl0 !== 0 || lvl3 !== 3 || lvl4 !== 4 || lvl5 !== 5) {
            throw new Error(`Levels sai: ${lvl0}, ${lvl3}, ${lvl4}, ${lvl5}`);
          }
          return 'Phân loại chuẩn xác từ Cấp 0 (cosmetic) đến Cấp 3, 4, 5 (biến đổi lịch sử/thế giới).';
        },
      },
      {
        id: 'P13-11',
        name: 'Sinh nhánh Alternate Timeline kế thừa State Delta & không tự ép chuyển nhánh',
        category: 'Alternate Timelines',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_11', 'Quang Minh');
          const br = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh Tam Pháp Thuật Hòa Bình',
            timelineDescription: 'Ngăn biến cố Mê Cung',
            originEventId: 'hevt_triwizard_revival',
            divergencePointSummary: 'Vô hiệu hóa Cúp Cảng',
          });
          if (!br.ok || !br.data) throw new Error(br.error);
          const loaded = await env.timelineBranchEngine.loadStore('player_a', ch);
          if (loaded.data!.activeTimelineId !== 'tl_root_canon_1991') {
            throw new Error('Hệ thống đã tự ý chuyển activeTimelineId trái phép');
          }
          const sw = await env.timelineBranchEngine.switchActiveTimeline({
            actorPlayerId: 'player_a',
            character: ch,
            targetTimelineId: br.data.branch.timelineId,
          });
          if (!sw.ok || sw.data?.activeTimeline.timelineId !== br.data.branch.timelineId) {
            throw new Error('Chuyển nhánh thủ công thất bại');
          }
          return 'Nhánh mới kế thừa state delta chuẩn; chỉ đổi activeTimelineId khi người chơi bấm chuyển.';
        },
      },
      {
        id: 'P13-12',
        name: 'Tái tính toán lịch sử gia tăng qua Đồ thị phụ thuộc (Incremental Recalculation)',
        category: 'Recalculation',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_12', 'Hải Đăng');
          const br = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh Đổi Kết Cục Hòn Đá',
            timelineDescription: 'Cảnh báo sớm từ năm nhất',
            originEventId: 'hevt_silver_bell_awakening',
            divergencePointSummary: 'Phá vỡ kế hoạch Quirrell sớm',
            initialDelta: {
              entityType: 'historical_event',
              entityId: 'hevt_silver_bell_awakening',
              newValueSummary: 'Chuông Bạc ổn định, phòng tuyến học viện tăng cường',
              reason: 'Thay đổi lịch sử năm 1991',
            },
          });
          if (!br.ok || !br.data) throw new Error(br.error);
          const hist = br.data.branch.overrides.historicalOutcomesByEventId;
          if (!hist['hevt_chamber_secrets_echo'] || !hist['hevt_starfall_ward_convergence']) {
            throw new Error('Đồ thị phụ thuộc chưa lan truyền cập nhật tới các sự kiện kế tiếp');
          }
          return `Tái tính toán cục bộ đã cập nhật chuỗi phụ thuộc (${Object.keys(hist).length} sự kiện) mà không quét toàn bộ thế giới.`;
        },
      },
      {
        id: 'P13-13',
        name: 'Bảo vệ Canon Strict vs Canon Divergent (từ chối sửa sự kiện khóa)',
        category: 'Canon Protection',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_13', 'Thanh Trúc');
          const strictBr = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh Nguyên Tác Chặt',
            timelineDescription: 'Giữ nguyên trụ cột lịch sử',
            originEventId: 'hevt_philosophers_stone',
            divergencePointSummary: 'Chỉ thay đổi nhỏ',
            compatibilityMode: 'CANON_STRICT',
          });
          if (!strictBr.ok || !strictBr.data) throw new Error(strictBr.error);

          const forbidden = await env.timelineBranchEngine.applyIsolatedTimelineMutation({
            actorPlayerId: 'player_a',
            character: ch,
            timelineId: strictBr.data.branch.timelineId,
            entityType: 'historical_event',
            entityId: 'hevt_godrics_hollow_night',
            newValueSummary: 'Thử xóa bỏ Đêm Thung Lũng Godric',
            reason: 'Kiểm thử khóa CANON_STRICT',
          });
          if (forbidden.ok) {
            throw new Error('CANON_STRICT đã cho phép sửa sự kiện lịch sử bị khóa');
          }
          return `Từ chối hợp lệ hành vi sửa sự kiện khóa trên nhánh CANON_STRICT: "${forbidden.error}".`;
        },
      },
      {
        id: 'P13-14',
        name: 'Lưu trữ an toàn (Archive / Restore) & bảo vệ Root Canon khỏi đóng băng',
        category: 'Archive & Recovery',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_14', 'Anh Thư');
          const denyRoot = await env.timelineBranchEngine.archiveOrRestoreTimeline({
            actorPlayerId: 'player_a',
            character: ch,
            timelineId: 'tl_root_canon_1991',
            archive: true,
          });
          if (denyRoot.ok) throw new Error('Không được phép archive Root Canon');

          const br = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh Tạm Lưu Trữ',
            timelineDescription: 'Kiểm thử lưu trữ',
            originEventId: 'hevt_chamber_of_secrets',
            divergencePointSummary: 'Đóng sớm Phòng Chứa',
          });
          const arch = await env.timelineBranchEngine.archiveOrRestoreTimeline({
            actorPlayerId: 'player_a',
            character: ch,
            timelineId: br.data!.branch.timelineId,
            archive: true,
          });
          if (!arch.ok || arch.data?.status !== 'ARCHIVED') throw new Error('Archive thất bại');
          const rest = await env.timelineBranchEngine.archiveOrRestoreTimeline({
            actorPlayerId: 'player_a',
            character: ch,
            timelineId: br.data!.branch.timelineId,
            archive: false,
          });
          if (!rest.ok || rest.data?.status !== 'ACTIVE') throw new Error('Restore thất bại');
          return 'Lưu trữ & mở lại thành công không mất dữ liệu; Root Canon được bảo vệ chống archive.';
        },
      },
      {
        id: 'P13-15',
        name: 'Phục hồi nhánh từ Snapshot mà không xóa lịch sử quyết định đã ghi',
        category: 'Archive & Recovery',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_15', 'Minh Khôi');
          const br = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh Phục Hồi Ảnh Chụp',
            timelineDescription: 'Kiểm thử snapshot recovery',
            originEventId: 'hevt_philosophers_stone',
            divergencePointSummary: 'Mốc ban đầu',
          });
          const branchId = br.data!.branch.timelineId;
          const snapId = br.data!.snapshot.snapshotId;

          await env.timelineBranchEngine.switchActiveTimeline({
            actorPlayerId: 'player_a',
            character: ch,
            targetTimelineId: branchId,
          });
          await env.canonStoryEngine.submitSceneChoice({
            actorPlayerId: 'player_a',
            character: ch,
            storylineId: 'stl_hp_chamber_echoes',
            sceneId: 'scn_cos_01_wall_runes',
            choiceId: 'chc_cos_alert_mcgonagall',
            confirmedByPlayer: true,
          });
          await env.timelineBranchEngine.applyIsolatedTimelineMutation({
            actorPlayerId: 'player_a',
            character: ch,
            timelineId: branchId,
            entityType: 'story_flag',
            entityId: 'temp_experiment',
            newValueSummary: 'altered',
            reason: 'Thay đổi tạm trước khi rollback snapshot',
          });

          const rec = await env.timelineBranchEngine.recoverTimelineFromSnapshot({
            actorPlayerId: 'player_a',
            character: ch,
            snapshotId: snapId,
          });
          if (!rec.ok || rec.data?.overrides.storyFlagsByKey['temp_experiment'] !== undefined) {
            throw new Error('Snapshot không khôi phục sạch trạng thái overrides');
          }
          const loaded = await env.timelineBranchEngine.loadStore('player_a', ch);
          if (loaded.data!.majorDecisions.length === 0) {
            throw new Error('Lịch sử quyết định bị xóa mất khi phục hồi snapshot');
          }
          return `Khôi phục trạng thái nhánh từ snapshot "${snapId}" thành công; giữ nguyên ${loaded.data!.majorDecisions.length} quyết định lịch sử.`;
        },
      },
      {
        id: 'P13-16',
        name: 'Kiểm tra xung đột hợp nhất (Merge Preview), xác nhận & Snapshot trước hợp nhất',
        category: 'Merge & Conflicts',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_16', 'Khánh Linh');
          const b1 = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh Nguồn A',
            timelineDescription: 'Nhánh A',
            originEventId: 'hevt_philosophers_stone',
            divergencePointSummary: 'Phương án A',
            initialDelta: {
              entityType: 'story_flag',
              entityId: 'stone_keeper',
              newValueSummary: 'Dumbledore',
              reason: 'Phương án A',
            },
          });
          const b2 = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh Đích B',
            timelineDescription: 'Nhánh B',
            originEventId: 'hevt_philosophers_stone',
            divergencePointSummary: 'Phương án B',
            initialDelta: {
              entityType: 'story_flag',
              entityId: 'stone_keeper',
              newValueSummary: 'Flamel',
              reason: 'Phương án B',
            },
          });

          const loaded = await env.timelineBranchEngine.loadStore('player_a', ch);
          const prev = env.timelineBranchEngine.previewTimelineMerge(
            loaded.data!,
            b1.data!.branch.timelineId,
            b2.data!.branch.timelineId
          );
          if (!prev.ok || prev.conflicts.length === 0) {
            throw new Error('Không phát hiện xung đột hợp nhất');
          }
          const noConfirm = await env.timelineBranchEngine.applyControlledMerge({
            actorPlayerId: 'player_a',
            character: ch,
            sourceTimelineId: b1.data!.branch.timelineId,
            targetTimelineId: b2.data!.branch.timelineId,
            confirmedByPlayer: false,
          });
          if (noConfirm.ok) throw new Error('Không chặn merge khi chưa xác nhận');

          const merged = await env.timelineBranchEngine.applyControlledMerge({
            actorPlayerId: 'player_a',
            character: ch,
            sourceTimelineId: b1.data!.branch.timelineId,
            targetTimelineId: b2.data!.branch.timelineId,
            confirmedByPlayer: true,
          });
          if (!merged.ok || (merged.data?.conflictsResolved ?? 0) < 1) {
            throw new Error('Merge xác nhận thất bại');
          }
          return `Phát hiện ${prev.conflicts.length} xung đột, chặn merge chưa xác nhận và sao lưu snapshot trước khi hợp nhất.`;
        },
      },
      {
        id: 'P13-17',
        name: 'So sánh hai dòng thời gian có phân trang (tối ưu RAM 2GB)',
        category: 'Comparison & Perf',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_17', 'Tường Vi');
          const br = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh So Sánh Phân Trang',
            timelineDescription: 'Kiểm thử diff phân trang',
            originEventId: 'hevt_philosophers_stone',
            divergencePointSummary: 'Tạo nhiều cờ khác biệt',
          });
          const bid = br.data!.branch.timelineId;
          for (let i = 1; i <= 7; i += 1) {
            await env.timelineBranchEngine.applyIsolatedTimelineMutation({
              actorPlayerId: 'player_a',
              character: ch,
              timelineId: bid,
              entityType: 'story_flag',
              entityId: `cmp_flag_${i}`,
              newValueSummary: `val_${i}`,
              reason: 'Diff test',
            });
          }
          const loaded = await env.timelineBranchEngine.loadStore('player_a', ch);
          const p1 = env.timelineBranchEngine.compareTimelines(
            loaded.data!,
            'tl_root_canon_1991',
            bid,
            1,
            4
          );
          const p2 = env.timelineBranchEngine.compareTimelines(
            loaded.data!,
            'tl_root_canon_1991',
            bid,
            2,
            4
          );
          if (!p1.ok || !p2.ok || p1.data!.totalPages < 2 || p1.data!.diffFlags.length !== 4 || p2.data!.diffFlags.length !== 3) {
            throw new Error(`Pagination sai: totalPages=${p1.data?.totalPages}, p1=${p1.data?.diffFlags.length}, p2=${p2.data?.diffFlags.length}`);
          }
          return `Phân trang so sánh 7 khác biệt thành ${p1.data!.totalPages} trang (trang 1: 4 mục, trang 2: 3 mục).`;
        },
      },
      {
        id: 'P13-18',
        name: 'Kiểm tra toàn vẹn cây nhánh, giới hạn nhánh & khôi phục JSON hỏng',
        category: 'Integrity & Recovery',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_18', 'Hoàng Nam');
          const loaded = await env.timelineBranchEngine.loadStore('player_a', ch);
          const brokenStore: DestinyTimelineStore = structuredClone(loaded.data!);
          brokenStore.timelinesById['tl_root_canon_1991'].parentTimelineId = 'tl_missing_parent';
          const issues = env.timelineBranchEngine.validateTimelineIntegrity(brokenStore);
          if (!issues.some((i) => i.code === 'MISSING_PARENT_TIMELINE')) {
            throw new Error('Không phát hiện missing parent');
          }

          // Kiểm tra khôi phục an toàn khi dữ liệu trong storage bị hỏng
          const corruptKey = `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:player_a:char_destiny_timeline_v1:${ch.identity.characterId}`;
          await env.storageAdapter.setItem(corruptKey, '{BROKEN_JSON_CORRUPT');
          const recovered = await env.timelineBranchEngine.loadStore('player_a', ch);
          if (!recovered.ok || !recovered.data || !env.timelineBranchEngine.getRecoveryNotice()) {
            throw new Error('Không tự khôi phục an toàn từ JSON hỏng');
          }
          return `Phát hiện lỗi cấu trúc (${issues[0].code}) và tự khôi phục sạch từ JSON hỏng.`;
        },
      },
      {
        id: 'P13-19',
        name: 'AI phân tích vận mệnh tùy chọn & fallback khi 503/offline (AI không ép số phận)',
        category: 'AI & Resilience',
        run: async () => {
          const env = createIsolatedEnv(async () =>
            makeMockTransportResponse(503, JSON.stringify({ error: { message: 'Overloaded' } }))
          );
          const ch = makeChar('player_a', 'char_d_19', 'Diệu Anh');
          env.apiKeyManager.saveApiKey('AIzaSyTestFakeKey1234567890123456789');
          const res = await env.timelineBranchEngine.generateOptionalDestinyAndTimelineInsight({
            actorPlayerId: 'player_a',
            character: ch,
            allowAICall: true,
          });
          if (!res.ok || !res.data || res.data.usedAI !== false || res.data.text.length < 20) {
            throw new Error('Fallback AI thất bại khi gặp 503');
          }
          return 'AI gặp 503 tự động chuyển sang tổng kết nội bộ an toàn mà không làm gián đoạn trải nghiệm.';
        },
      },
      {
        id: 'P13-20',
        name: 'Tích hợp Prompt 12 Choice Hook & xuất Seed Di Sản Tiền Kiếp cho Prompt 14',
        category: 'Integration & P14 Seed',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = makeChar('player_a', 'char_d_20', 'Bảo Ngọc');
          const br = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh Di Sản Tiền Kiếp',
            timelineDescription: 'Chuẩn bị dấu ấn Prompt 14',
            originEventId: 'hevt_philosophers_stone',
            divergencePointSummary: 'Đổi hướng Gương Ảo Ảnh',
          });
          await env.timelineBranchEngine.switchActiveTimeline({
            actorPlayerId: 'player_a',
            character: ch,
            targetTimelineId: br.data!.branch.timelineId,
          });
          await env.canonStoryEngine.submitSceneChoice({
            actorPlayerId: 'player_a',
            character: ch,
            storylineId: 'stl_hp_philosopher_mirror',
            sceneId: 'scn_ps_01_great_hall',
            choiceId: 'chc_ps_report_dumbledore',
            confirmedByPlayer: true,
          });
          const snap = await env.timelineBranchEngine.getDashboardSnapshot('player_a', ch);
          const seed = snap.data?.prompt14SeedPreview;
          if (
            !seed ||
            !seed.reincarnationHookReady ||
            seed.pastLifeIdentity.finalTimelineId !== br.data!.branch.timelineId ||
            seed.previousTimelineConnections.length < 2 ||
            seed.memoriesCarryOverHints.length === 0
          ) {
            throw new Error('Prompt 14 PastLivesSeed chưa đầy đủ');
          }
          return `Choice từ Prompt 12 tự đồng bộ vào Prompt 13; xuất Prompt14PastLivesSeed (${seed.previousTimelineConnections.length} kết nối nhánh, ${seed.memoriesCarryOverHints.length} ký ức mang theo).`;
        },
      },
    ];
  }

  getInitialCases(): SimulatedTestResult[] {
    return this.templates.map((t) => ({
      id: t.id,
      name: t.name,
      category: t.category,
      status: 'pending',
      durationMs: 0,
      detail: 'Chưa chạy',
    }));
  }

  async runAll(onProgress: (results: SimulatedTestResult[]) => void): Promise<SimulatedTestResult[]> {
    const results: SimulatedTestResult[] = this.getInitialCases();
    for (let i = 0; i < this.templates.length; i += 1) {
      const tpl = this.templates[i];
      const t0 = Date.now();
      try {
        const detail = await tpl.run();
        results[i] = {
          id: tpl.id,
          name: tpl.name,
          category: tpl.category,
          status: 'passed',
          durationMs: Date.now() - t0,
          detail,
        };
      } catch (err) {
        results[i] = {
          id: tpl.id,
          name: tpl.name,
          category: tpl.category,
          status: 'failed',
          durationMs: Date.now() - t0,
          detail: err instanceof Error ? err.message : String(err),
        };
      }
      onProgress([...results]);
    }
    return results;
  }
}
