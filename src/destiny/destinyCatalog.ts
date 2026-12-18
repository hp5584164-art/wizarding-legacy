import type {
  ConsequenceChainPattern,
  DestinyCategory,
  FatePossibility,
  TimelineBranch,
} from '../types/destinyTimeline';

export interface DestinyPathTemplate {
  pathId: string;
  category: DestinyCategory;
  title: string;
  summary: string;
  requiredConditionsSummary: string;
  requiredMinLevel?: number;
  requiredFlags?: string[];
  opportunities: string[];
  risks: string[];
  relatedNpcIds: string[];
  relatedEventIds: string[];
}

export const DESTINY_PATH_TEMPLATES: DestinyPathTemplate[] = [
  {
    pathId: 'dest_arcane_scholar',
    category: 'ACADEMIC_DESTINY',
    title: 'Học Giả Cổ Ngữ & Thư Viện Ánh Sao',
    summary:
      'Đào sâu nghiên cứu văn tự cổ, giao thoa tri thức giữa Thư Viện Hogwarts và Học Viện Ánh Trăng Đen.',
    requiredConditionsSummary: 'Chủ động điều tra tài liệu cổ hoặc học cùng Hermione & Minh Nhật.',
    requiredMinLevel: 1,
    opportunities: [
      'Mở khóa các luận giải cổ tự tại Khu Cấm Thư Viện',
      'Được Hội Đồng Học Thuật mời tham gia giải mã di tích',
    ],
    risks: ['Có thể chạm vào những bí mật bị niêm phong của các thế hệ trước'],
    relatedNpcIds: ['npc_hp_hermione', 'npc_orig_minh_nhat', 'npc_orig_elara_voss'],
    relatedEventIds: ['hevt_founders_charter', 'hevt_chamber_secrets_echo'],
  },
  {
    pathId: 'dest_academy_professor',
    category: 'CAREER_DESTINY',
    title: 'Người Truyền Lửa & Giáo Sư Học Viện',
    summary:
      'Trở thành người giảng dạy và bảo vệ thế hệ phù thủy trẻ dưới sự dẫn dắt của Giáo sư McGonagall & Dumbledore.',
    requiredConditionsSummary: 'Giữ uy tín đạo đức cao và chia sẻ kiến thức với bạn đồng môn.',
    requiredMinLevel: 2,
    opportunities: [
      'Nhận thư giới thiệu giảng dạy hoặc trợ giảng phép thuật',
      'Ảnh hưởng lâu dài đến văn hóa các Nhà',
    ],
    risks: ['Đặt gánh nặng trách nhiệm tập thể lên trên tự do cá nhân'],
    relatedNpcIds: ['npc_hp_mcgonagall', 'npc_hp_dumbledore'],
    relatedEventIds: ['hevt_founders_charter', 'hevt_silver_bell_awakening'],
  },
  {
    pathId: 'dest_mirror_guardian',
    category: 'MAGICAL_DESTINY',
    title: 'Người Canh Giữ Hầm Gương Thời Gian',
    summary:
      'Làm chủ ma thuật phòng ngự, kiểm soát dao động cộng hưởng của Hòn Đá Phù Thủy và Chuông Bạc.',
    requiredConditionsSummary: 'Thể hiện bản lĩnh trước các thử thách kết giới cổ và bảo hộ người khác.',
    requiredMinLevel: 1,
    opportunities: ['Kiểm soát các phong ấn cổ đại', 'Bảo vệ học viện khỏi biến cố ma lực'],
    risks: ['Nguy cơ đối đầu trực diện với thế lực muốn chiếm đoạt cổ vật'],
    relatedNpcIds: ['npc_hp_harry', 'npc_hp_dumbledore', 'npc_hp_snape'],
    relatedEventIds: ['hevt_mirror_vault_sealing', 'hevt_silver_bell_awakening'],
  },
  {
    pathId: 'dest_bloodline_reconciler',
    category: 'FAMILY_DESTINY',
    title: 'Người Hóa Giải Mối Thù Gia Tộc',
    summary:
      'Đối diện với bí mật huyết thống riêng, hàn gắn khoảng cách giữa các gia tộc thuần huyết và giới Muggle.',
    requiredConditionsSummary: 'Dũng cảm đối thoại về nguồn gốc gia đình thay vì che giấu cực đoan.',
    opportunities: [
      'Mở ra liên minh mới giữa các gia đình phép thuật',
      'Tạo tiền đề di sản gia tộc cho thế hệ sau (Prompt 14)',
    ],
    risks: ['Có thể đi ngược kỳ vọng bảo thủ của một số trưởng lão trong dòng họ'],
    relatedNpcIds: ['npc_hp_draco', 'npc_orig_huyen_trang'],
    relatedEventIds: ['hevt_statute_of_secrecy'],
  },
  {
    pathId: 'dest_shadow_diplomat',
    category: 'SOCIAL_DESTINY',
    title: 'Nhà Ngoại Giao Phố Đèn Hổ Phách',
    summary:
      'Gắn kết cộng đồng phù thủy tại Thị Trấn, Quán Ba Cây Chổi và các phường hội đũa phép.',
    requiredConditionsSummary: 'Xây dựng mạng lưới tin cậy rộng rãi với cư dân và bạn bè nhiều Nhà.',
    opportunities: ['Nhận tin tức sớm từ mạng lưới thị trấn', 'Giảm căng thẳng khi khủng hoảng nổ ra'],
    risks: ['Dễ bị kẹt giữa lợi ích đối lập của nhiều phe phái'],
    relatedNpcIds: ['npc_hp_rosmerta', 'npc_hp_ollivander', 'npc_hp_cedric', 'npc_orig_ba_lan'],
    relatedEventIds: ['hevt_starfall_ward_convergence'],
  },
  {
    pathId: 'dest_unbroken_bond',
    category: 'RELATIONSHIP_DESTINY',
    title: 'Lời Thề Đồng Hành Không Phản Bội',
    summary:
      'Ưu tiên bảo vệ bằng hữu và những mối gắn kết sâu sắc vượt qua mọi biến cố lịch sử.',
    requiredConditionsSummary: 'Tích lũy hành động bảo vệ hoặc trung thực với người thân thiết.',
    opportunities: ['Nhận được sự trợ giúp vô điều kiện trong giờ phút nguy cấp'],
    risks: ['Sẵn sàng hy sinh lợi ích lớn hoặc phá lệ để cứu một người cụ thể'],
    relatedNpcIds: ['npc_hp_harry', 'npc_hp_hermione', 'npc_hp_ron', 'npc_hp_luna'],
    relatedEventIds: ['hevt_godrics_hollow_night'],
  },
  {
    pathId: 'dest_lone_seeker',
    category: 'PERSONAL_DESTINY',
    title: 'Kẻ Độc Hành Theo Đuổi Chân Lý Riêng',
    summary:
      'Từ chối đi theo lối mòn của số đông hay kỳ vọng sẵn có, tự rèn con đường phép thuật độc lập.',
    requiredConditionsSummary: 'Đưa ra những lựa chọn cá nhân đi ngược khuôn mẫu thông thường.',
    opportunities: ['Tự do hoàn toàn trước ràng buộc phe phái'],
    risks: ['Ít đồng minh hỗ trợ khi đối mặt khủng hoảng quy mô lớn'],
    relatedNpcIds: ['npc_hp_snape', 'npc_orig_kael_thorne'],
    relatedEventIds: ['hevt_nameless_vault_collapse'],
  },
  {
    pathId: 'dest_history_witness',
    category: 'HISTORICAL_DESTINY',
    title: 'Chứng Nhân Biên Niên Sử Chân Thực',
    summary:
      'Ghi lại sự thật khách quan của mọi biến cố nguyên tác và biến cố mới, không để lịch sử bị bóp méo.',
    requiredConditionsSummary: 'Khám phá và đối chiếu các sự kiện lịch sử trong Chậu Tưởng Ký.',
    opportunities: ['Truy cập các tầng hồ sơ sâu hơn của Biên Niên Sử Thế Giới'],
    risks: ['Đối mặt với sự truy xét từ những người muốn giấu quá khứ'],
    relatedNpcIds: ['npc_hp_dumbledore', 'npc_orig_minh_nhat'],
    relatedEventIds: ['hevt_godrics_hollow_night', 'hevt_dumbledore_1945_duel'],
  },
  {
    pathId: 'dest_world_architect',
    category: 'WORLD_DESTINY',
    title: 'Người Xoay Chuyển Bánh Xe Lịch Sử',
    summary:
      'Can thiệp vào những điểm nút tối quan trọng khiến dòng thời gian rẽ sang một kỷ nguyên hoàn toàn mới.',
    requiredConditionsSummary: 'Kích hoạt ít nhất một phân nhánh lịch sử cấp độ cao.',
    requiredFlags: ['mirror_memory_diverged'],
    opportunities: ['Kiến tạo tương lai chưa từng tồn tại trong nguyên tác'],
    risks: ['Hậu quả dây chuyền lan rộng tới hàng loạt sự kiện và số phận NPC'],
    relatedNpcIds: ['npc_hp_harry', 'npc_hp_dumbledore', 'npc_hp_hermione'],
    relatedEventIds: ['hevt_silver_bell_awakening', 'hevt_starfall_ward_convergence'],
  },
];

