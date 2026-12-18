import type {
  BloodlineRecord,
  CrossLifeMemory,
  LegacyRecord,
  LifeContinuity,
  NpcPastLifeKnowledgeRecord,
  PastLifeJournalEntry,
  PastLifeProfile,
  PastLivesStore,
  UnfinishedBusinessItem,
} from '../types/pastLives';
import { PAST_LIVES_SCHEMA_VERSION } from '../types/pastLives';

export function createEmptyPastLivesStore(
  ownerPlayerId: string,
  characterId: string,
  nowIso: string = new Date().toISOString()
): PastLivesStore {
  return {
    schemaVersion: PAST_LIVES_SCHEMA_VERSION,
    characterId,
    ownerPlayerId,
    hasActivatedPastLivesSystem: false,
    continuitiesById: {},
    pastLivesById: {},
    journalIndexById: {},
    memoriesById: {},
    legaciesById: {},
    bloodlinesById: {},
    unfinishedBusinessById: {},
    npcKnowledgeById: {},
    timelineLinks: [],
    reincarnationHistory: [],
    backups: [],
    processedIdempotencyKeys: [],
    auditLog: [],
    version: 1,
    updatedAt: nowIso,
  };
}

/**
 * Gói Tiền Kiếp / Di Sản Tổ Tiên gắn với bối cảnh Harry Potter Canon & Học Viện Ánh Trăng Đen.
 * CHỈ được gắn vào hồ sơ nhân vật khi người chơi khám phá qua gameplay hoặc xác nhận luân hồi,
 * tuyệt đối không tự động gán ép cho mọi nhân vật mới.
 */
export interface DiscoverablePastLifePack {
  packId: string;
  title: string;
  continuity: LifeContinuity;
  pastLife: PastLifeProfile;
  journalEntries: PastLifeJournalEntry[];
  memories: CrossLifeMemory[];
  legacies: LegacyRecord[];
  bloodline: BloodlineRecord;
  unfinishedBusiness: UnfinishedBusinessItem[];
  npcKnowledge: NpcPastLifeKnowledgeRecord[];
}

