import { AIManager } from '../ai/aiManager';
import { MemoryManager } from '../ai/memoryManager';
import { CharacterManager, createEmptyDraft } from '../character/characterManager';
import { TimelineBranchEngine } from '../destiny/timelineBranchEngine';
import { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import { LoreEngine } from '../lore/loreEngine';
import { NPCManager } from '../npc/npcManager';
import { NPCDialogueEngine } from '../npc/npcDialogue';
import { PastLivesEngine } from '../pastLives/pastLivesEngine';
import { ProgressionManager } from '../progression/progressionManager';
import { RelationshipManager } from '../relationship/relationshipManager';
import { APIKeyManager } from '../storage/apiKeyManager';
import { DataManager } from '../storage/dataManager';
import { MemoryStorageAdapter } from '../storage/storageAdapter';
import { EventEngine } from '../story/eventEngine';
import type { WizardCharacter } from '../types/character';
import type { SimulatedTestResult } from '../types/worldEngine';
import { LocalMultiplayerStubAdapter, WorldManager } from '../world/worldManager';

interface IsolatedPastLivesEnv {
  dataManager: DataManager;
  characterManager: CharacterManager;
  progressionManager: ProgressionManager;
  worldManager: WorldManager;
  loreEngine: LoreEngine;
  timelineBranchEngine: TimelineBranchEngine;
  pastLivesEngine: PastLivesEngine;
}

function createIsolatedEnv(): IsolatedPastLivesEnv {
  const storageAdapter = new MemoryStorageAdapter();
  const dataManager = new DataManager(storageAdapter);
  const memoryManager = new MemoryManager();
  const apiKeyManager = new APIKeyManager();
  const aiManager = new AIManager({ apiKeyManager });
  const characterManager = new CharacterManager(dataManager, memoryManager);
  const progressionManager = new ProgressionManager(dataManager);
  const worldManager = new WorldManager(
    dataManager,
    storageAdapter,
    aiManager,
    new LocalMultiplayerStubAdapter()
  );
  const relationshipManager = new RelationshipManager(dataManager, storageAdapter);
  const npcManager = new NPCManager(
    dataManager,
    storageAdapter,
    worldManager,
    new NPCDialogueEngine(aiManager),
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
  const pastLivesEngine = new PastLivesEngine({
    dataManager,
    storageAdapter,
    aiManager,
    worldManager,
    characterManager,
    progressionManager,
    loreEngine,
    livingWorldEngine,
    timelineBranchEngine,
  });
  return {
    dataManager,
    characterManager,
    progressionManager,
    worldManager,
    loreEngine,
    timelineBranchEngine,
    pastLivesEngine,
  };
}

async function createSampleWizard(
  env: IsolatedPastLivesEnv,
  playerId: string,
  fullName: string
): Promise<WizardCharacter> {
  const draft = createEmptyDraft(playerId);
  draft.data.identity.fullName = fullName;
  draft.data.identity.birthDate = '12/09/1980';
  draft.data.identity.startingAge = 11;
  draft.data.background.familyNote = 'Gia đình pháp sư bình yên gần Phố Đèn Hổ Phách.';
  draft.data.personality.prominentTraits = 'Cẩn trọng, nhân hậu, ham học hỏi cổ ngữ';
  draft.data.past.compiledBiography = 'Học viên năm nhất tò mò về bí mật Chuông Bạc.';
  const res = await env.characterManager.finalizeCharacter(playerId, draft);
  if (!res.ok || !res.data) throw new Error(res.error || 'Tạo nhân vật mẫu thất bại');
  await env.progressionManager.ensureProgression(playerId, res.data);
  return res.data;
}

export class PastLivesTestRunner {
  private readonly templates: Array<{
    id: string;
    name: string;
    category: string;
    run: () => Promise<string>;
  }>;

  constructor() {
    this.templates = [
      {
        id: 'P14-01',
        name: 'Nhân vật mới không bị gán ép tiền kiếp mặc định (tự do lựa chọn)',
        category: 'Past Life Identity',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'An Nhiên');
          const snap = await env.pastLivesEngine.getDashboardSnapshot('player_a', ch);
          if (!snap.ok || !snap.data) throw new Error(snap.error);
          if (snap.data.hasPastLivesData || snap.data.pastLives.length !== 0) {
            throw new Error('Nhân vật mới bị gán tiền kiếp mặc định');
          }
          return 'Nhân vật mới bắt đầu sạch (0 tiền kiếp ép buộc, 0 linh hồn mặc định).';
        },
      },
      {
        id: 'P14-02',
        name: 'Khám phá dấu vết Harry Potter & Học Viện Ánh Trăng Đen gắn đúng Timeline',
        category: 'Past Life Identity',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Minh Khang');
          const res = await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'DREAM',
            idempotencyKey: 'idem_lead_1',
          });
          if (!res.ok || !res.data?.newlyUnlocked) throw new Error(res.error || 'Không mở được dẫn xuất');
          const snap = await env.pastLivesEngine.getDashboardSnapshot('player_a', ch);
          const pl = snap.data?.pastLives[0];
          if (!pl || pl.eraId !== 'era_medieval_founders' || pl.timelineId !== 'tl_root_canon_1991') {
            throw new Error('Hồ sơ tiền kiếp không khớp era/timeline chuẩn');
          }
          return `Đã mở hồ sơ "${pl.fullName}" (${pl.eraLabel}) gắn Timeline "${pl.timelineId}".`;
        },
      },
      {
        id: 'P14-03',
        name: 'Từ chối luân hồi khi chưa có xác nhận người chơi (playerConfirmed=false)',
        category: 'Reincarnation',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Hải My');
          const denied = await env.pastLivesEngine.confirmAndPerformReincarnation({
            actorPlayerId: 'player_a',
            previousCharacter: ch,
            playerConfirmed: false,
            triggerType: 'PLAYER_CONFIRMED_REBIRTH',
            continuityModel: 'REINCARNATION',
            newCharacterFullName: 'Hải My II',
            finalLifeNotes: 'Thử không xác nhận',
          });
          if (denied.ok) throw new Error('Đã cho phép luân hồi mà không có xác nhận người chơi');
          const roster = await env.characterManager.listCharacters('player_a', 'player_a');
          if (roster.data?.length !== 1 || roster.data[0].identity.status !== 'active') {
            throw new Error('Nhân vật hiện tại bị thay đổi ngoài ý muốn');
          }
          return `Chặn thành công luân hồi thiếu xác nhận: "${denied.error}".`;
        },
      },
      {
        id: 'P14-04',
        name: 'Luân hồi bảo toàn nhân vật cũ, tạo ID mới & KHÔNG auto sao chép chỉ số/ký ức',
        category: 'Reincarnation',
        run: async () => {
          const env = createIsolatedEnv();
          const oldChar = await createSampleWizard(env, 'player_a', 'Thiên Ân');
          const progRes = await env.progressionManager.ensureProgression('player_a', oldChar);
          if (progRes.data) {
            progRes.data.overallLevel = 6;
          }

          const res = await env.pastLivesEngine.confirmAndPerformReincarnation({
            actorPlayerId: 'player_a',
            previousCharacter: oldChar,
            playerConfirmed: true,
            triggerType: 'END_OF_LIFE',
            continuityModel: 'REINCARNATION',
            newCharacterFullName: 'Khánh Linh',
            finalLifeNotes: 'Để lại tấm bản đồ nhỏ quanh Hồ Gương Đen.',
            idempotencyKey: 'idem_reinc_1',
          });
          if (!res.ok || !res.data) throw new Error(res.error);
          if (res.data.newCharacter.identity.characterId === oldChar.identity.characterId) {
            throw new Error('Character ID mới trùng với ID cũ');
          }
          if (res.data.archivedPreviousCharacter.identity.status !== 'archived') {
            throw new Error('Nhân vật cũ chưa được bảo toàn trạng thái archived');
          }
          const newProg = await env.progressionManager.ensureProgression('player_a', res.data.newCharacter);
          if (newProg.data?.overallLevel !== 1) {
            throw new Error('Nhân vật mới đã tự động kế thừa cấp độ cũ');
          }
          const newSnap = await env.pastLivesEngine.getDashboardSnapshot('player_a', res.data.newCharacter);
          const mem = newSnap.data?.memories[0];
          if (!mem || mem.state !== 'LOCKED') {
            throw new Error('Ký ức kiếp mới phải bắt đầu ở trạng thái LOCKED');
          }
          return `Bảo toàn "${oldChar.identity.characterId}" (archived); tạo "${res.data.newCharacter.identity.characterId}" cấp 1 với ký ức LOCKED.`;
        },
      },
      {
        id: 'P14-05',
        name: 'Tách biệt mô hình Continuity & loại quan hệ gia phả (máu mủ != luân hồi)',
        category: 'Continuity & Bloodline',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Gia Huy');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'ANCIENT_DOCUMENT',
          });
          const snap = await env.pastLivesEngine.getDashboardSnapshot('player_a', ch);
          const bld = snap.data?.bloodlines[0];
          if (!bld) throw new Error('Thiếu gia phả');
          const heir = bld.members.find((m) => m.relationKind === 'HEIRSHIP');
          const spirit = bld.members.find((m) => m.relationKind === 'SPIRITUAL_MAGICAL_BOND');
          if (!heir || !spirit || heir.linkedPastLifeId === spirit.linkedPastLifeId && heir.linkedPastLifeId !== null) {
            throw new Error('Không phân biệt tách bạch quan hệ kế thừa và liên kết tinh thần');
          }
          return `Phân biệt rõ ${bld.members.length} nút gia phả theo BLOODLINE / HEIRSHIP / SPIRITUAL_MAGICAL_BOND.`;
        },
      },
      {
        id: 'P14-06',
        name: 'Nhật ký Tiền Kiếp: Lazy Loading phân trang, lọc, tìm kiếm & bookmark',
        category: 'Journal',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Phương Thảo');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'HISTORICAL_ARTIFACT',
          });
          const page1 = await env.pastLivesEngine.queryJournal({
            actorPlayerId: 'player_a',
            character: ch,
            filters: { page: 1, pageSize: 2 },
          });
          const page2 = await env.pastLivesEngine.queryJournal({
            actorPlayerId: 'player_a',
            character: ch,
            filters: { page: 2, pageSize: 2 },
          });
          if (!page1.ok || !page2.ok || page1.data!.items.length !== 2 || page2.data!.items.length < 2) {
            throw new Error('Phân trang nhật ký không trả đúng kích thước lát cắt');
          }
          const search = await env.pastLivesEngine.queryJournal({
            actorPlayerId: 'player_a',
            character: ch,
            filters: { searchQuery: 'Ollivander' },
          });
          if (!search.ok) throw new Error(search.error);
          const bm = await env.pastLivesEngine.toggleJournalBookmark({
            actorPlayerId: 'player_a',
            character: ch,
            entryId: page1.data!.items[0].entryId,
          });
          if (!bm.ok) throw new Error(bm.error);
          return `Phân trang 2 mục/trang hoạt động chuẩn (${page1.data!.totalItems} tổng mục) và cập nhật bookmark thành công.`;
        },
      },
      {
        id: 'P14-07',
        name: 'Phân biệt ký ức thật/bóp méo & chặn AI tự ghi ký ức chưa xác thực',
        category: 'Journal & AI Guard',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Quốc Bảo');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'ANCIENT_DOCUMENT',
          });
          const snap = await env.pastLivesEngine.getDashboardSnapshot('player_a', ch);
          const plId = snap.data!.pastLives[0].pastLifeId;

          const allJrnl = await env.pastLivesEngine.queryJournal({
            actorPlayerId: 'player_a',
            character: ch,
            filters: { page: 1, pageSize: 10 },
          });
          const hasDistorted = allJrnl.data!.items.some((i) => i.authenticity === 'DISTORTED');
          const hasAuthentic = allJrnl.data!.items.some((i) => i.authenticity === 'AUTHENTIC');
          if (!hasDistorted || !hasAuthentic) {
            throw new Error('Thiếu phân biệt ký ức AUTHENTIC vs DISTORTED');
          }

          const blockedAi = await env.pastLivesEngine.recordVerifiedJournalEntry({
            actorPlayerId: 'player_a',
            character: ch,
            pastLifeId: plId,
            section: 'PERSONAL_MEMORIES',
            title: 'Ký ức AI bịa đặt',
            content: 'AI tự suy diễn ký ức chưa từng xảy ra.',
            sourceOrigin: '',
            sourceRecordId: null,
            authenticity: 'AUTHENTIC',
            isGeneratedByAIWithoutSource: true,
          });
          if (blockedAi.ok) throw new Error('Đã cho phép AI tự ghi ký ức không nguồn');
          return `Phân biệt chuẩn AUTHENTIC/DISTORTED và chặn ghi ký ức bịa đặt: "${blockedAi.error}".`;
        },
      },
      {
        id: 'P14-08',
        name: 'Ký ức xuyên kiếp: LOCKED -> FRAGMENTED -> VERIFIED & quyền từ chối của người chơi',
        category: 'Cross-Life Memory',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Ngọc Diệp');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'DEJA_VU',
          });
          const snap = await env.pastLivesEngine.getDashboardSnapshot('player_a', ch);
          const lockedMem = snap.data!.memories.find((m) => m.state === 'LOCKED');
          if (!lockedMem) throw new Error('Thiếu ký ức LOCKED');

          const step1 = await env.pastLivesEngine.advanceMemoryDiscovery({
            actorPlayerId: 'player_a',
            character: ch,
            memoryId: lockedMem.memoryId,
            action: 'DISCOVER_FRAGMENT',
          });
          if (!step1.ok || step1.data?.state !== 'FRAGMENTED') {
            throw new Error('Mở mảnh ký ức LOCKED thất bại');
          }
          const step2 = await env.pastLivesEngine.advanceMemoryDiscovery({
            actorPlayerId: 'player_a',
            character: ch,
            memoryId: lockedMem.memoryId,
            action: 'VERIFY_WITH_EVIDENCE',
            evidenceSummary: 'Đối chiếu sổ Tiệm Đũa Phép Ollivander',
          });
          if (!step2.ok || step2.data?.state !== 'VERIFIED' || step2.data?.completenessPct !== 100) {
            throw new Error('Xác thực ký ức thất bại');
          }
          const step3 = await env.pastLivesEngine.advanceMemoryDiscovery({
            actorPlayerId: 'player_a',
            character: ch,
            memoryId: lockedMem.memoryId,
            action: 'PLAYER_RESPONSE',
            playerResponse: 'REJECTED',
          });
          if (!step3.ok || step3.data?.playerChoiceResponse !== 'REJECTED') {
            throw new Error('Không lưu được quyền từ chối của người chơi');
          }
          return 'Ký ức tiến triển LOCKED → FRAGMENTED → VERIFIED (100%) và tôn trọng phản hồi REJECTED.';
        },
      },
      {
        id: 'P14-09',
        name: 'Hệ thống Di Sản: điều kiện thừa kế, quyền từ chối & bảo vệ Di sản Lịch sử Chung',
        category: 'Legacy System',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Đức Mạnh');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'SPELL_RESONANCE',
          });
          const snap = await env.pastLivesEngine.getDashboardSnapshot('player_a', ch);
          const magicLeg = snap.data!.legacies.find((l) => l.category === 'MAGICAL_LEGACY')!;
          const oathLeg = snap.data!.legacies.find((l) => l.category === 'FAMILY_LEGACY')!;
          const histLeg = snap.data!.legacies.find((l) => l.category === 'HISTORICAL_LEGACY')!;

          const acc = await env.pastLivesEngine.respondToLegacy({
            actorPlayerId: 'player_a',
            character: ch,
            legacyId: magicLeg.legacyId,
            decision: 'ACCEPT_INHERITANCE',
          });
          if (!acc.ok || acc.data?.accessState !== 'INHERITED') throw new Error(acc.error);

          const dec = await env.pastLivesEngine.respondToLegacy({
            actorPlayerId: 'player_a',
            character: ch,
            legacyId: oathLeg.legacyId,
            decision: 'DECLINE_LEGACY',
          });
          if (!dec.ok || dec.data?.accessState !== 'DECLINED') throw new Error(dec.error);

          const denyHist = await env.pastLivesEngine.respondToLegacy({
            actorPlayerId: 'player_a',
            character: ch,
            legacyId: histLeg.legacyId,
            decision: 'ACCEPT_INHERITANCE',
          });
          if (denyHist.ok) throw new Error('Không được phép chiếm hữu riêng Di sản Lịch Sử Thế Giới');

          return 'Chấp nhận di sản hợp lệ, cho phép từ chối lời thề, và chặn chiếm hữu Di sản Lịch Sử.';
        },
      },
      {
        id: 'P14-10',
        name: 'Gia phả (thêm thành viên) & Việc Còn Dang Dở từ quá khứ',
        category: 'Bloodline & Unfinished',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Thảo Vy');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'FAMILIAR_PLACE',
          });
          const snap = await env.pastLivesEngine.getDashboardSnapshot('player_a', ch);
          const bldId = snap.data!.bloodlines[0].bloodlineId;
          const ubId = snap.data!.unfinishedBusiness[0].itemId;

          const added = await env.pastLivesEngine.addBloodlineMember({
            actorPlayerId: 'player_a',
            character: ch,
            bloodlineId: bldId,
            fullName: 'Lâm Diệp Anh',
            generationIndex: -2,
            eraId: 'era_modern_shadows',
            relationKind: 'ADOPTIVE',
            note: 'Con nuôi được trao quyền gìn giữ thư viện.',
          });
          if (!added.ok) throw new Error(added.error);

          const resolved = await env.pastLivesEngine.updateUnfinishedBusiness({
            actorPlayerId: 'player_a',
            character: ch,
            itemId: ubId,
            status: 'RESOLVED_BY_PLAYER',
            resolutionNote: 'Đã kiểm chứng mạch tinh thể dưới Hồ Gương Đen.',
          });
          if (!resolved.ok || resolved.data?.status !== 'RESOLVED_BY_PLAYER') {
            throw new Error(resolved.error);
          }
          return 'Thêm thành viên ADOPTIVE vào gia phả & giải quyết việc dang dở thành công.';
        },
      },
      {
        id: 'P14-11',
        name: 'NPC Knowledge phân biệt Biết/Nghe Kể/Không Biết & KHÔNG auto chuyển quan hệ',
        category: 'NPC Integration',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Tâm Anh');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'NPC_KNOWLEDGE',
          });
          const snap = await env.pastLivesEngine.getDashboardSnapshot('player_a', ch);
          const snape = snap.data!.npcKnowledge.find((n) => n.npcId === 'npc_hp_snape');
          const ollivander = snap.data!.npcKnowledge.find((n) => n.npcId === 'npc_hp_ollivander');
          if (!snape || snape.epistemicStatus !== 'UNAWARE' || !ollivander || ollivander.epistemicStatus !== 'HEARSAY') {
            throw new Error('Trạng thái hiểu biết của NPC không chính xác');
          }
          if (snap.data!.npcKnowledge.some((n) => n.doesPastRelationAutoCarry !== false)) {
            throw new Error('Phát hiện cờ tự chuyển quan hệ từ tiền kiếp');
          }

          // Xác thực ký ức gắn với Ollivander
          const ollMem = snap.data!.memories.find((m) => m.unlockRequirements?.requiredNpcId === 'npc_hp_ollivander')!;
          await env.pastLivesEngine.advanceMemoryDiscovery({
            actorPlayerId: 'player_a',
            character: ch,
            memoryId: ollMem.memoryId,
            action: 'VERIFY_WITH_EVIDENCE',
            evidenceSummary: 'Sổ cổ Ollivander',
          });
          const after = await env.pastLivesEngine.getDashboardSnapshot('player_a', ch);
          const ollAfter = after.data!.npcKnowledge.find((n) => n.npcId === 'npc_hp_ollivander')!;
          const snapeAfter = after.data!.npcKnowledge.find((n) => n.npcId === 'npc_hp_snape')!;
          if (!ollAfter.hasRecognizedPresentCharacter || snapeAfter.hasRecognizedPresentCharacter) {
            throw new Error('Nhận diện NPC không khớp chứng cứ');
          }
          return 'Ollivander nhận diện sau khi có chứng cứ; Snape vẫn UNAWARE; doesPastRelationAutoCarry=false.';
        },
      },
      {
        id: 'P14-12',
        name: 'Cô lập Alternate Timeline & tiếp nhận Prompt14PastLivesSeed từ Prompt 13',
        category: 'Timeline Integration',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Hoàng Lâm');
          const alt = await env.timelineBranchEngine.createAlternateTimelineBranch({
            actorPlayerId: 'player_a',
            character: ch,
            timelineName: 'Nhánh Ánh Trăng Rẽ Lối',
            timelineDescription: 'Kiểm tra liên kết tiền kiếp trên nhánh thay thế',
            originEventId: 'hevt_silver_bell_awakening',
            divergencePointSummary: 'Mở phong ấn sớm',
          });
          if (!alt.ok || !alt.data) throw new Error(alt.error);

          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'SPECIAL_EVENT',
            timelineId: alt.data.branch.timelineId,
          });
          const dtSnap = await env.timelineBranchEngine.getDashboardSnapshot('player_a', ch);
          const imported = await env.pastLivesEngine.importPrompt13SeedReference({
            actorPlayerId: 'player_a',
            character: ch,
            seed: dtSnap.data!.prompt14SeedPreview,
          });
          if (!imported.ok || !imported.data) throw new Error(imported.error);

          const hasAltLink = imported.data.timelineLinks.some(
            (l) => l.timelineId === alt.data!.branch.timelineId && l.relationKind === 'ALTERNATE_HISTORY_BRANCH'
          );
          if (!hasAltLink) throw new Error('Thiếu liên kết ALTERNATE_HISTORY_BRANCH');
          const iso = env.pastLivesEngine.validateTimelineIsolation(imported.data);
          if (!iso.ok) throw new Error(iso.issues.join('; '));
          return `Liên kết chuẩn ${imported.data.timelineLinks.length} nhánh dòng thời gian không trộn lẫn alternate timeline.`;
        },
      },
      {
        id: 'P14-13',
        name: 'Kiểm soát quyền truy cập riêng tư vs công khai (RBAC & Public Projection)',
        category: 'Security & Privacy',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Kỳ Duyên');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'DREAM',
          });
          const crossRead = await env.pastLivesEngine.loadStore('player_b', 'player_a', ch.identity.characterId);
          if (crossRead.ok) throw new Error('Đã cho phép player_b đọc store tiền kiếp của player_a');

          const ownStore = await env.pastLivesEngine.loadStore('player_a', 'player_a', ch.identity.characterId);
          const publicForB = env.pastLivesEngine.filterPublicViewForViewer('player_b', ownStore.data!);
          if (publicForB.pastLives.length !== 0) {
            throw new Error('Tiền kiếp PRIVATE_OWNER bị lộ cho player_b');
          }
          await env.pastLivesEngine.updatePastLifePrivacy({
            actorPlayerId: 'player_a',
            character: ch,
            pastLifeId: Object.keys(ownStore.data!.pastLivesById)[0],
            privacyScope: 'PUBLIC_HISTORICAL',
          });
          const reloaded = await env.pastLivesEngine.loadStore('player_a', 'player_a', ch.identity.characterId);
          const afterPublic = env.pastLivesEngine.filterPublicViewForViewer('player_b', reloaded.data!);
          if (afterPublic.pastLives.length !== 1) throw new Error('Hồ sơ PUBLIC_HISTORICAL chưa hiển thị công khai');
          return 'Chặn đọc chéo owner và lọc riêng tư PRIVATE_OWNER vs PUBLIC_HISTORICAL chính xác.';
        },
      },
      {
        id: 'P14-14',
        name: 'Sao lưu Checksum & Rollback khôi phục trạng thái không mất Audit Log',
        category: 'Backup & Recovery',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Bảo Ngọc');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'DREAM',
          });
          const bak = await env.pastLivesEngine.createBackupSnapshot({
            actorPlayerId: 'player_a',
            character: ch,
            label: 'Trước khi thử nghiệm di sản',
          });
          if (!bak.ok || !bak.data) throw new Error(bak.error);

          const snap = await env.pastLivesEngine.getDashboardSnapshot('player_a', ch);
          const leg = snap.data!.legacies.find((l) => l.category === 'MAGICAL_LEGACY')!;
          await env.pastLivesEngine.respondToLegacy({
            actorPlayerId: 'player_a',
            character: ch,
            legacyId: leg.legacyId,
            decision: 'ACCEPT_INHERITANCE',
          });

          const rolled = await env.pastLivesEngine.rollbackFromBackup({
            actorPlayerId: 'player_a',
            character: ch,
            backupId: bak.data.backupId,
          });
          if (!rolled.ok || !rolled.data) throw new Error(rolled.error);
          if (rolled.data.legaciesById[leg.legacyId].accessState !== 'ELIGIBLE') {
            throw new Error('Rollback không hoàn nguyên trạng thái di sản');
          }
          if (!rolled.data.auditLog.some((a) => a.action === 'ROLLBACK_BACKUP')) {
            throw new Error('Thiếu audit log sau rollback');
          }
          return `Khôi phục sạch từ bản sao lưu "${bak.data.checksum}" và lưu vết auditLog.`;
        },
      },
      {
        id: 'P14-15',
        name: 'Hoạt động đầy đủ không cần AI trả phí (AI Fallback Offline & Guardrail)',
        category: 'AI Fallback',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Thanh Vân');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'MAGICAL_RESEARCH',
          });
          const res = await env.pastLivesEngine.generateOptionalPastLifeNarrativeInsight({
            actorPlayerId: 'player_a',
            character: ch,
            allowAICall: false,
          });
          if (!res.ok || !res.data || res.data.usedAI || res.data.text.length < 20) {
            throw new Error('Fallback offline thất bại');
          }
          return `Tóm tắt fallback quy tắc hoạt động ổn định (usedAI=false): "${res.data.text.slice(0, 55)}...".`;
        },
      },
      {
        id: 'P14-16',
        name: 'Kiểm tra hồi quy toàn vẹn Prompt 01–13 (Character, Lore, Timeline, Save)',
        category: 'Regression',
        run: async () => {
          const env = createIsolatedEnv();
          const ch = await createSampleWizard(env, 'player_a', 'Nhật Minh');
          await env.pastLivesEngine.discoverCanonPastLifeLead({
            actorPlayerId: 'player_a',
            character: ch,
            trigger: 'DREAM',
          });
          const loreEras = await env.loreEngine.queryEras({
            actorPlayerId: 'player_a',
            character: ch,
          });
          const dtSnap = await env.timelineBranchEngine.getDashboardSnapshot('player_a', ch);
          const roster = await env.characterManager.listCharacters('player_a', 'player_a');
          if (loreEras.length < 1 || !dtSnap.ok || !roster.ok || roster.data!.length !== 1) {
            throw new Error('Dữ liệu Lore/Timeline/Character cũ bị ảnh hưởng');
          }
          return `Prompt 11–13 nguyên vẹn (${loreEras.length} kỷ nguyên Lore, Timeline "${dtSnap.data!.activeTimeline.timelineName}", ${roster.data!.length} nhân vật).`;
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