export interface FatePossibilityTemplate {
  possibilityId: string;
  title: string;
  possibleOutcome: string;
  requiredConditionsSummary: string;
  requiredFlags: string[];
  requiredMinDecisions?: number;
  requiredNpcTrust?: Array<{ npcId: string; minTrust: number }>;
  baseLikelihood: number;
  triggerConditions: string;
  consequenceChainIds: string[];
  interventionNote: string;
}

export const FATE_POSSIBILITY_TEMPLATES: FatePossibilityTemplate[] = [
  {
    possibilityId: 'fate_silver_bell_resonance',
    title: 'Cộng Hưởng Chuông Bạc & Hòn Đá Phù Thủy',
    possibleOutcome:
      'Nếu giữ được sự đồng thuận giữa Harry, Hermione và Dumbledore, Hầm Gương sẽ bước vào trạng thái cân bằng ổn định mà không cần phong ấn vĩnh viễn.',
    requiredConditionsSummary: 'Đã tham gia đối thoại Đại Sảnh và không để nghi kỵ leo thang.',
    requiredFlags: ['mirror_vault_discovered'],
    requiredMinDecisions: 1,
    baseLikelihood: 45,
    triggerConditions: 'Khi hoàn tất chương 2 của tuyến Hòn Đá Phù Thủy theo hướng bảo hộ.',
    consequenceChainIds: ['chain_mirror_ward_ripple'],
    interventionNote: 'Người chơi có thể chủ động phá vỡ thế cân bằng bằng cách trích xuất ký ức gương.',
  },
  {
    possibilityId: 'fate_chamber_early_warning',
    title: 'Bức Thư Cảnh Báo Sớm Tại Hành Lang Tầng Hai',
    possibleOutcome:
      'Giáo sư McGonagall và Hermione lập hàng rào giám sát cổ tự sớm hơn nguyên tác, giảm nguy cơ học sinh bị hóa đá đơn lẻ.',
    requiredConditionsSummary: 'Báo tin cho McGonagall hoặc thu thập manh mối Phòng Chứa.',
    requiredFlags: ['chamber_warning_issued'],
    baseLikelihood: 60,
    triggerConditions: 'Kích hoạt khi chuỗi hậu quả điều tra Phòng Chứa hoàn tất bước báo cáo.',
    consequenceChainIds: ['chain_secret_disclosure_ripple'],
    interventionNote: 'Bạn vẫn có thể tự mình hành động độc lập nếu không muốn chờ Hội Đồng.',
  },
  {
    possibilityId: 'fate_divergent_mirror_era',
    title: 'Kỷ Nguyên Nhánh Gương Phản Chiếu (Alternate Era)',
    possibleOutcome:
      'Ký ức trong Tấm Gương Cổ bị tách khỏi niêm phong, buộc thế giới rẽ sang một nhánh lịch sử mới với liên minh và hiểm họa khác hẳn năm 1991.',
    requiredConditionsSummary: 'Cờ phân nhánh mirror_memory_diverged được kích hoạt.',
    requiredFlags: ['mirror_memory_diverged'],
    baseLikelihood: 85,
    triggerConditions: 'Tự động sẵn sàng khi phát hiện Historical Divergence cấp 3 trở lên.',
    consequenceChainIds: ['chain_divergent_mirror_era'],
    interventionNote: 'Chỉ kích hoạt nhánh timeline mới khi người chơi xác nhận hoặc khởi tạo nhánh.',
  },
];