export function buildCanonMoonshadowPastLifePack(input: {
  ownerPlayerId: string;
  targetCharacterId: string;
  timelineId: string;
  nowIso: string;
}): DiscoverablePastLifePack {
  const { ownerPlayerId, targetCharacterId, timelineId, nowIso } = input;

  const continuityId = `cont_moonshadow_${targetCharacterId}`;
  const pastLifeId = `plife_elara_starscribe_${targetCharacterId}`;
  const bloodlineId = `bld_nguyet_anh_${targetCharacterId}`;
  const journalId = `jrnl_${pastLifeId}`;

  const continuity: LifeContinuity = {
    continuityId,
    ownerPlayerId,
    model: 'SPIRITUAL_ECHO',
    title: 'Mạch Dư Âm Cổ Ngữ & Huyết Mạch Ánh Trăng Đen',
    loreExplanation:
      'Một dấu vết tinh thần còn đọng lại quanh Thư Viện Cấm và Hồ Gương Đen — chưa khẳng định luân hồi trọn vẹn, người chơi tự quyết định cách diễn giải.',
    orderedPastLifeIds: [pastLifeId],
    linkedCharacterIds: [targetCharacterId],
    isConfirmedByPlayerOrLore: false,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const pastLife: PastLifeProfile = {
    pastLifeId,
    characterId: null,
    continuityId,
    ownerPlayerId,
    fullName: 'Lâm Nguyệt Dao (Lady Lyra Moonshadow)',
    gender: 'Nữ',
    appearanceSummary: 'Mái tóc đen ánh bạc, mắt hổ phách nhạt, thường khoác áo choàng chàm thêu Cổ Ngữ Ánh Sao.',
    familySummary: 'Nhánh thứ tộc Nguyệt Ảnh từng giao lưu với học giả Ravenclaw tại Hogwarts.',
    bloodlineId,
    bloodlineLabel: 'Gia Tộc Nguyệt Ảnh',
    eraId: 'era_medieval_founders',
    eraLabel: 'Thời Đại Tứ Đại Sáng Lập & Cổ Tự',
    birthPlace: 'Thung Lũng Sương Bạc (Liên minh Học Viện Ánh Trăng Đen)',
    hogwartsHouse: 'Ravenclaw',
    occupation: 'Người Giữ Ấn Cổ Ngữ & Sứ Giả Giao Lưu Đông–Tây',
    magicalAbilities: [
      'Giải mã Cổ Ngữ Ánh Sao',
      'Bùa Hộ Mệnh Sợi Sáng (Lumen Thread cổ)',
      'Chế tác Chuông Bạc niêm phong ký ức',
    ],
    relationships: [
      {
        npcId: 'lore_char_rowena_diadem_scribe',
        name: 'Rowena Ravenclaw (Sử liệu)',
        relationLabel: 'Đồng nghiệp học thuật',
        didNotAutoCarryNote: 'Quan hệ quá khứ không tự chuyển sang nhân vật hiện tại.',
      },
      {
        npcId: 'npc_hp_ollivander',
        name: 'Tổ tiên dòng họ Ollivander',
        relationLabel: 'Thợ chế tác đũa phép hợp tác',
        didNotAutoCarryNote: 'Garrick Ollivander hiện tại chỉ biết qua sổ cổ gia tộc.',
      },
    ],
    majorEvents: ['hevt_founders_charter', 'hevt_mirror_vault_sealing'],
    achievements: ['Đồng sáng chế Chuông Bạc Hộ Mệnh bảo vệ Khu Cấm Thư Viện'],
    mistakes: ['Đã giấu một mảnh mật ước dưới đáy Hồ Gương Đen mà không báo Hội Đồng'],
    secrets: ['Cất giữ bản sao chìa khóa tinh thể của Hầm Gương Thời Gian'],
    endOfLifeCause: 'Mất tích trong đêm phong ấn Hầm Gương Cổ sau bất đồng với Salazar Slytherin.',
    timelineId,
    timelineRelation: timelineId === 'tl_root_canon_1991' ? 'SAME_TIMELINE' : 'ALTERNATE_HISTORY_BRANCH',
    journalId,
    status: 'HISTORICAL',
    privacyScope: 'PRIVATE_OWNER',
    isPlayerCharacterOrigin: false,
    worldMinutesStart: -150000000,
    worldMinutesEnd: -135000000,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const journalEntries: PastLifeJournalEntry[] = [
    {
      entryId: `jentry_${pastLifeId}_1`,
      pastLifeId,
      characterId: null,
      ownerPlayerId,
      section: 'LIFE_OVERVIEW',
      title: 'Khởi hành tới Tháp Thiên Văn Hogwarts',
      content:
        'Năm 1012, ta mang theo Chuông Bạc Ánh Trăng Đen vượt biển sương sang Anh Quốc để trao đổi Cổ Ngữ với học viện của bốn Nhà Sáng Lập.',
      eraId: 'era_medieval_founders',
      timelineId,
      eventCategory: 'historical_journey',
      sourceOrigin: 'Biên niên sử Cổ Tự Thư Viện Ánh Trăng Đen',
      sourceRecordId: 'hevt_founders_charter',
      authenticity: 'AUTHENTIC',
      isBookmarked: false,
      privacyScope: 'PRIVATE_OWNER',
      occurredGameMinutes: -145000000,
      createdAt: nowIso,
    },
    {
      entryId: `jentry_${pastLifeId}_2`,
      pastLifeId,
      characterId: null,
      ownerPlayerId,
      section: 'MAGICAL_MEMORIES',
      title: 'Bí thuật Bùa Hộ Mệnh Sợi Sáng & Hầm Gương',
      content:
        'Kết hợp Cổ Ngữ Ánh Sao với bùa phản chiếu Ravenclaw giúp khóa kín hành lang Hầm Gương mà không làm tổn thương học sinh.',
      eraId: 'era_medieval_founders',
      timelineId,
      eventCategory: 'magical_invention',
      sourceOrigin: 'Ghi chép thực nghiệm trong Khu Cấm',
      sourceRecordId: 'hevt_mirror_vault_sealing',
      authenticity: 'AUTHENTIC',
      isBookmarked: true,
      privacyScope: 'PRIVATE_OWNER',
      occurredGameMinutes: -140000000,
      createdAt: nowIso,
    },
    {
      entryId: `jentry_${pastLifeId}_3`,
      pastLifeId,
      characterId: null,
      ownerPlayerId,
      section: 'UNFINISHED_BUSINESS',
      title: 'Lời hứa chưa trọn với người gác Chuông Bạc',
      content:
        'Nếu một ngày Chuông Bạc ngân vang giữa kỷ nguyên mới, xin hãy kiểm tra vết nứt dưới Hồ Gương Đen trước kỳ trăng máu.',
      eraId: 'era_medieval_founders',
      timelineId,
      eventCategory: 'promise_oath',
      sourceOrigin: 'Di thư niêm phong bên Chuông Bạc',
      sourceRecordId: 'lore_art_mirror_of_echoes',
      authenticity: 'AUTHENTIC',
      isBookmarked: false,
      privacyScope: 'PRIVATE_OWNER',
      occurredGameMinutes: -135500000,
      createdAt: nowIso,
    },
    {
      entryId: `jentry_${pastLifeId}_4`,
      pastLifeId,
      characterId: null,
      ownerPlayerId,
      section: 'PERSONAL_MEMORIES',
      title: 'Lời đồn sai lệch về chiếc vương miện bị đánh tráo',
      content:
        'Dân gian từng đồn Lâm Nguyệt Dao đã đánh cắp di vật Ravenclaw, nhưng hồ sơ Hội Đồng chỉ ghi nhận tranh chấp về phong ấn Hầm Gương.',
      eraId: 'era_medieval_founders',
      timelineId,
      eventCategory: 'rumor_vs_fact',
      sourceOrigin: 'Truyền miệng tại Phố Đèn Hổ Phách',
      sourceRecordId: null,
      authenticity: 'DISTORTED',
      isBookmarked: false,
      privacyScope: 'PUBLIC_HISTORICAL',
      occurredGameMinutes: -134000000,
      createdAt: nowIso,
    },
  ];

  const memories: CrossLifeMemory[] = [
    {
      memoryId: `mem_bell_echo_${targetCharacterId}`,
      ownerPlayerId,
      targetCharacterId,
      pastLifeId,
      title: 'Hồi Chuông Bạc Trong Mơ',
      fragmentSummary: 'Một âm thanh chuông bạc lạnh buốt vang lên giữa hành lang đá cổ quen thuộc đến kỳ lạ.',
      fullVerifiedNarrative:
        'Bạn nhớ rõ khoảnh khắc Lâm Nguyệt Dao khắc ba ký tự Ánh Sao lên chuôi Chuông Bạc để giữ phong ấn Hầm Gương.',
      distortedVariant: 'Trong cơn ác mộng mờ ảo, bóng người áo chàm dường như tự tay đập vỡ chuông.',
      sourceOrigin: 'Giấc mơ cộng hưởng bên Chuông Bạc',
      discoveryTrigger: 'DREAM',
      unlockConditionSummary: 'Có thể thức tỉnh qua giấc mơ hoặc chạm Chuông Bạc.',
      unlockRequirements: { minOverallLevel: 1 },
      state: 'FRAGMENTED',
      authenticity: 'AUTHENTIC',
      completenessPct: 45,
      reliabilityScore: 70,
      timelineId,
      timelineRelation: timelineId === 'tl_root_canon_1991' ? 'SAME_TIMELINE' : 'ALTERNATE_HISTORY_BRANCH',
      discoveredAtIso: nowIso,
      discoveredGameMinutes: 0,
      gameplayImpactNote: 'Gợi mở manh mối tìm hiểu bí mật Khu Cấm Thư Viện (tùy bạn chọn theo hay bỏ qua).',
      playerChoiceResponse: 'UNDECIDED',
      privacyScope: 'PRIVATE_OWNER',
    },
    {
      memoryId: `mem_ollivander_ledger_${targetCharacterId}`,
      ownerPlayerId,
      targetCharacterId,
      pastLifeId,
      title: 'Sổ Tay Lõi Đũa Nguyệt Mộc',
      fragmentSummary: 'Ký ức về một tiệm đũa phép cổ bụi bặm và hương gỗ thủy tùng.',
      fullVerifiedNarrative:
        'Tài liệu cổ tại Tiệm Đũa Phép Ollivander ghi nhận công thức lõi lông phượng hoàng hòa quyện bụi sao của Lâm Nguyệt Dao.',
      sourceOrigin: 'Sổ cổ Tiệm Đũa Phép Ollivander',
      discoveryTrigger: 'ANCIENT_DOCUMENT',
      unlockConditionSummary: 'Cần đối chiếu tài liệu Lore hoặc đạt cấp độ 2+ để mở khóa và xác thực.',
      unlockRequirements: {
        minOverallLevel: 2,
        requiredNpcId: 'npc_hp_ollivander',
      },
      state: 'LOCKED',
      authenticity: 'AUTHENTIC',
      completenessPct: 0,
      reliabilityScore: 95,
      timelineId,
      timelineRelation: timelineId === 'tl_root_canon_1991' ? 'SAME_TIMELINE' : 'ALTERNATE_HISTORY_BRANCH',
      discoveredAtIso: null,
      discoveredGameMinutes: null,
      gameplayImpactNote: 'Mở khóa hiểu biết sâu hơn về nguồn gốc đũa phép cổ.',
      playerChoiceResponse: 'UNDECIDED',
      privacyScope: 'PRIVATE_OWNER',
    },
    {
      memoryId: `mem_sealed_mirror_pact_${targetCharacterId}`,
      ownerPlayerId,
      targetCharacterId,
      pastLifeId,
      title: 'Mật Ước Phong Ấn Dưới Đáy Hồ',
      fragmentSummary: 'Một mảnh ký ức bị che phủ bởi sương tím — có dấu hiệu bị sửa đổi hoặc phong ấn.',
      fullVerifiedNarrative:
        'Giáo sư Dumbledore và Hội Đồng Học Viện từng niêm phong hồ sơ về giao ước giữa Học Viện Ánh Trăng Đen và Hogwarts.',
      distortedVariant: 'Tin đồn cho rằng giao ước nhằm xóa bỏ hoàn toàn ký ức của người gác ấn.',
      sourceOrigin: 'Phòng Lưu Trữ Niêm Phong / Hồ Gương Đen',
      discoveryTrigger: 'HISTORICAL_ARTIFACT',
      unlockConditionSummary: 'Đang bị phong ấn — cần tra cứu Lore hoặc đạt cấp 3+ với sự chứng thực của Dumbledore.',
      unlockRequirements: {
        minOverallLevel: 3,
        requiredNpcId: 'npc_hp_dumbledore',
      },
      state: 'SUPPRESSED',
      authenticity: 'UNVERIFIED_CLAIM',
      completenessPct: 15,
      reliabilityScore: 40,
      timelineId,
      timelineRelation: timelineId === 'tl_root_canon_1991' ? 'SAME_TIMELINE' : 'ALTERNATE_HISTORY_BRANCH',
      discoveredAtIso: null,
      discoveredGameMinutes: null,
      gameplayImpactNote: 'Tạo ngã rẽ điều tra: chấp nhận giải ấn hoặc giữ kín bí mật.',
      playerChoiceResponse: 'UNDECIDED',
      privacyScope: 'PRIVATE_OWNER',
    },
  ];

  const legacies: LegacyRecord[] = [
    {
      legacyId: `leg_silver_bell_charm_${targetCharacterId}`,
      ownerPlayerId,
      originPastLifeId: pastLifeId,
      originCharacterName: 'Lâm Nguyệt Dao',
      category: 'MAGICAL_LEGACY',
      privacyScope: 'PRIVATE_OWNER',
      title: 'Bản Thảo Bùa Sợi Sáng Ánh Sao',
      description:
        'Công thức tinh chỉnh bùa Lumen Thread giúp nhìn thấy các vết nứt thời gian và bùa ẩn giấu.',
      artifactOrLoreId: 'lore_art_mirror_of_echoes',
      inheritanceConditionSummary: 'Cần xác thực ít nhất 1 ký ức liên quan hoặc sở hữu huyết mạch Nguyệt Ảnh.',
      requiredBloodlineId: bloodlineId,
      requiredMinOverallLevel: 1,
      accessState: 'ELIGIBLE',
      authenticity: 'AUTHENTIC',
      claimedByCharacterId: null,
      timelineId,
      consequenceHookNote: 'Tiếp nhận sẽ giúp việc giải mã cổ ngữ thuận lợi hơn nhưng thu hút sự chú ý của Hội Đồng.',
      updatedAt: nowIso,
    },
    {
      legacyId: `leg_oath_silver_bell_${targetCharacterId}`,
      ownerPlayerId,
      originPastLifeId: pastLifeId,
      originCharacterName: 'Lâm Nguyệt Dao',
      category: 'FAMILY_LEGACY',
      privacyScope: 'SHARED_FAMILY',
      title: 'Lời Thề Canh Gác Bờ Hồ Gương Đen',
      description:
        'Trách nhiệm truyền đời của chi thứ Nguyệt Ảnh: giữ ổn định mạch tinh thể bên dưới Học Viện.',
      curseOrOathNote: 'Lời thề danh dự gia tộc — người hậu thế có toàn quyền tiếp nối hoặc khước từ.',
      inheritanceConditionSummary: 'Thành viên trong gia phả Nguyệt Ảnh hoặc người được chỉ định kế thừa.',
      requiredBloodlineId: bloodlineId,
      requiredMinOverallLevel: 1,
      accessState: 'ELIGIBLE',
      authenticity: 'AUTHENTIC',
      claimedByCharacterId: null,
      timelineId,
      consequenceHookNote: 'Nếu từ chối, bạn hoàn toàn tự do theo con đường riêng không bị trừng phạt ép buộc.',
      updatedAt: nowIso,
    },
    {
      legacyId: `leg_founders_accord_${targetCharacterId}`,
      ownerPlayerId,
      originPastLifeId: pastLifeId,
      originCharacterName: 'Lâm Nguyệt Dao',
      category: 'HISTORICAL_LEGACY',
      privacyScope: 'PUBLIC_HISTORICAL',
      title: 'Chứng Thư Giao Lưu Ánh Trăng Đen — Hogwarts',
      description:
        'Văn kiện lịch sử công nhận chương trình trao đổi học giả giữa Học Viện Ánh Trăng Đen và Hogwarts.',
      artifactOrLoreId: 'lore_world_moonshadow_origin',
      inheritanceConditionSummary: 'Di sản lịch sử công cộng — thuộc về lịch sử chung, không thuộc sở hữu cá nhân.',
      accessState: 'UNCLAIMED',
      authenticity: 'AUTHENTIC',
      claimedByCharacterId: null,
      timelineId,
      updatedAt: nowIso,
    },
  ];

  const bloodline: BloodlineRecord = {
    bloodlineId,
    ownerPlayerId,
    familyName: 'Gia Tộc Nguyệt Ảnh (Moonshadow)',
    crestMotto: 'Ánh sao soi lối qua màn sương thời gian',
    privacyScope: 'SHARED_FAMILY',
    traditions: [
      'Ghi chép nhật ký bằng mực bạc vào đêm trăng non',
      'Không ép buộc hậu duệ kế thừa lời thề tổ tiên',
    ],
    familySecrets: ['Một chi nhánh từng ký mật ước giữ chìa khóa tinh thể cùng Ravenclaw.'],
    familyCursesOrOaths: ['Lời thề Canh Gác Hồ Gương Đen (có thể tự nguyện giải trừ).'],
    historicalEventsImpactingFamily: ['hevt_founders_charter', 'hevt_mirror_vault_sealing'],
    members: [
      {
        memberId: `mem_tree_elara_${targetCharacterId}`,
        fullName: 'Lâm Nguyệt Dao',
        generationIndex: -3,
        eraId: 'era_medieval_founders',
        relationKind: 'BLOODLINE',
        parentMemberIds: [],
        spouseMemberIds: [],
        linkedPastLifeId: pastLifeId,
        linkedCharacterId: null,
        isLiving: false,
        bloodlineTraitOrNote: 'Người đặt nền móng Cổ Ngữ Ánh Sao tại Học Viện.',
      },
      {
        memberId: `mem_tree_adrian_${targetCharacterId}`,
        fullName: 'Lâm Minh Triết',
        generationIndex: -1,
        eraId: 'era_modern_shadows',
        relationKind: 'HEIRSHIP',
        parentMemberIds: [`mem_tree_elara_${targetCharacterId}`],
        spouseMemberIds: [],
        linkedPastLifeId: null,
        linkedCharacterId: null,
        isLiving: false,
        bloodlineTraitOrNote: 'Người lưu giữ gia phả và trao lại hộp đồng hồ bạc (kế thừa danh vị, không phải luân hồi).',
      },
      {
        memberId: `mem_tree_current_${targetCharacterId}`,
        fullName: 'Nhân vật hiện tại',
        generationIndex: 0,
        eraId: 'era_current_player_term',
        relationKind: 'SPIRITUAL_MAGICAL_BOND',
        parentMemberIds: [`mem_tree_adrian_${targetCharacterId}`],
        spouseMemberIds: [],
        linkedPastLifeId: null,
        linkedCharacterId: targetCharacterId,
        isLiving: true,
        bloodlineTraitOrNote: 'Có liên hệ di sản/tinh thần với gia tộc; tự do chọn hướng đi riêng.',
      },
    ],
    sharedWithPlayerIds: [],
    updatedAt: nowIso,
  };

  const unfinishedBusiness: UnfinishedBusinessItem[] = [
    {
      itemId: `ub_bell_promise_${targetCharacterId}`,
      pastLifeId,
      originCharacterName: 'Lâm Nguyệt Dao',
      kind: 'UNFULFILLED_PROMISE',
      title: 'Kiểm chứng vết nứt dưới Hồ Gương Đen',
      summary: 'Lời nhắn từ di thư cổ: kiểm tra mạch tinh thể trước khi sương tím lan rộng.',
      linkedNpcId: 'npc_hp_dumbledore',
      linkedTimelineId: timelineId,
      status: 'OPEN',
      updatedAt: nowIso,
    },
    {
      itemId: `ub_ollivander_debt_${targetCharacterId}`,
      pastLifeId,
      originCharacterName: 'Lâm Nguyệt Dao',
      kind: 'PAST_DEBT',
      title: 'Bản thảo lõi đũa chưa hoàn trả nhà Ollivander',
      summary: 'Món nợ học thuật từ thế kỷ XI được ghi lại trong sổ gia truyền Tiệm Đũa Phép.',
      linkedNpcId: 'npc_hp_ollivander',
      linkedTimelineId: timelineId,
      status: 'OPEN',
      updatedAt: nowIso,
    },
  ];

  const npcKnowledge: NpcPastLifeKnowledgeRecord[] = [
    {
      recordId: `npck_dumbledore_${targetCharacterId}`,
      npcId: 'npc_hp_dumbledore',
      npcName: 'Albus Dumbledore',
      pastLifeId,
      epistemicStatus: 'KNOWN_FACT',
      knowledgeSource: 'ANCIENT_DOCUMENT',
      knownSummary:
        'Giáo sư Dumbledore từng đọc hồ sơ gốc về Lâm Nguyệt Dao trong Thư Viện Cấm Hogwarts, nhưng không tự quy kết bạn là luân hồi của bà.',
      requiredEvidenceToRecognizePresent: 'Cần xác thực ít nhất 1 ký ức VERIFIED hoặc trình diện Bùa Sợi Sáng cổ.',
      hasRecognizedPresentCharacter: false,
      doesPastRelationAutoCarry: false,
    },
    {
      recordId: `npck_ollivander_${targetCharacterId}`,
      npcId: 'npc_hp_ollivander',
      npcName: 'Garrick Ollivander',
      pastLifeId,
      epistemicStatus: 'HEARSAY',
      knowledgeSource: 'GENEALOGY_RESEARCH',
      knownSummary:
        'Ông Ollivander nhớ sổ gia truyền nhắc tới loại gỗ Nguyệt Mộc thời cổ, song mới nghe kể chứ chưa kiểm chứng liên hệ với bạn.',
      requiredEvidenceToRecognizePresent: 'Cần mở khóa ký ức Sổ Tay Lõi Đũa Nguyệt Mộc.',
      hasRecognizedPresentCharacter: false,
      doesPastRelationAutoCarry: false,
    },
    {
      recordId: `npck_snape_${targetCharacterId}`,
      npcId: 'npc_hp_snape',
      npcName: 'Severus Snape',
      pastLifeId,
      epistemicStatus: 'UNAWARE',
      knowledgeSource: 'NONE',
      knownSummary: 'Thầy Snape hoàn toàn không biết gì về tiền kiếp hay gia phả Nguyệt Ảnh của bạn.',
      requiredEvidenceToRecognizePresent: 'Chưa có chứng cứ hay tương tác liên quan.',
      hasRecognizedPresentCharacter: false,
      doesPastRelationAutoCarry: false,
    },
    {
      recordId: `npck_minhnhat_${targetCharacterId}`,
      npcId: 'npc_orig_minh_nhat',
      npcName: 'Trần Minh Nhật',
      pastLifeId,
      epistemicStatus: 'SPECULATION',
      knowledgeSource: 'LEGEND',
      knownSummary: 'Minh Nhật đọc truyền thuyết học viện và tò mò đặt giả thuyết về người khắc chữ trên Chuông Bạc.',
      requiredEvidenceToRecognizePresent: 'Chỉ là suy đoán cá nhân, cần bằng chứng xác thực từ nhật ký.',
      hasRecognizedPresentCharacter: false,
      doesPastRelationAutoCarry: false,
    },
  ];

  return {
    packId: 'pack_canon_moonshadow_elara',
    title: 'Dư Âm Lâm Nguyệt Dao (Thời Đại Sáng Lập & Chuông Bạc)',
    continuity,
    pastLife,
    journalEntries,
    memories,
    legacies,
    bloodline,
    unfinishedBusiness,
    npcKnowledge,
  };
}
