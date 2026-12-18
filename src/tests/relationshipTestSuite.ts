import { AIManager } from '../ai/aiManager';
import { NPCDialogueEngine } from '../npc/npcDialogue';
import { NPCManager } from '../npc/npcManager';
import { RelationshipManager } from '../relationship/relationshipManager';
import {
  applyRelationshipTimeDecay,
  evaluateRomanceEligibility,
  makeDirectionalKey,
} from '../relationship/relationshipRules';
import { APIKeyManager, type KeyStoreBackend } from '../storage/apiKeyManager';
import { DataManager } from '../storage/dataManager';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
import type { WizardCharacter } from '../types/character';
import { NPC_SCHEMA_VERSION, type PlayerNPCDiscoveryStore } from '../types/npc';
import type { AITransportFn, SimulatedTestResult, TransportResponse } from '../types/worldEngine';
import { WorldManager } from '../world/worldManager';

function makeTestChar(
  characterId: string,
  ownerPlayerId: string,
  fullName: string,
  age: number = 14
): WizardCharacter {
  const now = new Date().toISOString();
  return {
    identity: {
      characterId,
      ownerPlayerId,
      fullName,
      nickname: fullName.split(' ').slice(-1)[0] || fullName,
      birthDate: `${2024 - age}-05-10`,
      startingAge: age,
      gender: 'Nam',
      pronouns: 'Cậu ấy',
      originRegion: 'loc_acad_courtyard',
      createdAt: now,
      updatedAt: now,
      status: 'active',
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
      familyNote: 'Gia đình bình dị',
      homelandDetail: 'Làng sương mù',
    },
    past: {
      upbringingPlace: 'Thị trấn nhỏ',
      memorableMemory: 'Lần đầu nhìn thấy đom đóm ma thuật',
      importantRelative: 'Bà ngoại',
      influentialPerson: 'Thầy giáo cũ',
      pastAchievement: 'Giải câu đố cổ',
      turningEvent: 'Nhận thư nhập học',
      pride: 'Giữ lời hứa',
      regret: 'Chưa kịp nói lời cảm ơn',
      compiledBiography: 'Một học viên mới giàu nhiệt huyết.',
    },
    personality: {
      strengths: 'Chân thành, ham học hỏi',
      weaknesses: 'Đôi khi quá tin người',
      prominentTraits: 'Tò mò, trung thực',
      likes: 'Sách cũ, trà ấm',
      dislikes: 'Sự giả dối',
      fears: 'Đánh mất niềm tin của bạn bè',
      ambitions: 'Hiểu sâu về phép thuật',
      personalValues: 'Công bằng và lòng tin',
      stressResponse: 'Tìm nơi yên tĩnh suy ngẫm',
      naturalDescription: 'Hòa nhã và nghiêm túc.',
    },
    secrets: {
      personalSecret: { text: 'Bí mật cá nhân riêng', privacyLevel: 'owner_only' },
      familySecret: { text: 'Gia truyền bí mật', privacyLevel: 'owner_only' },
      hiddenFromOthers: { text: 'Ẩn giấu', privacyLevel: 'owner_only' },
      undiscoveredTruth: { text: 'Chưa rõ', privacyLevel: 'owner_only' },
      secretGoal: { text: 'Tìm sự thật', privacyLevel: 'owner_only' },
    },
    seedUsed: null,
    history: [],
  };
}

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

function makeHarness(transportOverride?: (opts: { body: string }) => Promise<TransportResponse>) {
  const storage = new MemoryStorageAdapter();
  const dataManager = new DataManager(storage);
  dataManager.setActivePlayerId('player_rel_main');
  const keyManager = new APIKeyManager('wizarding_legacy_api_key', makeMemKeyStore());
  keyManager.saveApiKey('AIzaTestRelationshipKey1234567890');

  let aiCallsCount = 0;
  const transport: AITransportFn = async (req) => {
    aiCallsCount += 1;
    if (transportOverride) {
      return transportOverride({ body: req.body });
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () =>
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Phản hồi mẫu.' }] }, finishReason: 'STOP' }],
        }),
    };
  };

  const aiManager = new AIManager({
    apiKeyManager: keyManager,
    transport,
  });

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

  return {
    storage,
    dataManager,
    aiManager,
    worldManager,
    relationshipManager,
    npcManager,
    getAiCallsCount: () => aiCallsCount,
  };
}

export class RelationshipTestRunner {
  private readonly definitions: Array<{
    id: string;
    name: string;
    category: string;
    run: () => Promise<string>;
  }> = [
    {
      id: 'rel_01_first_meeting',
      name: 'R01: Gặp gỡ lần đầu tạo hồ sơ hai chiều, sự kiện & ký ức trực tiếp',
      category: 'Prompt 07 - Nền tảng',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r01', 'player_rel_main', 'Lê Hoàng An');
        const npcs = await h.npcManager.listStaticProfiles();
        const harry = npcs.find((n) => n.npcId === 'npc_hp_harry')!;

        const res = await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: harry,
          action: 'chat',
          locationId: 'loc_acad_courtyard',
          gameMinutes: 600,
        });