export interface ConsequenceChainBlueprint {
  chainId: string;
  title: string;
  pattern: ConsequenceChainPattern;
  triggerStorylineIds: string[];
  nodes: Array<{
    nodeId: string;
    parentConsequenceId: string | null;
    childConsequenceIds: string[];
    executionOrder: number;
    targetScope: 'PERSONAL_STORY' | 'WORLD_STORY' | 'FAMILY_SCOPE' | 'ORGANIZATION_SCOPE';
    triggerConditionSummary: string;
    requiredFlags?: string[];
    requiredMinDelayMinutes?: number;
    requiredParentNodeIds?: string[];
    description: string;
    npcMemoryHook?: {
      npcId: string;
      memorySummary: string;
      importance: 'important' | 'core';
    };
    relationshipShift?: {
      npcId: string;
      trustDelta?: number;
      affectionDelta?: number;
      respectDelta?: number;
      tensionDelta?: number;
    };
    factionOrFamilyImpact?: {
      entityId: string;
      entityName: string;
      impactSummary: string;
    };
    setFlags?: Array<{ key: string; value: string | number | boolean }>;
    unlockStorylineId?: string;
  }>;
}

export const CONSEQUENCE_CHAIN_BLUEPRINTS: ConsequenceChainBlueprint[] = [
  {
    chainId: 'chain_secret_disclosure_ripple',
    title: 'Dây Chuyền Tiết Lộ Bí Mật & Phản Ứng Tổ Chức',
    pattern: 'SEQUENTIAL',
    triggerStorylineIds: ['stl_hp_chamber_echoes', 'stl_personal_'],
    nodes: [
      {
        nodeId: 'node_sec_1_npc_hears',
        parentConsequenceId: null,
        childConsequenceIds: ['node_sec_2_family_tension'],
        executionOrder: 1,
        targetScope: 'PERSONAL_STORY',
        triggerConditionSummary: 'Ngay sau khi thông tin được chia sẻ cho người chứng kiến đáng tin cậy.',
        description: 'Hermione và Minh Nhật ghi nhận manh mối cổ tự vào hồ sơ riêng và giữ cảnh giác cao độ.',
        npcMemoryHook: {
          npcId: 'npc_hp_hermione',
          memorySummary: 'Nhớ rõ người chơi đã tin tưởng chia sẻ manh mối cổ ngữ quan trọng sớm hơn dự kiến.',
          importance: 'core',
        },
        relationshipShift: {
          npcId: 'npc_hp_hermione',
          trustDelta: 5,
          respectDelta: 3,
        },
        setFlags: [{ key: 'chain_secret_step1_done', value: true }],
      },
      {
        nodeId: 'node_sec_2_family_tension',
        parentConsequenceId: 'node_sec_1_npc_hears',
        childConsequenceIds: ['node_sec_3_org_inquiry'],
        executionOrder: 2,
        targetScope: 'FAMILY_SCOPE',
        triggerConditionSummary: 'Sau tối thiểu 60 phút thời gian thế giới từ bước 1.',
        requiredMinDelayMinutes: 60,
        description:
          'Tin đồn về dấu vết cổ ngữ lan tới các gia tộc bảo thủ, khiến quan hệ giữa những gia đình liên quan trở nên căng thẳng.',
        factionOrFamilyImpact: {
          entityId: 'fam_malfoy_and_allies',
          entityName: 'Các Gia Tộc Thuần Huyết & Hội Đồng',
          impactSummary: 'Tăng cường dò xét nguồn tin điều tra trong Học Viện.',
        },
        setFlags: [{ key: 'chain_family_tension_active', value: true }],
      },
      {
        nodeId: 'node_sec_3_org_inquiry',
        parentConsequenceId: 'node_sec_2_family_tension',
        childConsequenceIds: [],
        executionOrder: 3,
        targetScope: 'ORGANIZATION_SCOPE',
        triggerConditionSummary: 'Khi căng thẳng gia tộc đã hình thành và có thêm 120 phút diễn biến.',
        requiredMinDelayMinutes: 120,
        requiredFlags: ['chain_family_tension_active'],
        description:
          'Hội Đồng Học Viện mở cuộc thẩm tra kín tại Hành Lang Đông và kích hoạt tuyến điều tra nâng cao.',
        npcMemoryHook: {
          npcId: 'npc_hp_mcgonagall',
          memorySummary: 'Ghi nhớ vai trò mở đầu chuỗi điều tra giúp Hội Đồng hành động kịp thời.',
          importance: 'core',
        },
        factionOrFamilyImpact: {
          entityId: 'lore_org_academy_council',
          entityName: 'Hội Đồng Học Viện Ánh Trăng Đen',
          impactSummary: 'Chính thức lập hồ sơ theo dõi Cổ Ngữ Hành Lang.',
        },
        setFlags: [{ key: 'academy_council_inquiry_opened', value: true }],
      },
    ],
  },
  {
    chainId: 'chain_mirror_ward_ripple',
    title: 'Chuỗi Hệ Quả Đa Nhánh Hầm Gương Thời Gian',
    pattern: 'PARALLEL',
    triggerStorylineIds: ['stl_hp_philosopher_mirror'],
    nodes: [
      {
        nodeId: 'node_mir_parallel_a_harry',
        parentConsequenceId: null,
        childConsequenceIds: ['node_mir_converge_verdict'],
        executionOrder: 1,
        targetScope: 'PERSONAL_STORY',
        triggerConditionSummary: 'Nhánh song song A: Tác động trực tiếp lên nhận thức của Harry.',
        description: 'Harry Potter khắc sâu bài học về ranh giới giữa ước vọng trong gương và thực tại.',
        npcMemoryHook: {
          npcId: 'npc_hp_harry',
          memorySummary: 'Nhớ rõ cuộc đồng hành bên Tấm Gương Cổ và sự bình tĩnh của bạn.',
          importance: 'core',
        },
        relationshipShift: { npcId: 'npc_hp_harry', trustDelta: 6, affectionDelta: 4 },
      },
      {
        nodeId: 'node_mir_parallel_b_snape',
        parentConsequenceId: null,
        childConsequenceIds: ['node_mir_converge_verdict'],
        executionOrder: 1,
        targetScope: 'ORGANIZATION_SCOPE',
        triggerConditionSummary: 'Nhánh song song B: Đánh giá thầm lặng từ Giáo sư Snape.',
        description: 'Snape ghi nhận mức độ kiểm soát phép thuật của bạn vào sổ theo dõi nội bộ.',
        npcMemoryHook: {
          npcId: 'npc_hp_snape',
          memorySummary: 'Nhớ cách bạn xử lý bùa chú trước Khu Cấm mà không gây rối loạn.',
          importance: 'important',
        },
        relationshipShift: { npcId: 'npc_hp_snape', respectDelta: 4 },
      },
      {
        nodeId: 'node_mir_converge_verdict',
        parentConsequenceId: 'node_mir_parallel_a_harry',
        childConsequenceIds: [],
        executionOrder: 2,
        targetScope: 'WORLD_STORY',
        triggerConditionSummary: 'Chuỗi hội tụ (Converging): Kích hoạt khi cả hai nhánh Harry và Snape đã hoàn tất.',
        requiredParentNodeIds: ['node_mir_parallel_a_harry', 'node_mir_parallel_b_snape'],
        description:
          'Sự đồng thuận ngầm giữa Harry và đội ngũ giáo sư củng cố lá chắn quanh Phòng Gương Cổ.',
        setFlags: [{ key: 'mirror_converging_shield_formed', value: true }],
      },
    ],
  },
  {
    chainId: 'chain_divergent_mirror_era',
    title: 'Hệ Quả Dài Hạn Rẽ Nhánh Lịch Sử Gương Cổ',
    pattern: 'CONDITIONAL',
    triggerStorylineIds: ['stl_hp_philosopher_mirror'],
    nodes: [
      {
        nodeId: 'node_div_1_echo',
        parentConsequenceId: null,
        childConsequenceIds: ['node_div_2_shift'],
        executionOrder: 1,
        targetScope: 'WORLD_STORY',
        triggerConditionSummary: 'Chỉ kích hoạt khi cờ mirror_memory_diverged = true.',
        requiredFlags: ['mirror_memory_diverged'],
        description: 'Ký ức bị tách rời khỏi Tấm Gương làm rung chuyển kết giới Chuông Bạc.',
        setFlags: [{ key: 'timeline_divergence_shockwave', value: true }],
      },
      {
        nodeId: 'node_div_2_shift',
        parentConsequenceId: 'node_div_1_echo',
        childConsequenceIds: [],
        executionOrder: 2,
        targetScope: 'WORLD_STORY',
        triggerConditionSummary: 'Sau 90 phút thời gian thế giới kể từ đợt rung chuyển đầu tiên.',
        requiredMinDelayMinutes: 90,
        requiredFlags: ['timeline_divergence_shockwave'],
        description:
          'Dư chấn thời gian làm đổi hướng nghiên cứu tại Khu Cấm và Tháp Chuông Bạc, mở đường hình thành Alternate Timeline.',
        npcMemoryHook: {
          npcId: 'npc_hp_dumbledore',
          memorySummary: 'Nhận ra dòng lịch sử đã rẽ khỏi quỹ đạo nguyên tác sau biến cố Hầm Gương.',
          importance: 'core',
        },
        setFlags: [{ key: 'alternate_era_threshold_reached', value: true }],
      },
    ],
  },
];