        if (!res.ok) throw new Error('performSocialAction thất bại');
        if (res.npcToPlayer.interactionCount !== 1 || res.npcToPlayer.primaryType !== 'acquaintance') {
          throw new Error(`Trạng thái sau gặp đầu không đúng: ${res.npcToPlayer.primaryType}`);
        }
        if (!res.triggeredEvents.some((e) => e.eventType === 'first_meeting')) {
          throw new Error('Thiếu sự kiện first_meeting');
        }
        if (res.npcToPlayer.memories[0]?.verification !== 'direct_witness') {
          throw new Error('Ký ức gặp gỡ phải là direct_witness');
        }
        return 'Khởi tạo đúng 2 bản ghi hai chiều, sự kiện first_meeting và ký ức trực tiếp.';
      },
    },
    {
      id: 'rel_02_friendship_progression',
      name: 'R02: Xây dựng tình bạn từng bước qua học, luyện phép & giúp đỡ',
      category: 'Prompt 07 - Tình bạn',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r02', 'player_rel_main', 'Phạm Minh Châu');
        const npcs = await h.npcManager.listStaticProfiles();
        const hermione = npcs.find((n) => n.npcId === 'npc_hp_hermione')!;

        // 1 hành động không thể nhảy cóc thành bạn thân
        const step1 = await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: hermione,
          action: 'chat',
          locationId: 'loc_acad_library',
          gameMinutes: 700,
        });
        if (step1.npcToPlayer.primaryType === 'close_friend' || step1.npcToPlayer.primaryType === 'soulmate') {
          throw new Error('1 lần trò chuyện không được phép nhảy thẳng lên bạn thân');
        }

        const actions: Array<'study_together' | 'offer_help' | 'practice_magic' | 'explore_together' | 'give_gift'> = [
          'study_together',
          'study_together',
          'offer_help',
          'practice_magic',
          'explore_together',
          'give_gift',
          'offer_help',
        ];
        let last = step1;
        for (let i = 0; i < actions.length; i++) {
          last = await h.relationshipManager.performSocialAction({
            actorPlayerId: 'player_rel_main',
            ownerPlayerId: 'player_rel_main',
            character: char,
            npc: hermione,
            action: actions[i],
            locationId: 'loc_acad_library',
            gameMinutes: 720 + i * 30,
            giftMatchesLike: actions[i] === 'give_gift',
          });
        }

        if (
          last.npcToPlayer.primaryType !== 'friend' &&
          last.npcToPlayer.primaryType !== 'close_friend'
        ) {
          throw new Error(`Chưa đạt ngưỡng tình bạn sau chuỗi hành động: ${last.npcToPlayer.primaryType}`);
        }
        if (h.getAiCallsCount() !== 0) {
          throw new Error('Tính toán chỉ số quan hệ không được tiêu tốn Gemini API');
        }
        return `Tăng tiến tự nhiên từ ${step1.npcToPlayer.primaryType} -> ${last.npcToPlayer.primaryType} (0 AI call).`;
      },
    },
    {
      id: 'rel_03_asymmetric_perception',
      name: 'R03: Quan hệ hai chiều bất đối xứng (Player ≠ NPC)',
      category: 'Prompt 07 - Đa chiều',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r03', 'player_rel_main', 'Trần Bảo Long');
        const npcs = await h.npcManager.listStaticProfiles();
        const draco = npcs.find((n) => n.npcId === 'npc_hp_draco')!;

        await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: draco,
          action: 'chat',
          locationId: 'loc_acad_corridor_east',
          gameMinutes: 800,
        });

        await h.relationshipManager.setPlayerPerceptionOverride({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          characterId: char.identity.characterId,
          npcId: draco.npcId,
          playerPrimaryType: 'close_friend',
          gameMinutes: 810,
        });

        const storeRes = await h.relationshipManager.loadCharacterRelationshipStore(
          'player_rel_main',
          'player_rel_main',
          char.identity.characterId
        );
        const p2n = storeRes.data!.relationshipsByKey[makeDirectionalKey(char.identity.characterId, draco.npcId)];
        const n2p = storeRes.data!.relationshipsByKey[makeDirectionalKey(draco.npcId, char.identity.characterId)];

        if (p2n.primaryType !== 'close_friend' || n2p.primaryType === 'close_friend') {
          throw new Error(`Không giữ được tính bất đối xứng: P->N=${p2n.primaryType}, N->P=${n2p.primaryType}`);
        }
        return `Bất đối xứng chuẩn: Player nhìn là ${p2n.primaryType}, NPC vẫn nhìn là ${n2p.primaryType}.`;
      },
    },
    {
      id: 'rel_04_personality_reaction_diff',
      name: 'R04: Hai NPC khác tính cách phản ứng khác nhau với cùng hành động',
      category: 'Prompt 07 - Tính cách NPC',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r04', 'player_rel_main', 'Đỗ Gia Huy');
        const npcs = await h.npcManager.listStaticProfiles();
        const snape = npcs.find((n) => n.npcId === 'npc_hp_snape')!;
        const hagrid = npcs.find((n) => n.npcId === 'npc_hp_hagrid')!;

        // Cùng hành động hỏi dò chuyện riêng sớm (intrusive_pry) -> Snape cảnh giác mất trust nhiều hơn Hagrid
        const resSnape = await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: snape,
          action: 'intrusive_pry',
          locationId: 'loc_acad_practice_hall',
          gameMinutes: 900,
        });
        const resHagrid = await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: hagrid,
          action: 'intrusive_pry',
          locationId: 'loc_acad_gate',
          gameMinutes: 905,
        });

        if (resSnape.npcToPlayer.metrics.trust >= resHagrid.npcToPlayer.metrics.trust) {
          throw new Error('NPC cảnh giác cao (Snape) phải mất tin cậy nhiều hơn Hagrid');
        }
        return `Snape trust=${resSnape.npcToPlayer.metrics.trust}, Hagrid trust=${resHagrid.npcToPlayer.metrics.trust}.`;
      },
    },
    {
      id: 'rel_05_important_memory_retained',
      name: 'R05: Ký ức quan hệ quan trọng không bị mất khi có nhiều ký ức phụ',
      category: 'Prompt 07 - Trí nhớ',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r05', 'player_rel_main', 'Nguyễn Thảo Vy');
        const npcs = await h.npcManager.listStaticProfiles();
        const minhNhat = npcs.find((n) => n.npcId === 'npc_orig_minh_nhat')!;

        await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: minhNhat,
          action: 'protect_from_danger',
          locationId: 'loc_acad_corridor_east',
          gameMinutes: 1000,
        });

        for (let i = 0; i < 40; i++) {
          await h.relationshipManager.performSocialAction({
            actorPlayerId: 'player_rel_main',
            ownerPlayerId: 'player_rel_main',
            character: char,
            npc: minhNhat,
            action: 'chat',
            locationId: 'loc_acad_library',
            gameMinutes: 1020 + i * 10,
          });
        }

        const store = await h.relationshipManager.loadCharacterRelationshipStore(
          'player_rel_main',
          'player_rel_main',
          char.identity.characterId
        );
        const rec = store.data!.relationshipsByKey[makeDirectionalKey(minhNhat.npcId, char.identity.characterId)];
        const hasPermanent = rec.memories.some(
          (m) => m.importance === 'permanent' && m.eventType === 'protect_from_danger'
        );
        if (!hasPermanent) {
          throw new Error('Ký ức permanent protect_from_danger bị mất sau nén bộ nhớ');
        }
        return `Bảo toàn nguyên vẹn ký ức permanent giữa ${rec.memories.length} ký ức lưu trữ.`;
      },
    },
    {
      id: 'rel_06_broken_promise_permanent',
      name: 'R06: Thất hứa & lộ bí mật gây hậu quả lâu dài (không tự xóa)',
      category: 'Prompt 07 - Lời hứa',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r06', 'player_rel_main', 'Vũ Tuấn Kiệt');
        const npcs = await h.npcManager.listStaticProfiles();
        const cedric = npcs.find((n) => n.npcId === 'npc_hp_cedric')!;

        await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: cedric,
          action: 'offer_help',
          locationId: 'loc_acad_courtyard',
          gameMinutes: 1100,
        });

        const promRes = await h.relationshipManager.createPromise({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: cedric,
          kind: 'keep_secret',
          description: 'Giữ kín chuyện thi đấu công bằng',
          deadlineGameMinutes: 3000,
          currentGameMinutes: 1110,
          secretSummary: 'Cedric từng nhường lợi thế khi đối thủ gặp sự cố',
        });

        const brokenRes = await h.relationshipManager.resolvePromise({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          characterId: char.identity.characterId,
          promiseId: promRes.data!.promiseId,
          outcome: 'broken',
          npc: cedric,
          currentGameMinutes: 1200,
          playerAge: 14,
        });

        if (!brokenRes.ok || brokenRes.data!.npcToPlayer.metrics.trust >= -10) {
          throw new Error('Thất hứa giữ bí mật phải khiến trust giảm sâu');
        }

        // Một lời xin lỗi đơn lẻ không xóa được lịch sử thất hứa
        await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: cedric,
          action: 'apologize',
          locationId: 'loc_acad_courtyard',
          gameMinutes: 1250,
        });

        const store = await h.relationshipManager.loadCharacterRelationshipStore(
          'player_rel_main',
          'player_rel_main',
          char.identity.characterId
        );
        const brokenKept = store.data!.promises.find((p) => p.promiseId === promRes.data!.promiseId);
        const recAfterApology =
          store.data!.relationshipsByKey[makeDirectionalKey(cedric.npcId, char.identity.characterId)];
        if (!brokenKept || brokenKept.status !== 'broken') {
          throw new Error('Lịch sử thất hứa bị mất sau xin lỗi');
        }
        if (recAfterApology.metrics.trust >= 0) {
          throw new Error('1 lời xin lỗi không thể xóa sạch vết thương niềm tin');
        }
        return `Thất hứa làm trust=${brokenRes.data!.npcToPlayer.metrics.trust}; sau 1 lần xin lỗi vẫn giữ trust=${recAfterApology.metrics.trust}.`;
      },
    },
    {
      id: 'rel_07_caught_lying',
      name: 'R07: Nói dối bị phát hiện làm rạn nứt niềm tin & tăng căng thẳng',
      category: 'Prompt 07 - Trung thực',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r07', 'player_rel_main', 'Hoàng Lan Anh');
        const npcs = await h.npcManager.listStaticProfiles();
        const mcg = npcs.find((n) => n.npcId === 'npc_hp_mcgonagall')!;

        await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: mcg,
          action: 'study_together',
          locationId: 'loc_acad_classrooms',
          gameMinutes: 1300,
        });
        const lieRes = await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: mcg,
          action: 'tell_lie_caught',
          locationId: 'loc_acad_classrooms',
          gameMinutes: 1330,
        });

        if (lieRes.npcToPlayer.metrics.trust > -20 || lieRes.npcToPlayer.metrics.tension < 20) {
          throw new Error('Phát hiện nói dối chưa trừ trust / tăng tension đúng mức');
        }
        if (!lieRes.triggeredEvents.some((e) => e.eventType === 'caught_lying')) {
          throw new Error('Thiếu sự kiện caught_lying');
        }
        return `McGonagall trust=${lieRes.npcToPlayer.metrics.trust}, tension=${lieRes.npcToPlayer.metrics.tension}.`;
      },
    },
    {
      id: 'rel_08_rival_and_reconciliation',
      name: 'R08: Đối thủ tôn trọng nhau (rival+friend) & hòa giải thực tế',
      category: 'Prompt 07 - Đối thủ & Hòa giải',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r08', 'player_rel_main', 'Ngô Hải Đăng');
        const npcs = await h.npcManager.listStaticProfiles();
        const harry = npcs.find((n) => n.npcId === 'npc_hp_harry')!;

        for (let i = 0; i < 4; i++) {
          await h.relationshipManager.performSocialAction({
            actorPlayerId: 'player_rel_main',
            ownerPlayerId: 'player_rel_main',
            character: char,
            npc: harry,
            action: 'fair_challenge',
            locationId: 'loc_acad_training_yard',
            gameMinutes: 1400 + i * 20,
          });
        }
        await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: harry,
          action: 'offer_help',
          locationId: 'loc_acad_training_yard',
          gameMinutes: 1490,
        });
        const bonded = await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: harry,
          action: 'protect_from_danger',
          locationId: 'loc_acad_training_yard',
          gameMinutes: 1500,
        });

        if (bonded.npcToPlayer.primaryType !== 'rival' || !bonded.npcToPlayer.secondaryTags.includes('friend')) {
          throw new Error(
            `Cần vừa là rival vừa có thẻ friend, nhận được ${bonded.npcToPlayer.primaryType} + [${bonded.npcToPlayer.secondaryTags.join(',')}]`
          );
        }
        return `Hỗ trợ đa diện chuẩn: ${bonded.npcToPlayer.primaryType} + [${bonded.npcToPlayer.secondaryTags.join(', ')}].`;
      },
    },
    {
      id: 'rel_09_romance_safety_and_rejection',
      name: 'R09: NPC từ chối tỏ tình sớm, chặn giáo viên/vị thành niên & cấm đính ước <18t',
      category: 'Prompt 07 - Tình cảm & An toàn',
      run: async () => {
        const h = makeHarness();
        const teenChar = makeTestChar('char_r09_teen', 'player_rel_main', 'Lâm Tiểu Bạch', 14);
        const npcs = await h.npcManager.listStaticProfiles();
        const luna = npcs.find((n) => n.npcId === 'npc_hp_luna')!;
        const snape = npcs.find((n) => n.npcId === 'npc_hp_snape')!;

        // 1. Chặn giáo viên với học sinh 14 tuổi
        const teacherCheck = evaluateRomanceEligibility(14, snape);
        if (teacherCheck.eligible || teacherCheck.fianceAllowed) {
          throw new Error('Phải cấm quan hệ tình cảm giữa học sinh 14 tuổi và giáo viên');
        }

        // 2. Học sinh dưới 18 tuổi tuyệt đối cấm fiance
        const teenCheck = evaluateRomanceEligibility(14, luna);
        if (!teenCheck.eligible || teenCheck.fianceAllowed) {
          throw new Error('Học sinh <18 tuổi chỉ được tình cảm trong sáng, không được mở fiance');
        }

        // 3. Tỏ tình quá sớm -> NPC từ chối tự nhiên
        const earlyConfess = await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: teenChar,
          npc: luna,
          action: 'confess_feelings',
          locationId: 'loc_acad_observatory',
          gameMinutes: 1600,
        });
        if (!earlyConfess.npcRejectedRomance) {
          throw new Error('Tỏ tình ngay khi mới quen bắt buộc phải bị NPC từ chối');
        }

        // 4. Bồi đắp gắn bó lâu dài -> đạt hẹn hò tuổi học trò nhưng vẫn KHÔNG thể thành fiance
        for (let i = 0; i < 8; i++) {
          await h.relationshipManager.performSocialAction({
            actorPlayerId: 'player_rel_main',
            ownerPlayerId: 'player_rel_main',
            character: teenChar,
            npc: luna,
            action: i % 2 === 0 ? 'explore_together' : 'share_secret',
            locationId: 'loc_acad_observatory',
            gameMinutes: 6100 + i * 60, // sau cooldown từ chối
          });
        }
        const okConfess = await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: teenChar,
          npc: luna,
          action: 'confess_feelings',
          locationId: 'loc_acad_observatory',
          gameMinutes: 6900,
        });
        if (okConfess.npcToPlayer.primaryType === 'fiance') {
          throw new Error('Nhân vật <18 tuổi không bao giờ được chuyển thành fiance');
        }
        return 'Bảo vệ độ tuổi/sư phạm tuyệt đối, từ chối tỏ tình sớm và cấm đính ước dưới 18 tuổi.';
      },
    },
    {
      id: 'rel_10_player_rejects_npc',
      name: 'R10: NPC tự tỏ tình khi đủ chín & người chơi có quyền từ chối',
      category: 'Prompt 07 - Đồng thuận',
      run: async () => {
        const h = makeHarness();
        const adultChar = makeTestChar('char_r10_adult', 'player_rel_main', 'Nguyễn Quốc Bảo', 26);
        const npcs = await h.npcManager.listStaticProfiles();
        const elara = npcs.find((n) => n.npcId === 'npc_orig_elara_voss')!;

        // Xây dựng nền tảng tin cậy & đồng hành trước, sau đó mới tâm sự bí mật và tặng quà
        for (let i = 0; i < 5; i++) {
          await h.relationshipManager.performSocialAction({
            actorPlayerId: 'player_rel_main',
            ownerPlayerId: 'player_rel_main',
            character: adultChar,
            npc: elara,
            action: i % 2 === 0 ? 'explore_together' : 'offer_help',
            locationId: 'loc_nat_ruins',
            gameMinutes: 2000 + i * 60,
          });
        }
        for (let i = 0; i < 3; i++) {
          await h.relationshipManager.performSocialAction({
            actorPlayerId: 'player_rel_main',
            ownerPlayerId: 'player_rel_main',
            character: adultChar,
            npc: elara,
            action: 'share_secret',
            locationId: 'loc_nat_ruins',
            gameMinutes: 2400 + i * 60,
          });
        }
        await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: adultChar,
          npc: elara,
          action: 'give_gift',
          giftMatchesLike: true,
          locationId: 'loc_nat_ruins',
          gameMinutes: 2850,
        });
        await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: adultChar,
          npc: elara,
          action: 'protect_from_danger',
          locationId: 'loc_nat_ruins',
          gameMinutes: 2900,
        });

        const tick = await h.relationshipManager.stepRelationshipWorldTick({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: adultChar,
          npcs,
          currentGameMinutes: 3000,
        });

        const hasNpcConfess = tick.proactiveEvents.some((e) => e.eventType === 'confession');
        if (!hasNpcConfess) {
          throw new Error('NPC chưa chủ động ngỏ lời khi đã đủ độ chín cảm xúc');
        }

        const rejected = await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: adultChar,
          npc: elara,
          action: 'reject_feelings',
          locationId: 'loc_town_inn',
          gameMinutes: 3050,
        });

        if (rejected.npcToPlayer.romanceStage === 'dating' || rejected.npcToPlayer.pendingConfessionFromEntityId !== null) {
          throw new Error('Từ chối lời tỏ tình của NPC chưa dọn trạng thái pending hoặc vẫn ép hẹn hò');
        }
        return 'NPC chủ động tỏ tình và tôn trọng hoàn toàn quyết định từ chối của người chơi.';
      },
    },
    {
      id: 'rel_11_time_decay',
      name: 'R11: Suy giảm nhẹ tự nhiên khi xa cách lâu ngày mà không mất ký ức gốc',
      category: 'Prompt 07 - Thế giới sống',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r11', 'player_rel_main', 'Tô Gia Minh');
        const npcs = await h.npcManager.listStaticProfiles();
        const ron = npcs.find((n) => n.npcId === 'npc_hp_ron')!;

        for (let i = 0; i < 4; i++) {
          await h.relationshipManager.performSocialAction({
            actorPlayerId: 'player_rel_main',
            ownerPlayerId: 'player_rel_main',
            character: char,
            npc: ron,
            action: 'offer_help',
            locationId: 'loc_acad_dining',
            gameMinutes: 1000 + i * 30,
          });
        }
        const beforeStore = await h.relationshipManager.loadCharacterRelationshipStore(
          'player_rel_main',
          'player_rel_main',
          char.identity.characterId
        );
        const beforeRec = beforeStore.data!.relationshipsByKey[makeDirectionalKey(ron.npcId, char.identity.characterId)];
        const affBefore = beforeRec.metrics.affection;

        const decayed = applyRelationshipTimeDecay(beforeRec, 1000 + 8640, ron.group, false); // +6 ngày
        if (!decayed.decayed || decayed.updated.metrics.affection >= affBefore) {
          throw new Error('Quan hệ không suy giảm nhẹ khi xa cách 6 ngày');
        }
        if (decayed.updated.memories.length !== beforeRec.memories.length) {
          throw new Error('Suy giảm theo thời gian không được xóa ký ức');
        }
        return `Sau 6 ngày xa cách: affection giảm nhẹ ${affBefore} -> ${decayed.updated.metrics.affection}, ký ức giữ nguyên.`;
      },
    },
    {
      id: 'rel_12_proactive_npc_behavior',
      name: 'R12: NPC chủ động mời gặp (khi thân) hoặc né tránh (khi rạn nứt)',
      category: 'Prompt 07 - Hành vi chủ động',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r12', 'player_rel_main', 'Kiều Vân Anh');
        const npcs = await h.npcManager.listStaticProfiles();
        const luna = npcs.find((n) => n.npcId === 'npc_hp_luna')!;
        const draco = npcs.find((n) => n.npcId === 'npc_hp_draco')!;

        for (let i = 0; i < 6; i++) {
          await h.relationshipManager.performSocialAction({
            actorPlayerId: 'player_rel_main',
            ownerPlayerId: 'player_rel_main',
            character: char,
            npc: luna,
            action: 'offer_help',
            locationId: 'loc_nat_meadow',
            gameMinutes: 1000 + i * 20,
          });
        }
        for (let i = 0; i < 2; i++) {
          await h.relationshipManager.performSocialAction({
            actorPlayerId: 'player_rel_main',
            ownerPlayerId: 'player_rel_main',
            character: char,
            npc: draco,
            action: 'public_humiliation',
            locationId: 'loc_acad_courtyard',
            gameMinutes: 1200 + i * 30,
          });
        }

        const tick = await h.relationshipManager.stepRelationshipWorldTick({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npcs,
          currentGameMinutes: 3000, // >24h sau lần nói chuyện với Luna
        });

        const hasInvite = tick.proactiveEvents.some(
          (e) => e.eventType === 'invitation' && e.actorId === luna.npcId
        );
        const hasAvoid = tick.proactiveEvents.some(
          (e) => e.eventType === 'proactive_avoidance' && e.actorId === draco.npcId
        );
        if (!hasInvite || !hasAvoid) {
          throw new Error(`Thiếu hành vi chủ động (invite=${hasInvite}, avoid=${hasAvoid})`);
        }
        return 'Luna chủ động mời trò chuyện và Draco chủ động giữ khoảng cách né tránh.';
      },
    },
    {
      id: 'rel_13_non_omniscient_rumors_and_graph',
      name: 'R13: Mạng lưới Social Graph 2-hop & Tin đồn KHÔNG toàn tri',
      category: 'Prompt 07 - Social Graph',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r13', 'player_rel_main', 'Phan Trung Đức');
        const npcs = await h.npcManager.listStaticProfiles();
        const harry = npcs.find((n) => n.npcId === 'npc_hp_harry')!;
        const ron = npcs.find((n) => n.npcId === 'npc_hp_ron')!;
        const luna = npcs.find((n) => n.npcId === 'npc_hp_luna')!;

        // Thân thiết với Harry -> tạo cầu nối 2-hop sang Hermione/Ron/Draco
        for (let i = 0; i < 4; i++) {
          await h.relationshipManager.performSocialAction({
            actorPlayerId: 'player_rel_main',
            ownerPlayerId: 'player_rel_main',
            character: char,
            npc: harry,
            action: 'offer_help',
            locationId: 'loc_acad_courtyard',
            gameMinutes: 1000 + i * 20,
          });
        }

        const graph = await h.relationshipManager.querySocialGraph(
          'player_rel_main',
          'player_rel_main',
          char.identity.characterId,
          npcs
        );
        if (graph.twoHopBridges.length === 0) {
          throw new Error('Không phát hiện cầu nối gián tiếp 2-hop qua mạng lưới NPC');
        }

        // Chỉ kể tin đồn cho Ron, tuyệt đối không để Luna tự biết
        await h.relationshipManager.spreadRumorToSpecificNpc({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          characterId: char.identity.characterId,
          tellerId: harry.npcId,
          tellerName: harry.fullName,
          recipientNpc: ron,
          aboutEntityId: char.identity.characterId,
          aboutEntityName: char.identity.fullName,
          summary: 'Giúp Harry giữ bí mật ở sân tập',
          trustBias: 8,
          affectionBias: 6,
          locationId: 'loc_acad_dorm_commons',
          gameMinutes: 1200,
        });

        const ronCtx = await h.relationshipManager.buildDialogueContext({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          characterId: char.identity.characterId,
          npcId: ron.npcId,
          currentGameMinutes: 1210,
        });
        const lunaCtx = await h.relationshipManager.buildDialogueContext({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          characterId: char.identity.characterId,
          npcId: luna.npcId,
          currentGameMinutes: 1210,
        });

        if (!ronCtx?.rumorImpression || lunaCtx?.rumorImpression !== null) {
          throw new Error('Vi phạm nguyên tắc không toàn tri: NPC không được nghe vẫn biết tin');
        }
        return `Phát hiện ${graph.twoHopBridges.length} cầu nối 2-hop; Ron biết tin đồn còn Luna hoàn toàn không biết.`;
      },
    },
    {
      id: 'rel_14_persistence_and_migration',
      name: 'R14: Di trú dữ liệu Prompt 06 & Lưu/Tải lại bền vững',
      category: 'Prompt 07 - Lưu trữ & Di trú',
      run: async () => {
        const storage = new MemoryStorageAdapter();
        const dm1 = new DataManager(storage);
        dm1.setActivePlayerId('player_mig');

        // Tạo sẵn dữ liệu Prompt 06 cũ
        const legacyStore: PlayerNPCDiscoveryStore = {
          schemaVersion: NPC_SCHEMA_VERSION,
          characterId: 'char_mig_01',
          ownerPlayerId: 'player_mig',
          recordsByNpcId: {
            npc_hp_hermione: {
              npcId: 'npc_hp_hermione',
              met: true,
              firstMetAt: '2026-01-01T08:00:00.000Z',
              lastInteractedAt: '2026-01-01T09:00:00.000Z',
              discoveredPersonalFacts: ['Ghi chú giờ thư viện'],
              discoveredLikes: true,
              discoveredPersonalityTraits: true,
              discoveredBackground: false,
              discoveredSecret: false,
              relationshipHook: {
                relationshipId: 'rel_char_mig_01_npc_hp_hermione',
                entityAId: 'char_mig_01',
                entityBId: 'npc_hp_hermione',
                friendshipLevel: 26,
                trust: 28,
                familiarity: 32,
                affection: 22,
                rivalry: 0,
                history: [
                  {
                    timestamp: '2026-01-01T09:00:00.000Z',
                    gameMinutes: 540,
                    summary: 'Cùng trao đổi sách tại Thư viện',
                    trustDelta: 8,
                    familiarityDelta: 10,
                  },
                ],
              },
            },
          },
          updatedAt: '2026-01-01T09:00:00.000Z',
        };
        await dm1.saveScopedData('player_mig', 'player_mig', 'player_npc_discovery_v1:char_mig_01', legacyStore);

        // Khởi tạo RelationshipManager mới và tải -> phải tự động di trú
        const rm1 = new RelationshipManager(dm1, storage);
        const migrated = await rm1.loadCharacterRelationshipStore('player_mig', 'player_mig', 'char_mig_01', 600);
        const rec1 = migrated.data!.relationshipsByKey[makeDirectionalKey('npc_hp_hermione', 'char_mig_01')];
        if (!rec1 || !rec1.migratedFromPrompt06 || rec1.metrics.trust !== 28) {
          throw new Error('Di trú từ Prompt 06 không bảo toàn trust/familiarity');
        }

        // Khởi tạo lại hoàn toàn trên adapter chung (giả lập reload)
        const dm2 = new DataManager(storage);
        dm2.setActivePlayerId('player_mig');
        const rm2 = new RelationshipManager(dm2, storage);
        const reloaded = await rm2.loadCharacterRelationshipStore('player_mig', 'player_mig', 'char_mig_01', 650);
        const rec2 = reloaded.data!.relationshipsByKey[makeDirectionalKey('npc_hp_hermione', 'char_mig_01')];
        if (!rec2 || rec2.metrics.trust !== 28 || rec2.memories.length === 0) {
          throw new Error('Dữ liệu quan hệ bị mất sau reload');
        }
        return `Di trú thành công trust=${rec2.metrics.trust}, giữ nguyên ký ức sau khi nạp lại.`;
      },
    },
    {
      id: 'rel_15_concurrency_and_multiplayer_isolation',
      name: 'R15: Khóa đồng thời không mất dữ liệu & Cô lập 2 người chơi trên cùng 1 NPC',
      category: 'Prompt 07 - Đa người chơi',
      run: async () => {
        const storage = new MemoryStorageAdapter();
        const dm = new DataManager(storage);
        const ai = new AIManager({ apiKeyManager: new APIKeyManager('wizarding_legacy_api_key', makeMemKeyStore()) });
        const wm = new WorldManager(dm, storage, ai);
        const rm = new RelationshipManager(dm, storage);
        const npcMgr = new NPCManager(dm, storage, wm, new NPCDialogueEngine(ai), rm);
        const npcs = await npcMgr.listStaticProfiles();
        const harry = npcs.find((n) => n.npcId === 'npc_hp_harry')!;

        const charA = makeTestChar('char_multi_A', 'player_A', 'Phù thủy A');
        const charB = makeTestChar('char_multi_B', 'player_B', 'Phù thủy B');

        // 6 hành động đồng thời bằng Promise.all trên cùng charA -> không ghi đè mất lượt
        await Promise.all(
          Array.from({ length: 6 }).map((_, idx) =>
            rm.performSocialAction({
              actorPlayerId: 'player_A',
              ownerPlayerId: 'player_A',
              character: charA,
              npc: harry,
              action: 'chat',
              locationId: 'loc_acad_courtyard',
              gameMinutes: 800 + idx,
            })
          )
        );

        // Player A nói dối Harry, Player B giúp đỡ Harry trên cùng storage
        await rm.performSocialAction({
          actorPlayerId: 'player_A',
          ownerPlayerId: 'player_A',
          character: charA,
          npc: harry,
          action: 'tell_lie_caught',
          locationId: 'loc_acad_courtyard',
          gameMinutes: 820,
        });
        await rm.performSocialAction({
          actorPlayerId: 'player_B',
          ownerPlayerId: 'player_B',
          character: charB,
          npc: harry,
          action: 'offer_help',
          locationId: 'loc_acad_courtyard',
          gameMinutes: 825,
        });

        const storeA = await rm.loadCharacterRelationshipStore('player_A', 'player_A', charA.identity.characterId);
        const storeB = await rm.loadCharacterRelationshipStore('player_B', 'player_B', charB.identity.characterId);
        const crossCheck = await rm.loadCharacterRelationshipStore('player_A', 'player_B', charB.identity.characterId);

        const recA = storeA.data!.relationshipsByKey[makeDirectionalKey(harry.npcId, charA.identity.characterId)];
        const recB = storeB.data!.relationshipsByKey[makeDirectionalKey(harry.npcId, charB.identity.characterId)];

        if (recA.interactionCount !== 7) {
          throw new Error(`Ghi đồng thời bị mất lượt: mong đợi 7, nhận ${recA.interactionCount}`);
        }
        if (recA.metrics.trust >= 0 || recB.metrics.trust <= 0) {
          throw new Error('Quan hệ 2 người chơi với cùng NPC bị lẫn nhau');
        }
        if (crossCheck.ok) {
          throw new Error('Player A không được phép đọc dữ liệu quan hệ của Player B');
        }
        return `Concurrent 7/7 lượt đủ; Harry với A trust=${recA.metrics.trust}, với B trust=${recB.metrics.trust}, chặn đọc chéo.`;
      },
    },
    {
      id: 'rel_16_dialogue_awareness_and_503_fallback',
      name: 'R16: Hội thoại phản ánh đúng quan hệ & Fallback an toàn khi AI lỗi 503',
      category: 'Prompt 07 - Hội thoại & AI',
      run: async () => {
        const h = makeHarness(async () => ({
          ok: false,
          status: 503,
          headers: { get: () => null },
          text: async () => 'Service Unavailable',
        }));

        const char = makeTestChar('char_r16', 'player_rel_main', 'Bùi Đức Anh');
        const npcs = await h.npcManager.listStaticProfiles();
        const hermione = npcs.find((n) => n.npcId === 'npc_hp_hermione')!;

        await h.npcManager.setNpcActivityOverrideForTest('npc_hp_hermione', 'studying', 'loc_acad_library');
        const prom = await h.relationshipManager.createPromise({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: hermione,
          kind: 'help_npc',
          description: 'Mang trả sách cổ đúng hẹn',
          deadlineGameMinutes: 2000,
          currentGameMinutes: 1000,
        });
        await h.relationshipManager.resolvePromise({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          characterId: char.identity.characterId,
          promiseId: prom.data!.promiseId,
          outcome: 'broken',
          npc: hermione,
          currentGameMinutes: 1100,
          playerAge: 14,
        });

        const reply = await h.npcManager.interactWithNPC({
          npcId: hermione.npcId,
          playerId: 'player_rel_main',
          characterId: char.identity.characterId,
          characterName: char.identity.fullName,
          playerLocationId: 'loc_acad_library',
          action: 'greet',
          playerMessage: '',
          useAI: true,
        });

        if (!reply.ok || reply.usedAI) {
          throw new Error('Khi AI 503 phải chuyển sang hội thoại cục bộ an toàn');
        }
        if (!reply.replyText.includes('lời hứa') && !reply.replyText.includes('lạnh nhạt')) {
          throw new Error(`Hội thoại không phản ánh việc thất hứa: ${reply.replyText}`);
        }
        return 'Fallback 503 hoạt động mượt và hội thoại nhắc đúng bối cảnh thất hứa.';
      },
    },
    {
      id: 'rel_17_corruption_and_missing_npc',
      name: 'R17: Khôi phục JSON lỗi & Xử lý an toàn khi NPC đã bị xóa',
      category: 'Prompt 07 - An toàn dữ liệu',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r17', 'player_rel_main', 'Lý Hải Nam');
        const npcs = await h.npcManager.listStaticProfiles();
        const harry = npcs.find((n) => n.npcId === 'npc_hp_harry')!;

        await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: harry,
          action: 'chat',
          locationId: 'loc_acad_courtyard',
          gameMinutes: 900,
        });

        // Kiểm tra trường hợp danh sách NPC không còn harry (NPC bị xóa) -> không crash, gắn archived_npc
        const reducedRoster = npcs.filter((n) => n.npcId !== harry.npcId);
        const journalRes = await h.relationshipManager.getPublicRelationshipJournal({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npcProfiles: reducedRoster,
          npcLocationResolver: () => ({
            locationId: 'unknown',
            locationName: 'Không rõ',
            emotion: 'Bình tĩnh',
          }),
          currentGameMinutes: 950,
        });

        const archivedEntry = journalRes.data!.find((e) => e.npcId === harry.npcId);
        if (!archivedEntry || !archivedEntry.isNpcArchived || archivedEntry.perceivedStatus !== 'archived_npc') {
          throw new Error('NPC bị gỡ khỏi roster phải chuyển trạng thái archived_npc an toàn');
        }

        // Bơm JSON hỏng trực tiếp vào kho đúng prefix DATA_NAMESPACE_PREFIX
        await h.storage.setItem(
          'wizarding_legacy_data:player:player_rel_main:char_relationships_v1:char_r17_corrupt',
          '{broken_json'
        );
        const recovered = await h.relationshipManager.loadCharacterRelationshipStore(
          'player_rel_main',
          'player_rel_main',
          'char_r17_corrupt'
        );
        if (!recovered.ok || !recovered.data || !h.relationshipManager.getRecoveryNotice()) {
          throw new Error('Không tự khôi phục được khi JSON quan hệ bị hỏng');
        }
        return 'NPC bị xóa gắn archived_npc an toàn và JSON lỗi tự khôi phục kèm thông báo.';
      },
    },
    {
      id: 'rel_18_public_journal_privacy',
      name: 'R18: Nhật ký công khai không làm lộ chỉ số nội tâm hay bí mật ẩn của NPC',
      category: 'Prompt 07 - Quyền riêng tư',
      run: async () => {
        const h = makeHarness();
        const char = makeTestChar('char_r18', 'player_rel_main', 'Đinh Minh Khang');
        const npcs = await h.npcManager.listStaticProfiles();
        const snape = npcs.find((n) => n.npcId === 'npc_hp_snape')!;

        await h.relationshipManager.performSocialAction({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npc: snape,
          action: 'chat',
          locationId: 'loc_acad_practice_hall',
          gameMinutes: 700,
        });

        const journal = await h.relationshipManager.getPublicRelationshipJournal({
          actorPlayerId: 'player_rel_main',
          ownerPlayerId: 'player_rel_main',
          character: char,
          npcProfiles: npcs,
          npcLocationResolver: () => ({
            locationId: 'loc_acad_practice_hall',
            locationName: 'Khu Thực Hành Phép Thuật',
            emotion: 'Bình tĩnh',
          }),
          currentGameMinutes: 710,
        });

        const snapeEntry = journal.data!.find((e) => e.npcId === snape.npcId)! as unknown as Record<string, unknown>;
        if ('npcToPlayer' in snapeEntry) {
          throw new Error('Giao diện công khai KHÔNG được phơi bày trực tiếp object npcToPlayer nội tâm');
        }
        if (JSON.stringify(snapeEntry).includes(snape.secretText)) {
          throw new Error('Không được làm lộ secretText ẩn của NPC khi chưa mở khóa');
        }
        return 'Chỉ hiển thị thái độ cảm nhận được, giấu kín số liệu nội tâm và bí mật chưa mở.';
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
      detail: 'Sẵn sàng kiểm thử hệ thống quan hệ xã hội.',
    }));
  }

  async runAll(
    onProgress?: (results: SimulatedTestResult[]) => void
  ): Promise<SimulatedTestResult[]> {
    const results = this.getInitialCases();
    for (let i = 0; i < this.definitions.length; i++) {
      const def = this.definitions[i];
      const start = performance.now();
      try {
        const detail = await def.run();
        results[i] = {
          id: def.id,
          name: def.name,
          category: def.category,
          status: 'passed',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          detail,
        };
      } catch (err) {
        results[i] = {
          id: def.id,
          name: def.name,
          category: def.category,
          status: 'failed',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          detail: err instanceof Error ? err.message : 'Lỗi không xác định khi kiểm thử.',
        };
      }
      onProgress?.([...results]);
    }
    return results;
  }
}