/**
 * Đồ thị phụ thuộc sự kiện lịch sử phục vụ World History Recalculation (§8.4 & §XV):
 * Thay đổi một sự kiện chỉ đánh dấu và tính toán lại các sự kiện phụ thuộc trực tiếp/gián tiếp,
 * không bao giờ tái tính toán toàn bộ cơ sở dữ liệu thế giới.
 */
export const HISTORICAL_DEPENDENCY_GRAPH: Record<string, string[]> = {
  hevt_godrics_hollow_night: ['hevt_silver_bell_awakening', 'hevt_chamber_secrets_echo'],
  hevt_silver_bell_awakening: ['hevt_chamber_secrets_echo', 'hevt_starfall_ward_convergence'],
  hevt_chamber_secrets_echo: ['hevt_starfall_ward_convergence'],
  hevt_mirror_vault_sealing: ['hevt_silver_bell_awakening'],
  hevt_founders_charter: ['hevt_mirror_vault_sealing', 'hevt_chamber_secrets_echo'],
};

/**
 * Tạo Timeline gốc mặc định chuẩn của WIZARDING LEGACY (bất biến).
 */
export function createRootCanonTimelineTemplate(ownerPlayerId: string, nowIso: string): TimelineBranch {
  return {
    timelineId: 'tl_root_canon_1991',
    parentTimelineId: null,
    rootTimelineId: 'tl_root_canon_1991',
    timelineName: 'Dòng Thời Gian Gốc · Kỷ Nguyên 1248 / 1991',
    timelineDescription:
      'Mạch lịch sử tham chiếu gốc kết nối thế giới Harry Potter nguyên tác và Học Viện Ánh Trăng Đen.',
    originEventId: 'hevt_founders_charter',
    originDecisionId: 'root_origin',
    divergencePointSummary: 'Mốc khởi nguyên — chưa có phân nhánh thay đổi lịch sử.',
    divergenceLevel: 0,
    currentWorldStateRef: 'world_state_root_canon',
    status: 'ACTIVE',
    compatibilityMode: 'CANON_COMPATIBLE',
    ownershipScope: 'WORLD',
    ownerPlayerId,
    participantPlayerIds: [ownerPlayerId],
    inheritedFromParentAtMinutes: 0,
    overrides: {
      historicalOutcomesByEventId: {},
      characterStatusOverrides: {},
      npcTimelineMemoriesByNpcId: {},
      relationshipOverridesByPair: {},
      locationOverridesById: {},
      organizationOverridesById: {},
      artifactOverridesById: {},
      storyFlagsByKey: {},
      questStateNotesById: {},
    },
    deltas: [],
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
