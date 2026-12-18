import {
  STORY_EVENT_SCHEMA_VERSION,
  type QuestTemplate,
  type StoryArcSummary,
  type StoryEventTemplate,
} from '../types/storyEvent';

export const STORY_ARCS_CATALOG: StoryArcSummary[] = [
  {
    arcId: 'arc_silver_bell_main',
    title: 'Tiếng Chuông Bạc & Bí Mật Hầm Gương',
    description:
      'Những rung chấn kỳ lạ quanh Tháp Chuông Bạc và Phòng Lưu Trữ Niêm Phong kéo theo sự vào cuộc của Giáo sư Dumbledore, Thầy Snape, Hermione và Minh Nhật.',
    discoveredNodes: [],
    unlockedEnding: null,
    status: 'unstarted',
  },
  {
    arcId: 'arc_academy_duel_rival',
    title: 'Khúc Mắc Sân Tập & Danh Dự Nhà',
    description:
      'Cuộc đối đầu âm ỉ giữa Harry Potter, Draco Malfoy và các học viên tại Sân Tập Đũa Phép — nơi thái độ của bạn quyết định hòa giải hay rạn nứt sâu sắc.',
    discoveredNodes: [],
    unlockedEnding: null,
    status: 'unstarted',
  },
  {
    arcId: 'arc_forest_creature_npc',
    title: 'Sinh Vật Lạc Lối Bìa Rừng Cổ Thụ',
    description:
      'Bác Hagrid, Luna Lovegood và Trần Huyền Trang phát hiện dấu vết bất thường nơi Bìa Rừng. Nếu bạn bỏ lỡ, họ vẫn phải tự xoay xở.',
    discoveredNodes: [],
    unlockedEnding: null,
    status: 'unstarted',
  },
  {
    arcId: 'arc_amber_town_personal',
    title: 'Bức Thư Từ Phố Đèn Hổ Phách',
    description:
      'Một phong thư niêm phong sáp cổ xuất hiện tại Quán Ăn Lò Sưởi Ấm liên kết Cụ Ollivander, Bà Rosmerta, Bà Lan Hương và Kaelen Thorne.',
    discoveredNodes: [],
    unlockedEnding: null,
    status: 'unstarted',
  },
  {
    arcId: 'arc_community_starfall_world',
    title: 'Đêm Mưa Sao Ma Thuật & Kết Giới Chung',
    description:
      'Biến cố thiên văn ảnh hưởng toàn vùng học viện và thị trấn, đòi hỏi đóng góp tập thể của nhiều phù thủy trong thế giới chung.',
    discoveredNodes: [],
    unlockedEnding: null,
    status: 'unstarted',
  },
];

export const QUEST_CATALOG: QuestTemplate[] = [
  {
    questId: 'quest_main_silver_bell',
    category: 'main',
    title: 'Giải Mã Tiếng Chuông Bạc Thất Truyền',
    description:
      'Tiếng chuông ngân lúc nửa đêm tại Học Viện Ánh Trăng Đen là manh mối dẫn tới Hầm Gương Thời Gian. Bạn có thể phối hợp cùng giáo viên, tự điều tra với bạn bè hoặc giữ bí mật cho riêng mình.',
    giverNpcId: 'npc_hp_dumbledore',
    unlockCondition: {
      kind: 'or',
      conditions: [
        { kind: 'event_state_in', eventId: 'evt_main_bell_echo', states: ['AVAILABLE', 'ACTIVE', 'COMPLETED'] },
        { kind: 'player_flag_equals', flag: 'heard_silver_bell', value: true },
      ],
    },
    autoActivateOnUnlock: true,
    objectives: [
      {
        objectiveId: 'obj_investigate_archive',
        description: 'Kiểm tra dấu vết rune quanh Thư Viện / Phòng Lưu Trữ hoặc trao đổi với Hermione & Minh Nhật',
        alternativeGroup: 'clue_step',
      },
      {
        objectiveId: 'obj_report_or_conceal',
        description: 'Đưa ra lựa chọn quyết định hướng đi trước Thầy Dumbledore hoặc Thầy Snape',
      },
    ],
    deadlineDurationGameMinutes: null,
    rewardSummary: '+XP Bùa chú, Danh tiếng học viện và mở khóa kết cục nhánh Hầm Gương',
    failureConsequenceSummary: 'Hầm Gương bị phong tỏa tạm thời; Giáo sư giảm tin cậy.',
    relatedEventIds: ['evt_main_bell_echo', 'evt_main_archive_breakin', 'evt_main_mirror_verdict'],
    relatedArcId: 'arc_silver_bell_main',
  },
  {
    questId: 'quest_side_duel_diplomacy',
    category: 'side',
    title: 'Căng Thẳng Tại Sân Tập Đũa Phép',
    description:
      'Draco Malfoy và Harry Potter tranh cãi gay gắt trước buổi thực hành phép thuật. Có nhiều cách giải quyết: bảo vệ công bằng, đối đầu trực diện, hòa giải hoặc nói dối che chắn cho một phía.',
    giverNpcId: 'npc_hp_mcgonagall',
    unlockCondition: {
      kind: 'event_state_in',
      eventId: 'evt_academy_yard_dispute',
      states: ['AVAILABLE', 'ACTIVE', 'COMPLETED'],
    },
    autoActivateOnUnlock: true,
    objectives: [
      {
        objectiveId: 'obj_resolve_yard_dispute',
        description: 'Giải quyết vụ va chạm tại Sân Tập theo cách bạn chọn (đối đầu, thỏa hiệp hoặc che giấu)',
        alternativeGroup: 'dispute_resolution',
      },
      {
        objectiveId: 'obj_mediate_with_cedric',
        description: 'Hoặc nhờ Cedric Diggory làm trung gian hòa giải trước buổi kiểm tra',
        optional: true,
        alternativeGroup: 'dispute_resolution',
      },
    ],
    deadlineDurationGameMinutes: 4320,
    rewardSummary: '+XP Phòng vệ & thay đổi quan hệ thực tế với Harry, Draco và Cô McGonagall',
    failureConsequenceSummary: 'Danh tiếng nhà giảm sút và tin đồn bất lợi lan trong học viện.',
    relatedEventIds: ['evt_academy_yard_dispute', 'evt_social_rumor_aftermath'],
    relatedArcId: 'arc_academy_duel_rival',
  },
  {
    questId: 'quest_npc_hagrid_forest',
    category: 'npc',
    title: 'Đêm Tuần Tra Bìa Rừng Cùng Bác Hagrid',
    description:
      'Một sinh vật huyền bí non bị kẹt trong sương mù ở Bìa Rừng Cổ Thụ. Bác Hagrid gửi lời nhờ giúp đỡ gấp trong vòng 1 ngày game.',
    giverNpcId: 'npc_hp_hagrid',
    unlockCondition: {
      kind: 'event_state_in',
      eventId: 'evt_npc_hagrid_invitation',
      states: ['AVAILABLE', 'ACTIVE', 'COMPLETED'],
    },
    autoActivateOnUnlock: true,
    objectives: [
      {
        objectiveId: 'obj_assist_hagrid_rescue',
        description: 'Trực tiếp tới Bìa Rừng giải cứu sinh vật cùng Bác Hagrid và Luna',
      },
    ],
    deadlineDurationGameMinutes: 1440,
    rewardSummary: '+Thiện cảm & Biết ơn từ Hagrid/Luna, nhận vật phẩm "Lông Vũ Ánh Bạc"',
    failureConsequenceSummary:
      'Nếu bỏ lỡ, Hagrid và Huyền Trang vẫn tự vào rừng xử lý; kết quả tùy thuộc hoàn cảnh và để lại ký ức thật.',
    relatedEventIds: ['evt_npc_hagrid_invitation', 'evt_npc_hagrid_aftermath'],
    relatedArcId: 'arc_forest_creature_npc',
  },
  {
    questId: 'quest_personal_amber_letter',
    category: 'personal',
    title: 'Bức Thư Sáp Cổ Ở Quán Ăn Lò Sưởi Ấm',
    description:
      'Bà Rosmerta giữ giúp bạn một phong thư nhắc tới dấu ấn phép thuật thời thơ ấu. Cụ Ollivander và Bà Lan Hương có thể đọc được lớp mực ẩn trên phong bì.',
    giverNpcId: 'npc_hp_rosmerta',
    unlockCondition: {
      kind: 'event_state_in',
      eventId: 'evt_personal_amber_letter',
      states: ['AVAILABLE', 'ACTIVE', 'COMPLETED'],
    },
    autoActivateOnUnlock: true,
    objectives: [
      {
        objectiveId: 'obj_read_seal',
        description: 'Giải mã phong thư tại Phố Đèn Hổ Phách hoặc nhờ Cụ Ollivander kiểm tra lõi chữ',
      },
    ],
    deadlineDurationGameMinutes: null,
    rewardSummary: '+Chỉ số Ý chí/Quan sát và mở khóa hướng phát triển bản thân',
    failureConsequenceSummary: 'Bí mật gia tộc tiếp tục bị chôn giấu.',
    relatedEventIds: ['evt_personal_amber_letter'],
    relatedArcId: 'arc_amber_town_personal',
  },
  {
    questId: 'quest_relationship_hermione_trust',
    category: 'relationship',
    title: 'Giao Ước Thư Tịch Với Hermione',
    description:
      'Khi độ tin cậy với Hermione đạt ngưỡng thân thiết, cô ấy ngỏ ý mời bạn cùng kiểm chứng một ghi chép bị thiếu trong Phòng Lưu Trữ Niêm Phong.',
    giverNpcId: 'npc_hp_hermione',
    unlockCondition: {
      kind: 'relationship_metric',
      npcId: 'npc_hp_hermione',
      metric: 'trust',
      comparator: 'gte',
      value: 20,
    },
    autoActivateOnUnlock: true,
    objectives: [
      {
        objectiveId: 'obj_hermione_cipher',
        description: 'Hỗ trợ Hermione hoặc chọn giữ bí mật giữa hai người',
      },
    ],
    deadlineDurationGameMinutes: null,
    rewardSummary: '+Tin cậy & Thân mật sâu sắc với Hermione, mở quyền vào Khu Lưu Trữ',
    failureConsequenceSummary: 'Hermione thất vọng nếu bạn bội tín hoặc dùng thông tin sai mục đích.',
    relatedEventIds: ['evt_rel_hermione_cipher'],
    relatedArcId: 'arc_silver_bell_main',
  },
  {
    questId: 'quest_exploration_mirror_vault',
    category: 'exploration',
    title: 'Dấu Vết Đỉnh Chuông Bạc & Hầm Gương',
    description:
      'Lần theo dấu vết ma lực cổ tại Hành Lang Đông và Tháp Tinh Văn để mở lối vào khu vực ẩn.',
    giverNpcId: 'npc_orig_elara_voss',
    unlockCondition: {
      kind: 'or',
      conditions: [
        { kind: 'player_flag_equals', flag: 'clue_bell_shard', value: true },
        { kind: 'event_state_in', eventId: 'evt_explore_bell_clue', states: ['AVAILABLE', 'ACTIVE', 'COMPLETED'] },
      ],
    },
    autoActivateOnUnlock: true,
    objectives: [
      {
        objectiveId: 'obj_decode_spires',
        description: 'Khám phá manh mối Đỉnh Chuông Bạc bằng Quan sát hoặc Bùa chú',
      },
    ],
    deadlineDurationGameMinutes: null,
    rewardSummary: 'Mở khóa địa điểm ẩn Đỉnh Chuông Bạc Thất Truyền trên Bản đồ Thế giới',
    failureConsequenceSummary: 'Lối đi tiếp tục ẩn dưới sương mù.',
    relatedEventIds: ['evt_explore_bell_clue'],
    relatedArcId: 'arc_silver_bell_main',
  },
  {
    questId: 'quest_community_starfall_ward',
    category: 'community_event',
    title: 'Gia Cố Kết Giới Đêm Mưa Sao Ma Thuật',
    description:
      'Sự kiện thế giới chung: Các phù thủy cùng đóng góp ma lực và thảo dược để ổn định kết giới quanh Quảng Trường Đồng Hồ Đá trong mùa Thu/Đông.',
    giverNpcId: 'npc_hp_dumbledore',
    unlockCondition: {
      kind: 'event_state_in',
      eventId: 'evt_world_community_starfall',
      states: ['AVAILABLE', 'ACTIVE', 'COMPLETED'],
    },
    autoActivateOnUnlock: true,
    objectives: [
      {
        objectiveId: 'obj_contribute_ward',
        description: 'Đóng góp điểm kết giới vào sự kiện cộng đồng chung',
      },
    ],
    deadlineDurationGameMinutes: 7200,
    rewardSummary: 'Ổn định trạng thái địa điểm chung & ghi danh vào lịch sử thế giới',
    failureConsequenceSummary: 'Quảng trường xuất hiện nhiễu loạn ma lực tạm thời.',
    relatedEventIds: ['evt_world_community_starfall'],
    relatedArcId: 'arc_community_starfall_world',
  },
];

export const STORY_EVENT_CATALOG: StoryEventTemplate[] = [
  // ========================================================================
  // 1. MAIN ARC — BÍ MẬT CHUÔNG BẠC & HẦM GƯƠNG (Personal / Academy / Exploration)
  // ========================================================================
  {
    eventId: 'evt_main_bell_echo',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_silver_bell_main',
    eventType: 'campus_incident',
    category: 'academy',
    title: 'Tiếng Chuông Bạc Ngân Giữa Đại Sảnh',
    description:
      'Một hồi chuông thanh lạnh vang lên dù Tháp Chuông đã tắt tiếng hàng thập kỷ. Giáo sư Dumbledore trầm ngâm quan sát, trong khi Hermione và Minh Nhật chú ý tới bụi ánh bạc đọng trên khung cửa sổ.',
    participants: ['npc_hp_dumbledore', 'npc_hp_hermione', 'npc_orig_minh_nhat', 'npc_hp_snape'],
    locationId: 'loc_acad_great_hall',
    priority: 95,
    triggerCondition: {
      kind: 'min_game_minutes',
      minGameMinutes: 0,
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: 2880, // 2 ngày game: có thể bỏ lỡ nếu không xử lý!
    onExpiredOutcome: {
      summary:
        'Bạn không kịp có mặt khi hồi chuông vang lên. Giáo sư Dumbledore và Thầy Snape đã tạm phong tỏa tầng tháp, mở ra hướng điều tra kín về sau.',
      autonomousNpcActionSummary:
        'Hermione và Minh Nhật tự ghi chép lại dao động rune dù thiếu sự hỗ trợ của bạn.',
      consequences: [
        {
          consequenceId: 'cons_bell_missed_flag',
          horizon: 'short_term',
          publicDescription: 'Bỏ lỡ hiện trường đầu tiên của Tiếng Chuông Bạc; giáo viên tạm phong tỏa khu vực.',
          verifiableCause: 'Sự kiện evt_main_bell_echo hết hạn khi quá thời hạn 48 giờ game.',
          setPlayerFlags: { missed_initial_bell: true },
          setWorldFlags: { bell_tower_sealed_early: true },
          unlockQuestIds: ['quest_main_silver_bell'],
        },
      ],
      unlockAlternativeEventId: 'evt_main_archive_breakin',
    },
    relatedQuestIds: ['quest_main_silver_bell'],
    relatedNpcIds: ['npc_hp_dumbledore', 'npc_hp_hermione', 'npc_orig_minh_nhat', 'npc_hp_snape'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_bell_report_dumbledore',
        label: 'Báo cáo trung thực mảnh bụi bạc cho Giáo sư Dumbledore',
        category: 'truth',
        summaryHint: 'Hợp tác minh bạch với ban giám hiệu; tăng tin cậy của Dumbledore và mở khóa tuyến điều tra chính thức.',
        nextEventState: 'COMPLETED',
        nextNodeEventId: 'evt_main_archive_breakin',
        consequences: [
          {
            consequenceId: 'cons_bell_truth_imm',
            horizon: 'immediate',
            publicDescription: 'Giáo sư Dumbledore cảm ơn sự trung thực của bạn và giao thẻ nghiên cứu sơ cấp.',
            verifiableCause: 'Người chơi chọn báo cáo sự thật tại evt_main_bell_echo.',
            reputationDelta: 8,
            progressionXp: {
              skillId: 'charms_lumen_thread',
              amount: 35,
              reason: 'Phân tích ánh bạc cùng Giáo sư Dumbledore',
            },
            grantItems: ['item_dumbledore_pass'],
            setPlayerFlags: { heard_silver_bell: true, bell_stance: 'transparent' },
            setWorldFlags: { academy_investigation_official: true },
            advanceQuestObjective: {
              questId: 'quest_main_silver_bell',
              objectiveId: 'obj_investigate_archive',
            },
            unlockQuestIds: ['quest_main_silver_bell'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_dumbledore',
                requiresWitnessOrTell: true,
                deltas: { trust: 14, respect: 10, affection: 6 },
                memorySummary: 'Báo cáo ngay dấu tích Tiếng Chuông Bạc tại Đại Sảnh một cách trung thực.',
                emotionAfter: 'Vui vẻ',
              },
              {
                npcId: 'npc_hp_hermione',
                requiresWitnessOrTell: true,
                deltas: { trust: 6, respect: 5 },
                memorySummary: 'Chứng kiến người chơi chọn chia sẻ thông tin với Thầy Dumbledore.',
                emotionAfter: 'Tò mò',
              },
            ],
          },
          {
            consequenceId: 'cons_bell_truth_hidden_snape',
            horizon: 'hidden',
            delayGameMinutes: 360,
            hiddenUntilManifested: true,
            publicDescription:
              'Thầy Snape âm thầm để mắt tới bạn vì cuộc điều tra công khai đã làm xáo trộn lớp phòng hộ cũ.',
            verifiableCause:
              'Vì chọn báo cáo công khai trước toàn Đại Sảnh (choice_bell_report_dumbledore), Thầy Snape điều chỉnh tuần tra sau 6 giờ.',
            setPlayerFlags: { snape_noticed_official_investigation: true },
            relationshipEffects: [
              {
                npcId: 'npc_hp_snape',
                requiresWitnessOrTell: true,
                deltas: { tension: 10, familiarity: 6 },
                memorySummary: 'Ghi nhận việc học viên công khai vụ Tiếng Chuông Bạc trước Đại Sảnh.',
                emotionAfter: 'Lo lắng',
              },
            ],
          },
        ],
      },
      {
        choiceId: 'choice_bell_quiet_with_hermione',
        label: 'Giữ im lặng trước đám đông, bí mật thu thập mảnh bụi bạc cùng Hermione & Minh Nhật',
        category: 'silent',
        summaryHint: 'Tạo liên kết sâu với nhóm bạn nhưng có thể khiến giáo viên nghi ngờ về sau.',
        nextEventState: 'COMPLETED',
        nextNodeEventId: 'evt_main_archive_breakin',
        consequences: [
          {
            consequenceId: 'cons_bell_silent_imm',
            horizon: 'immediate',
            publicDescription: 'Bạn lén thu mẫu bụi bạc vào lọ nhỏ và trao đổi kín với Hermione cùng Minh Nhật.',
            verifiableCause: 'Người chơi chọn giữ kín và tự điều tra cùng Hermione & Minh Nhật.',
            grantItems: ['item_silver_dust_vial'],
            setPlayerFlags: {
              heard_silver_bell: true,
              clue_bell_shard: true,
              bell_stance: 'secret_circle',
            },
            setWorldFlags: { secret_student_investigation: true },
            advanceQuestObjective: {
              questId: 'quest_main_silver_bell',
              objectiveId: 'obj_investigate_archive',
            },
            unlockQuestIds: ['quest_main_silver_bell', 'quest_exploration_mirror_vault'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_hermione',
                requiresWitnessOrTell: true,
                deltas: { trust: 14, affection: 8, familiarity: 10 },
                memorySummary: 'Cùng bí mật giữ lại mẫu bụi Chuông Bạc để tự phân tích.',
                emotionAfter: 'Tò mò',
              },
              {
                npcId: 'npc_orig_minh_nhat',
                requiresWitnessOrTell: true,
                deltas: { trust: 12, respect: 8, familiarity: 8 },
                memorySummary: 'Tin tưởng chia sẻ dấu vết rune bạc tại Đại Sảnh.',
                emotionAfter: 'Hào hứng',
              },
            ],
          },
          {
            consequenceId: 'cons_bell_silent_longterm',
            horizon: 'long_term',
            delayGameMinutes: 720,
            publicDescription:
              'Tin đồn về nhóm học viên tự ý giữ mẫu vật cấm bắt đầu rỉ tai tới tai Giáo sư Snape.',
            verifiableCause:
              'Hệ quả dài hạn (sau 12 giờ game) từ việc giấu mẫu vật bụi bạc không báo cáo.',
            rumorForSpecificNpcs: {
              targetNpcIds: ['npc_hp_snape'],
              summary: 'Nghe phong thanh có học viên giấu mẫu bụi ánh bạc từ Đỉnh Chuông Bạc.',
              trustBias: -8,
              affectionBias: -4,
              verified: false,
            },
            setPlayerFlags: { snape_suspects_concealment: true },
          },
        ],
      },
      {
        choiceId: 'choice_bell_wait_ignore',
        label: 'Làm ngơ và tiếp tục ăn tối như chưa có chuyện gì xảy ra',
        category: 'wait_ignore',
        summaryHint: 'Không can dự ngay; thế giới vẫn chuyển động và bạn sẽ đi theo nhánh ngoài cuộc.',
        nextEventState: 'COMPLETED',
        nextNodeEventId: 'evt_main_archive_breakin',
        consequences: [
          {
            consequenceId: 'cons_bell_ignore_imm',
            horizon: 'immediate',
            publicDescription: 'Bạn giữ khoảng cách an toàn khỏi rắc rối trong Đại Sảnh.',
            verifiableCause: 'Người chơi chủ động bỏ qua hồi chuông ban đầu.',
            setPlayerFlags: { heard_silver_bell: true, bell_stance: 'bystander' },
            unlockQuestIds: ['quest_main_silver_bell'],
          },
        ],
      },
    ],
  },

  {
    eventId: 'evt_main_archive_breakin',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_silver_bell_main',
    eventType: 'secret_discovery',
    category: 'exploration',
    title: 'Dấu Niêm Phong Rạn Nứt Trước Phòng Lưu Trữ',
    description:
      'Tại Phòng Lưu Trữ Niêm Phong, một cánh cửa đá có vết trầy mới. Dựa vào cách bạn hành động trước đó, hoặc Thẻ của Dumbledore hoặc lọ bụi bạc sẽ mở ra góc tiếp cận khác hẳn.',
    participants: ['npc_hp_snape', 'npc_hp_hermione', 'npc_orig_minh_nhat'],
    locationId: 'loc_acad_library',
    priority: 90,
    triggerCondition: {
      kind: 'or',
      conditions: [
        { kind: 'event_state_in', eventId: 'evt_main_bell_echo', states: ['COMPLETED', 'EXPIRED'] },
        { kind: 'player_flag_equals', flag: 'bell_tower_sealed_early', value: true },
      ],
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: null,
    relatedQuestIds: ['quest_main_silver_bell'],
    relatedNpcIds: ['npc_hp_snape', 'npc_hp_hermione', 'npc_orig_minh_nhat'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_archive_use_pass',
        label: 'Xuất trình Thẻ Nghiên Cứu của Dumbledore để vào kiểm tra chính thức',
        category: 'accept',
        summaryHint: 'Yêu cầu có Thẻ Nghiên Cứu (từ việc báo cáo trung thực).',
        visibilityCondition: { kind: 'has_item', itemId: 'item_dumbledore_pass' },
        executionCondition: { kind: 'has_item', itemId: 'item_dumbledore_pass' },
        executionBlockedReason: 'Cần có Thẻ Nghiên Cứu của Giáo sư Dumbledore.',
        requiredItemId: 'item_dumbledore_pass',
        nextEventState: 'COMPLETED',
        nextNodeEventId: 'evt_main_mirror_verdict',
        consequences: [
          {
            consequenceId: 'cons_archive_official',
            horizon: 'immediate',
            publicDescription: 'Bạn mở khóa cánh cửa đá hợp lệ và tìm thấy Bản Đồ Hầm Gương Cổ.',
            verifiableCause: 'Sử dụng Thẻ Nghiên Cứu do Dumbledore cấp.',
            grantItems: ['item_mirror_map'],
            unlockLocationIds: ['loc_sec_mirror_vault'],
            setPlayerFlags: { archive_path: 'official', found_mirror_vault_clue: true },
            progressionXp: {
              skillId: 'charms_lumen_thread',
              amount: 45,
              reason: 'Soi sáng mật thư trong Phòng Lưu Trữ Niêm Phong',
            },
          },
        ],
      },
      {
        choiceId: 'choice_archive_sneak_with_vial',
        label: 'Dùng Lọ Bụi Bạc giải lớp khóa ảo ảnh cùng Hermione',
        category: 'help',
        summaryHint: 'Yêu cầu có Lọ Bụi Bạc; mở lối đi bí mật nhưng để lại dấu vết.',
        visibilityCondition: { kind: 'has_item', itemId: 'item_silver_dust_vial' },
        executionCondition: { kind: 'has_item', itemId: 'item_silver_dust_vial' },
        executionBlockedReason: 'Cần có Lọ Bụi Bạc thu thập từ Đại Sảnh.',
        requiredItemId: 'item_silver_dust_vial',
        nextEventState: 'COMPLETED',
        nextNodeEventId: 'evt_main_mirror_verdict',
        consequences: [
          {
            consequenceId: 'cons_archive_sneak',
            horizon: 'immediate',
            publicDescription: 'Bụi bạc cộng hưởng mở lối vào Hầm Gương Thời Gian trước khi Thầy Snape tuần tra qua.',
            verifiableCause: 'Dùng Lọ Bụi Bạc kích hoạt cơ chế cửa đá.',
            consumeItems: ['item_silver_dust_vial'],
            grantItems: ['item_mirror_map'],
            unlockLocationIds: ['loc_sec_mirror_vault'],
            setPlayerFlags: { archive_path: 'covert', found_mirror_vault_clue: true },
            relationshipEffects: [
              {
                npcId: 'npc_hp_hermione',
                requiresWitnessOrTell: true,
                deltas: { trust: 10, intimacy: 8, respect: 8 },
                memorySummary: 'Cùng giải mã khóa ảo ảnh vào Phòng Lưu Trữ Niêm Phong.',
                emotionAfter: 'Hào hứng',
              },
            ],
          },
        ],
      },
      {
        choiceId: 'choice_archive_confront_snape',
        label: 'Đối chất thẳng với Giáo sư Snape về vết nứt niêm phong',
        category: 'confront',
        summaryHint: 'Lựa chọn mạo hiểm không cần vật phẩm, thử thách Ý chí.',
        nextEventState: 'COMPLETED',
        nextNodeEventId: 'evt_main_mirror_verdict',
        consequences: [
          {
            consequenceId: 'cons_archive_confront',
            horizon: 'immediate',
            publicDescription: 'Thầy Snape lạnh lùng ném cho bạn một mảnh giấy ghi chú cũ để dằn mặt nhưng cũng vô tình hé lộ tên Hầm Gương.',
            verifiableCause: 'Đối đầu trực diện với Thầy Snape tại hành lang Thư Viện.',
            reputationDelta: -3,
            setPlayerFlags: { archive_path: 'confrontation', found_mirror_vault_clue: true },
            unlockLocationIds: ['loc_sec_mirror_vault'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_snape',
                requiresWitnessOrTell: true,
                deltas: { respect: 6, tension: 14, affection: -8 },
                memorySummary: 'Dám chất vấn trực tiếp về dấu niêm phong bị rạn.',
                emotionAfter: 'Tức giận',
              },
            ],
          },
        ],
      },
    ],
  },

  {
    eventId: 'evt_main_mirror_verdict',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_silver_bell_main',
    eventType: 'life_crossroads',
    category: 'personal',
    title: 'Ngã Rẽ Trước Hầm Gương Thời Gian',
    description:
      'Mặt gương cổ phản chiếu hai khả năng tương lai: phong ấn hoàn toàn nguồn ma lực rò rỉ để bảo vệ học viện, hay giữ lại lõi ký ức cổ để tiếp tục nghiên cứu bí mật.',
    participants: ['npc_hp_dumbledore', 'npc_hp_snape', 'npc_hp_hermione', 'npc_orig_minh_nhat'],
    locationId: 'loc_sec_mirror_vault',
    priority: 100,
    isEndNode: true,
    triggerCondition: {
      kind: 'player_flag_equals',
      flag: 'found_mirror_vault_clue',
      value: true,
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: null,
    relatedQuestIds: ['quest_main_silver_bell'],
    relatedNpcIds: ['npc_hp_dumbledore', 'npc_hp_snape', 'npc_hp_hermione', 'npc_orig_minh_nhat'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_verdict_seal_mirror',
        label: 'Phong ấn Hầm Gương để bảo vệ sự bình yên của Học Viện',
        category: 'protect',
        summaryHint: 'Kết cục Người Bảo Hộ: tăng danh tiếng và sự tin cậy từ giáo viên.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_ending_protector',
            horizon: 'world',
            publicDescription: 'Hầm Gương Thời Gian được niêm phong an toàn; ánh bạc dịu xuống trên toàn học viện.',
            verifiableCause: 'Người chơi chọn phong ấn Hầm Gương ở hồi kết.',
            reputationDelta: 20,
            setPlayerFlags: { main_arc_ending: 'protector_of_academy' },
            setWorldFlags: { mirror_vault_sealed: true, academy_magic_stability: 'stable' },
            setLocationStatus: {
              locationId: 'loc_sec_mirror_vault',
              statusNote: 'Đã được phong ấn an toàn bởi người chơi và giáo viên.',
            },
            completeQuestIds: ['quest_main_silver_bell'],
            storyEndingUnlocked: 'Kết Cục I: Người Bảo Hộ Ánh Trăng Đen',
            relationshipEffects: [
              {
                npcId: 'npc_hp_dumbledore',
                requiresWitnessOrTell: true,
                deltas: { affection: 14, trust: 16, respect: 18 },
                memorySummary: 'Chủ động hy sinh sự tò mò cá nhân để niêm phong Hầm Gương an toàn.',
                emotionAfter: 'Vui vẻ',
              },
              {
                npcId: 'npc_hp_snape',
                requiresWitnessOrTell: true,
                deltas: { respect: 12, trust: 10, tension: -12 },
                memorySummary: 'Thể hiện bản lĩnh kiềm chế trước ma lực cổ.',
                emotionAfter: 'Bình tĩnh',
              },
            ],
          },
        ],
      },
      {
        choiceId: 'choice_verdict_preserve_archive',
        label: 'Giữ lại mảnh lõi ký ức cổ để cùng Hermione & Minh Nhật nghiên cứu',
        category: 'sacrifice',
        summaryHint: 'Kết cục Người Giải Mã: hy sinh sự an lòng của ban giám hiệu để đổi lấy tri thức cổ.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_ending_scholar',
            horizon: 'world',
            publicDescription: 'Bạn tách lấy lõi ký ức ánh sao, mở ra cánh cửa nghiên cứu cổ ngữ lâu dài.',
            verifiableCause: 'Người chơi chọn bảo tồn lõi ký ức cổ thay vì khóa kín.',
            reputationDelta: 6,
            grantItems: ['item_starlight_memory_core'],
            attributeDelta: {
              attribute: 'intelligence',
              delta: 2,
              reason: 'Tiếp nhận tri thức từ lõi ký ức Hầm Gương',
            },
            setPlayerFlags: { main_arc_ending: 'keeper_of_ancient_lore' },
            setWorldFlags: { mirror_vault_core_extracted: true, academy_magic_stability: 'fluctuating' },
            completeQuestIds: ['quest_main_silver_bell'],
            storyEndingUnlocked: 'Kết Cục II: Người Giữ Lõi Ký Ức Cổ',
            relationshipEffects: [
              {
                npcId: 'npc_hp_hermione',
                requiresWitnessOrTell: true,
                deltas: { respect: 15, affection: 10, familiarity: 12 },
                memorySummary: 'Cùng lưu giữ lõi ký ức cổ để giải mã lịch sử phép thuật.',
                emotionAfter: 'Hào hứng',
              },
              {
                npcId: 'npc_orig_minh_nhat',
                requiresWitnessOrTell: true,
                deltas: { affection: 12, trust: 14, respect: 14 },
                memorySummary: 'Bảo tồn thành công tư liệu quý từ Hầm Gương.',
                emotionAfter: 'Hào hứng',
              },
            ],
          },
        ],
      },
    ],
  },

  // ========================================================================
  // 2. ACADEMY & SOCIAL ARC — TRANH CÃI SÂN TẬP & TIN ĐỒN (Harry, Draco, Cedric, McGonagall)
  // ========================================================================
  {
    eventId: 'evt_academy_yard_dispute',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_academy_duel_rival',
    eventType: 'student_dispute',
    category: 'academy',
    title: 'Va Chạm Tại Sân Tập Đũa Phép',
    description:
      'Draco Malfoy chế nhạo bài luyện kết giới của Ron trong khi Harry bước lên bênh vực. Nhiều học viên đang đứng quanh Sân Tập Đũa Phép.',
    participants: ['npc_hp_harry', 'npc_hp_draco', 'npc_hp_ron', 'npc_hp_cedric', 'npc_hp_mcgonagall'],
    locationId: 'loc_acad_training_yard',
    priority: 85,
    triggerCondition: {
      kind: 'and',
      conditions: [
        { kind: 'min_game_minutes', minGameMinutes: 0 },
        { kind: 'not', condition: { kind: 'player_flag_equals', flag: 'yard_dispute_resolved', value: true } },
      ],
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: 2880,
    onExpiredOutcome: {
      summary: 'Bạn không có mặt giải quyết vụ va chạm; Cô McGonagall trừ điểm cả hai phía.',
      consequences: [
        {
          consequenceId: 'cons_yard_missed',
          horizon: 'short_term',
          publicDescription: 'Vụ tranh cãi tự kết thúc bằng án phạt chung của Cô McGonagall.',
          verifiableCause: 'Sự kiện Sân Tập hết hạn.',
          setPlayerFlags: { yard_dispute_resolved: true },
        },
      ],
    },
    relatedQuestIds: ['quest_side_duel_diplomacy'],
    relatedNpcIds: ['npc_hp_harry', 'npc_hp_draco', 'npc_hp_ron', 'npc_hp_cedric', 'npc_hp_mcgonagall'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_yard_defend_harry',
        label: 'Đứng ra bảo vệ Harry & Ron, đối đầu trực diện với Draco',
        category: 'protect',
        summaryHint: 'Tăng mạnh tình bạn với Harry & Ron, nhưng Draco trở thành đối thủ rõ rệt.',
        nextEventState: 'COMPLETED',
        nextNodeEventId: 'evt_social_rumor_aftermath',
        consequences: [
          {
            consequenceId: 'cons_yard_defend_imm',
            horizon: 'immediate',
            publicDescription: 'Bạn đứng chắn trước đũa phép, buộc Draco phải lùi bước trước ánh nhìn của cả sân tập.',
            verifiableCause: 'Chọn bảo vệ Harry và Ron trước mặt mọi người.',
            reputationDelta: 5,
            progressionXp: {
              skillId: 'defense_ward_veil',
              amount: 30,
              reason: 'Dựng màn chắn khí tức ngăn xung đột tại Sân Tập',
            },
            setPlayerFlags: { yard_dispute_resolved: true, yard_side: 'gryffindor' },
            advanceQuestObjective: {
              questId: 'quest_side_duel_diplomacy',
              objectiveId: 'obj_resolve_yard_dispute',
            },
            completeQuestIds: ['quest_side_duel_diplomacy'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_harry',
                requiresWitnessOrTell: true,
                deltas: { affection: 16, trust: 14, gratitude: 12 },
                memorySummary: 'Đứng ra bảo vệ mình và Ron trước lời khiêu khích của Draco.',
                emotionAfter: 'Vui vẻ',
              },
              {
                npcId: 'npc_hp_ron',
                requiresWitnessOrTell: true,
                deltas: { affection: 14, trust: 12, gratitude: 14 },
                memorySummary: 'Không ngần ngại bảo vệ mình giữa Sân Tập.',
                emotionAfter: 'Vui vẻ',
              },
              {
                npcId: 'npc_hp_draco',
                requiresWitnessOrTell: true,
                deltas: { affection: -18, trust: -14, rivalry: 22, tension: 20 },
                memorySummary: 'Làm bẽ mặt mình trước mặt đám đông tại Sân Tập.',
                emotionAfter: 'Tức giận',
              },
            ],
            // Chỉ người chứng kiến ở Sân Tập mới nghe tin này — KHÔNG truyền toàn bản đồ!
            rumorForSpecificNpcs: {
              targetNpcIds: ['npc_hp_cedric', 'npc_hp_mcgonagall'],
              summary: 'Nghe kể về màn đối đầu công bằng giữa người chơi và Draco để bảo vệ bạn bè tại Sân Tập.',
              trustBias: 5,
              affectionBias: 4,
              verified: true,
            },
          },
          {
            consequenceId: 'cons_yard_defend_short',
            horizon: 'short_term',
            delayGameMinutes: 300,
            publicDescription: 'Draco gửi lời thách thức ngầm cho buổi thực hành kế tiếp vì vẫn còn ấm ức.',
            verifiableCause: 'Hệ quả ngắn hạn sau 5 giờ game từ vụ đối đầu với Draco.',
            setPlayerFlags: { draco_grudge_active: true },
          },
        ],
      },
      {
        choiceId: 'choice_yard_compromise',
        label: 'Hòa giải khéo léo cùng Cedric, hướng hai bên sang thử thách đấu tập tính điểm',
        category: 'compromise',
        summaryHint: 'Giữ cân bằng quan hệ với cả hai phía và được Cedric & McGonagall đánh giá cao.',
        nextEventState: 'COMPLETED',
        nextNodeEventId: 'evt_social_rumor_aftermath',
        consequences: [
          {
            consequenceId: 'cons_yard_comp_imm',
            horizon: 'immediate',
            publicDescription: 'Bạn và Cedric chuyển hóa tranh cãi thành bài kiểm tra kỹ thuật đôi.',
            verifiableCause: 'Thỏa hiệp hạ nhiệt xung đột theo luật học viện.',
            reputationDelta: 7,
            setPlayerFlags: { yard_dispute_resolved: true, yard_side: 'balanced' },
            advanceQuestObjective: {
              questId: 'quest_side_duel_diplomacy',
              objectiveId: 'obj_mediate_with_cedric',
            },
            completeQuestIds: ['quest_side_duel_diplomacy'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_cedric',
                requiresWitnessOrTell: true,
                deltas: { affection: 12, trust: 12, respect: 14 },
                memorySummary: 'Phối hợp hòa giải thành công xung đột ở Sân Tập.',
                emotionAfter: 'Vui vẻ',
              },
              {
                npcId: 'npc_hp_mcgonagall',
                requiresWitnessOrTell: true,
                deltas: { respect: 12, trust: 10 },
                memorySummary: 'Xử lý va chạm học viên điềm tĩnh và đúng mực.',
                emotionAfter: 'Vui vẻ',
              },
              {
                npcId: 'npc_hp_draco',
                requiresWitnessOrTell: true,
                deltas: { rivalry: 6, respect: 8, tension: -4 },
                memorySummary: 'Chấp nhận giữ thể diện cho cả hai nhà qua bài thi đấu sòng phẳng.',
                emotionAfter: 'Bình tĩnh',
              },
            ],
          },
        ],
      },
      {
        choiceId: 'choice_yard_lie_cover',
        label: 'Nói dối với Cô McGonagall rằng đây chỉ là buổi diễn tập kịch bản',
        category: 'lie',
        summaryHint: 'Tránh bị phạt tức thời nhưng có nguy cơ bị phát hiện hoặc mất lòng tin nếu nói dối.',
        nextEventState: 'COMPLETED',
        nextNodeEventId: 'evt_social_rumor_aftermath',
        consequences: [
          {
            consequenceId: 'cons_yard_lie_imm',
            horizon: 'immediate',
            publicDescription: 'Bạn che chắn qua mặt Cô McGonagall, khiến cả Harry lẫn Draco ngỡ ngàng.',
            verifiableCause: 'Chọn nói dối để dập tắt án phạt ngay tại chỗ.',
            setPlayerFlags: { yard_dispute_resolved: true, yard_side: 'covered_with_lie' },
            completeQuestIds: ['quest_side_duel_diplomacy'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_draco',
                requiresWitnessOrTell: true,
                deltas: { trust: 8, gratitude: 6 },
                memorySummary: 'Bất ngờ khi người chơi nói đỡ trước mặt Cô McGonagall.',
                emotionAfter: 'Tò mò',
              },
            ],
          },
          {
            consequenceId: 'cons_yard_lie_hidden',
            horizon: 'hidden',
            delayGameMinutes: 480,
            hiddenUntilManifested: true,
            publicDescription: 'Cô McGonagall xem lại nhật ký kết giới sân tập và nhận ra bạn đã nói dối.',
            verifiableCause:
              'Vì đã chọn nói dối (choice_yard_lie_cover), dấu vết phép thuật thực tế tố cáo sự thật sau 8 giờ.',
            reputationDelta: -6,
            setPlayerFlags: { mcg_caught_yard_lie: true },
            relationshipEffects: [
              {
                npcId: 'npc_hp_mcgonagall',
                requiresWitnessOrTell: true,
                deltas: { trust: -18, respect: -10, tension: 14 },
                memorySummary: 'Phát hiện học viên từng nói dối che giấu vụ ẩu đả tại Sân Tập.',
                emotionAfter: 'Thất vọng',
              },
            ],
          },
        ],
      },
    ],
  },

  {
    eventId: 'evt_social_rumor_aftermath',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_academy_duel_rival',
    eventType: 'rumor_wave',
    category: 'social',
    title: 'Dư Âm Bàn Tán Trong Nhà Ăn Vòm Nến',
    description:
      'Câu chuyện tại Sân Tập nhanh chóng trở thành chủ đề bàn tán bên bàn ăn. Thái độ của bạn trong ngày hôm nay sẽ định hình danh tiếng xã hội.',
    participants: ['npc_hp_harry', 'npc_hp_hermione', 'npc_hp_cedric'],
    locationId: 'loc_acad_dining',
    priority: 65,
    triggerCondition: {
      kind: 'player_flag_equals',
      flag: 'yard_dispute_resolved',
      value: true,
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: 2880,
    relatedQuestIds: ['quest_side_duel_diplomacy'],
    relatedNpcIds: ['npc_hp_harry', 'npc_hp_hermione', 'npc_hp_cedric'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_rumor_acknowledge',
        label: 'Thẳng thắn nhận trách nhiệm và chia sẻ góc nhìn công tâm',
        category: 'truth',
        summaryHint: 'Củng cố danh tiếng và sự tôn trọng của tập thể.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_rumor_truth',
            horizon: 'immediate',
            publicDescription: 'Lời nói điềm đạm của bạn làm dịu đi lời đồn thổi.',
            verifiableCause: 'Trả lời công tâm tại Nhà Ăn Vòm Nến.',
            reputationDelta: 4,
          },
        ],
      },
      {
        choiceId: 'choice_rumor_decline_comment',
        label: 'Từ chối bình luận và rời bàn ăn sớm',
        category: 'decline',
        summaryHint: 'Giữ sự riêng tư, không khuếch đại tin đồn.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_rumor_decline',
            horizon: 'immediate',
            publicDescription: 'Bạn giữ kín chuyện, không để lời đồn lan thêm.',
            verifiableCause: 'Từ chối tham gia bàn tán.',
          },
        ],
      },
    ],
  },

  // ========================================================================
  // 3. NPC AUTONOMOUS ARC — HAGRID, LUNA & HUYỀN TRANG (Có thể bỏ lỡ!)
  // ========================================================================
  {
    eventId: 'evt_npc_hagrid_invitation',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_forest_creature_npc',
    eventType: 'invitation',
    category: 'npc',
    title: 'Lời Nhờ Khẩn Của Bác Hagrid Tại Bìa Rừng',
    description:
      'Bác Hagrid gửi cú nhắn gấp: một chú linh thú cánh bạc bị mắc bẫy gai phép ở Bìa Rừng Cổ Thụ. Bạn có khoảng 24 giờ game để tới giúp — nếu bạn không kịp, Hagrid và Huyền Trang sẽ tự mình xoay xở!',
    participants: ['npc_hp_hagrid', 'npc_hp_luna', 'npc_orig_huyen_trang'],
    locationId: 'loc_nat_forest_edge',
    priority: 82,
    triggerCondition: {
      kind: 'min_game_minutes',
      minGameMinutes: 60, // Kích hoạt sau 1 giờ game hoặc khi kiểm tra thế giới
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: 1440,
    onExpiredOutcome: {
      summary:
        'Bạn đã bỏ lỡ lời hẹn tuần tra Bìa Rừng. Bác Hagrid, Luna và Huyền Trang không chờ được nên đã tự vào rừng giải cứu trước.',
      autonomousNpcActionSummary:
        'Hagrid và Huyền Trang giải thoát được linh thú nhưng Hagrid bị xây xát nhẹ vì thiếu người yểm trợ bùa giải kết.',
      consequences: [
        {
          consequenceId: 'cons_hagrid_missed_auto',
          horizon: 'short_term',
          publicDescription:
            'Bác Hagrid tự xoay xở trong rừng lúc bạn vắng mặt; chú linh thú an toàn nhưng Hagrid hơi buồn vì bạn không tới.',
          verifiableCause: 'Sự kiện evt_npc_hagrid_invitation hết hạn quá 1440 phút game.',
          setPlayerFlags: { hagrid_forest_resolved_without_player: true },
          setWorldFlags: { forest_creature_rescued_autonomously: true },
          failQuestIds: ['quest_npc_hagrid_forest'],
          relationshipEffects: [
            {
              npcId: 'npc_hp_hagrid',
              requiresWitnessOrTell: true,
              deltas: { affection: -4, trust: -6, familiarity: 2 },
              memorySummary: 'Chờ nhưng không thấy người chơi tới Bìa Rừng nên phải tự xử lý cùng Huyền Trang.',
              emotionAfter: 'Buồn bã',
            },
          ],
        },
      ],
      unlockAlternativeEventId: 'evt_npc_hagrid_aftermath',
    },
    relatedQuestIds: ['quest_npc_hagrid_forest'],
    relatedNpcIds: ['npc_hp_hagrid', 'npc_hp_luna', 'npc_orig_huyen_trang'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_hagrid_help_rescue',
        label: 'Giúp Bác Hagrid và Luna gỡ bẫy gai phép bằng thảo mộc & bùa chú',
        category: 'help',
        summaryHint: 'Cứu linh thú nguyên vẹn, nhận Lông Vũ Ánh Bạc và thiện cảm sâu sắc.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_hagrid_help_imm',
            horizon: 'immediate',
            publicDescription: 'Bạn cùng Hagrid và Luna xoa dịu và giải thoát chú linh thú cánh bạc an toàn.',
            verifiableCause: 'Trực tiếp giúp đỡ Bác Hagrid tại Bìa Rừng.',
            reputationDelta: 8,
            grantItems: ['item_silver_feather'],
            progressionXp: {
              skillId: 'herbology_root_tending',
              amount: 40,
              reason: 'Dùng thảo mộc làm dịu vết thương cho linh thú',
            },
            setPlayerFlags: { hagrid_forest_saved_with_player: true },
            setWorldFlags: { forest_creature_rescued: true },
            advanceQuestObjective: {
              questId: 'quest_npc_hagrid_forest',
              objectiveId: 'obj_assist_hagrid_rescue',
            },
            completeQuestIds: ['quest_npc_hagrid_forest'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_hagrid',
                requiresWitnessOrTell: true,
                deltas: { affection: 18, trust: 16, gratitude: 20 },
                memorySummary: 'Kề vai giải cứu linh thú cánh bạc giữa sương mù Bìa Rừng.',
                emotionAfter: 'Vui vẻ',
              },
              {
                npcId: 'npc_hp_luna',
                requiresWitnessOrTell: true,
                deltas: { affection: 14, trust: 12, respect: 10 },
                memorySummary: 'Cùng trò chuyện nhẹ nhàng để linh thú bớt hoảng sợ.',
                emotionAfter: 'Vui vẻ',
              },
              {
                npcId: 'npc_orig_huyen_trang',
                requiresWitnessOrTell: true,
                deltas: { respect: 10, trust: 8 },
                memorySummary: 'Đánh giá cao sự bình tĩnh của người chơi khi xử lý bẫy phép rừng sâu.',
                emotionAfter: 'Vui vẻ',
              },
            ],
          },
        ],
      },
      {
        choiceId: 'choice_hagrid_abandon',
        label: 'Từ chối vào rừng sâu và khuyên Hagrid tự quay về báo giáo viên',
        category: 'abandon',
        summaryHint: 'Tránh rủi ro nhưng khiến Hagrid thất vọng và tự xử lý lấy.',
        nextEventState: 'CANCELLED',
        nextNodeEventId: 'evt_npc_hagrid_aftermath',
        consequences: [
          {
            consequenceId: 'cons_hagrid_decline',
            horizon: 'immediate',
            publicDescription: 'Bạn rút về Học viện; Hagrid lầm lũi một mình trở lại bìa rừng.',
            verifiableCause: 'Từ chối lời nhờ của Bác Hagrid.',
            setPlayerFlags: { hagrid_forest_resolved_without_player: true },
            failQuestIds: ['quest_npc_hagrid_forest'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_hagrid',
                requiresWitnessOrTell: true,
                deltas: { affection: -10, trust: -12, tension: 8 },
                memorySummary: 'Từ chối hỗ trợ khi sinh vật bị mắc bẫy.',
                emotionAfter: 'Thất vọng',
              },
            ],
          },
        ],
      },
    ],
  },

  {
    eventId: 'evt_npc_hagrid_aftermath',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_forest_creature_npc',
    eventType: 'npc_autonomous_arc',
    category: 'npc',
    title: 'Hồi Âm Sau Đêm Bìa Rừng',
    description:
      'Bác Hagrid trở về từ Bìa Rừng với chiếc áo khoác lấm bùn sau khi tự giải quyết cùng Huyền Trang. Bạn có thể hỏi thăm hoặc giữ khoảng cách.',
    participants: ['npc_hp_hagrid', 'npc_orig_huyen_trang'],
    locationId: 'loc_acad_courtyard',
    priority: 60,
    triggerCondition: {
      kind: 'player_flag_equals',
      flag: 'hagrid_forest_resolved_without_player',
      value: true,
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: 2880,
    relatedQuestIds: ['quest_npc_hagrid_forest'],
    relatedNpcIds: ['npc_hp_hagrid', 'npc_orig_huyen_trang'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_hagrid_apologize',
        label: 'Xin lỗi chân thành và mang trà thảo mộc cho Bác Hagrid',
        category: 'compromise',
        summaryHint: 'Hàn gắn phần nào lòng tin đã mất.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_hagrid_mend',
            horizon: 'immediate',
            publicDescription: 'Hagrid xua tay cười hiền, bớt giận hơn hẳn.',
            verifiableCause: 'Chủ động xin lỗi sau khi bỏ lỡ.',
            relationshipEffects: [
              {
                npcId: 'npc_hp_hagrid',
                requiresWitnessOrTell: true,
                deltas: { affection: 8, trust: 6, tension: -8 },
                memorySummary: 'Biết lỗi và mang trà tới hỏi thăm sau vụ Bìa Rừng.',
                emotionAfter: 'Vui vẻ',
              },
            ],
          },
        ],
      },
      {
        choiceId: 'choice_hagrid_stay_silent',
        label: 'Im lặng lướt qua sân',
        category: 'silent',
        summaryHint: 'Khoảng cách giữa hai người giữ nguyên.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_hagrid_silent',
            horizon: 'immediate',
            publicDescription: 'Bạn lặng lẽ đi qua mà không nói lời nào.',
            verifiableCause: 'Giữ im lặng sau khi bỏ lỡ sự kiện.',
          },
        ],
      },
    ],
  },

  // ========================================================================
  // 4. PERSONAL & TOWN ARC — PHỐ ĐÈN HỔ PHÁCH (Rosmerta, Ollivander, Bà Lan, Kaelen)
  // ========================================================================
  {
    eventId: 'evt_personal_amber_letter',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_amber_town_personal',
    eventType: 'npc_letter',
    category: 'personal',
    title: 'Phong Thư Sáp Cổ Ở Quán Ăn Lò Sưởi Ấm',
    description:
      'Bà Rosmerta đưa cho bạn một bức thư không đề tên người gửi, bên trên có dấu ấn cổ mà Cụ Ollivander từng nhắc tới. Bà Lan Hương và Kaelen Thorne cũng đang ngồi gần lò sưởi.',
    participants: ['npc_hp_rosmerta', 'npc_hp_ollivander', 'npc_orig_ba_lan', 'npc_orig_kael_thorne'],
    locationId: 'loc_town_tavern',
    priority: 76,
    triggerCondition: {
      kind: 'or',
      conditions: [
        { kind: 'location_in', locationIds: ['loc_town_tavern', 'loc_town_main_street', 'loc_town_square'] },
        { kind: 'min_game_minutes', minGameMinutes: 180 },
      ],
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: null,
    relatedQuestIds: ['quest_personal_amber_letter'],
    relatedNpcIds: ['npc_hp_rosmerta', 'npc_hp_ollivander', 'npc_orig_ba_lan', 'npc_orig_kael_thorne'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_letter_ask_ollivander',
        label: 'Đem phong thư sang nhờ Cụ Ollivander & Bà Lan Hương đọc dấu ấn',
        category: 'accept',
        summaryHint: 'Nhận lời khuyên sáng suốt và tăng điểm Quan sát / Ý chí.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_letter_ollivander',
            horizon: 'immediate',
            publicDescription: 'Cụ Ollivander nhận ra chất liệu giấy da quý hiếm và chỉ cho bạn cách cảm nhận mạch ma lực.',
            verifiableCause: 'Chia sẻ phong thư với Cụ Ollivander & Bà Lan Hương.',
            attributeDelta: {
              attribute: 'observation',
              delta: 2,
              reason: 'Học cách soi ấn ký cổ trên giấy da',
            },
            setPlayerFlags: { amber_letter_decoded: true },
            advanceQuestObjective: {
              questId: 'quest_personal_amber_letter',
              objectiveId: 'obj_read_seal',
            },
            completeQuestIds: ['quest_personal_amber_letter'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_ollivander',
                requiresWitnessOrTell: true,
                deltas: { respect: 12, trust: 10, familiarity: 10 },
                memorySummary: 'Tin tưởng mang phong thư sáp cổ tới nhờ giám định.',
                emotionAfter: 'Tò mò',
              },
              {
                npcId: 'npc_orig_ba_lan',
                requiresWitnessOrTell: true,
                deltas: { affection: 10, trust: 8 },
                memorySummary: 'Cùng ngồi bên lò sưởi giải đọc dòng chữ mờ.',
                emotionAfter: 'Vui vẻ',
              },
            ],
          },
        ],
      },
      {
        choiceId: 'choice_letter_keep_private',
        label: 'Cất riêng lá thư và chỉ hỏi thăm Kaelen về nguồn gốc phong ấn',
        category: 'silent',
        summaryHint: 'Giữ bí mật xuất thân cho riêng mình; kết nối với cựu Thần Sáng Kaelen.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_letter_kaelen',
            horizon: 'immediate',
            publicDescription: 'Kaelen liếc nhìn con dấu, hạ giọng cảnh báo bạn nên cảnh giác những kẻ săn cổ vật.',
            verifiableCause: 'Trao đổi kín với Kaelen tại Phố Đèn Hổ Phách.',
            attributeDelta: {
              attribute: 'willpower',
              delta: 2,
              reason: 'Tự giữ vững tâm thế trước bí mật quá khứ',
            },
            setPlayerFlags: { amber_letter_decoded: true, kaelen_warned_player: true },
            advanceQuestObjective: {
              questId: 'quest_personal_amber_letter',
              objectiveId: 'obj_read_seal',
            },
            completeQuestIds: ['quest_personal_amber_letter'],
            relationshipEffects: [
              {
                npcId: 'npc_orig_kael_thorne',
                requiresWitnessOrTell: true,
                deltas: { trust: 12, respect: 10, familiarity: 8 },
                memorySummary: 'Nhờ kiểm tra kín dấu sáp lạ tại Quán Ăn Lò Sưởi Ấm.',
                emotionAfter: 'Tò mò',
              },
            ],
          },
        ],
      },
    ],
  },

  // ========================================================================
  // 5. RELATIONSHIP QUEST EVENT — HERMIONE CIPHER (Điều kiện quan hệ!)
  // ========================================================================
  {
    eventId: 'evt_rel_hermione_cipher',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_silver_bell_main',
    eventType: 'npc_secret_reveal',
    category: 'npc',
    title: 'Trang Sách Mất Tích Của Hermione',
    description:
      'Vì tin tưởng bạn, Hermione lấy ra một bản sao chép trang cổ ngữ bị xé khỏi tập ghi chú về Chuông Bạc.',
    participants: ['npc_hp_hermione'],
    locationId: 'loc_acad_library',
    priority: 88,
    triggerCondition: {
      kind: 'relationship_metric',
      npcId: 'npc_hp_hermione',
      metric: 'trust',
      comparator: 'gte',
      value: 20,
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: null,
    relatedQuestIds: ['quest_relationship_hermione_trust'],
    relatedNpcIds: ['npc_hp_hermione'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_hermione_keep_pact',
        label: 'Đồng ý giữ bí mật và cùng Hermione đối chiếu ký tự cổ',
        category: 'accept',
        summaryHint: 'Hoàn thành nhiệm vụ quan hệ, mở khóa Thư Tịch Cổ và tăng gắn kết.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_hermione_pact',
            horizon: 'immediate',
            publicDescription: 'Hai bạn giải đọc được đoạn mật mã về Chuông Bạc và giữ kín giao ước.',
            verifiableCause: 'Giữ lời với Hermione trong sự kiện Trang Sách Mất Tích.',
            setPlayerFlags: { clue_bell_shard: true, hermione_pact_kept: true },
            advanceQuestObjective: {
              questId: 'quest_relationship_hermione_trust',
              objectiveId: 'obj_hermione_cipher',
            },
            completeQuestIds: ['quest_relationship_hermione_trust'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_hermione',
                requiresWitnessOrTell: true,
                deltas: { affection: 15, trust: 18, intimacy: 12, respect: 10 },
                memorySummary: 'Giữ trọn giao ước nghiên cứu trang sách cổ ngữ mật.',
                emotionAfter: 'Vui vẻ',
              },
            ],
          },
        ],
      },
      {
        choiceId: 'choice_hermione_decline',
        label: 'Từ chối vì lo ngại vi phạm nội quy Thư Viện',
        category: 'decline',
        summaryHint: 'Không mạo hiểm vi phạm nội quy.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_hermione_decline',
            horizon: 'immediate',
            publicDescription: 'Hermione có chút hụt hẫng nhưng vẫn tôn trọng sự thận trọng của bạn.',
            verifiableCause: 'Từ chối tham gia giải mã tài liệu hạn chế.',
            completeQuestIds: ['quest_relationship_hermione_trust'],
            relationshipEffects: [
              {
                npcId: 'npc_hp_hermione',
                requiresWitnessOrTell: true,
                deltas: { respect: 4, tension: 4 },
                memorySummary: 'Thận trọng từ chối giải mã trang sách cổ để tránh phá luật.',
                emotionAfter: 'Bình tĩnh',
              },
            ],
          },
        ],
      },
    ],
  },

  // ========================================================================
  // 6. EXPLORATION EVENT — ĐỈNH CHUÔNG BẠC & MỞ KHÓA ĐỊA ĐIỂM ẨN
  // ========================================================================
  {
    eventId: 'evt_explore_bell_clue',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_silver_bell_main',
    eventType: 'area_discovery',
    category: 'exploration',
    title: 'Dấu Ấn Bậc Thang Xoắn Tới Đỉnh Chuông Bạc',
    description:
      'Elara Voss phát hiện một vết nứt dẫn lên Đỉnh Chuông Bạc Thất Truyền khi bạn mang manh mối tới Tháp Quan Sát Tinh Văn.',
    participants: ['npc_orig_elara_voss'],
    locationId: 'loc_acad_observatory',
    priority: 78,
    triggerCondition: {
      kind: 'or',
      conditions: [
        { kind: 'player_flag_equals', flag: 'clue_bell_shard', value: true },
        { kind: 'location_in', locationIds: ['loc_acad_observatory', 'loc_acad_courtyard'] },
      ],
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: null,
    relatedQuestIds: ['quest_exploration_mirror_vault'],
    relatedNpcIds: ['npc_orig_elara_voss'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_explore_open_spire',
        label: 'Dùng Bùa Sợi Sáng kích hoạt bậc thang lên Đỉnh Chuông Bạc',
        category: 'help',
        summaryHint: 'Mở khóa địa điểm bí mật Đỉnh Chuông Bạc trên Bản đồ.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_open_spire',
            horizon: 'immediate',
            publicDescription: 'Cầu thang đá hiện ra, mở lối tới Đỉnh Chuông Bạc Thất Truyền!',
            verifiableCause: 'Kích hoạt cơ chế cổ tại Tháp Quan Sát Tinh Văn.',
            unlockLocationIds: ['loc_sec_bell_spire'],
            progressionXp: {
              skillId: 'charms_lumen_thread',
              amount: 35,
              reason: 'Khai mở cầu thang ánh sáng tới Đỉnh Chuông Bạc',
            },
            advanceQuestObjective: {
              questId: 'quest_exploration_mirror_vault',
              objectiveId: 'obj_decode_spires',
            },
            completeQuestIds: ['quest_exploration_mirror_vault'],
            relationshipEffects: [
              {
                npcId: 'npc_orig_elara_voss',
                requiresWitnessOrTell: true,
                deltas: { affection: 10, trust: 10, respect: 12 },
                memorySummary: 'Cùng khai mở lối đi lên Đỉnh Chuông Bạc Thất Truyền.',
                emotionAfter: 'Hào hứng',
              },
            ],
          },
        ],
      },
    ],
  },

  // ========================================================================
  // 7. WORLD & SHARED COMMUNITY EVENT (Thời gian, Thời tiết & Thế giới chung §13, §14)
  // ========================================================================
  {
    eventId: 'evt_world_starfall_phenomenon',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'personal',
    storyArcId: 'arc_community_starfall_world',
    eventType: 'weather_shift',
    category: 'world',
    title: 'Đêm Trời Sao & Sương Mù Dày Tại Đại Ngàn',
    description:
      'Thời tiết chuyển biến mạnh: luồng khí ma thuật tụ lại quanh Bìa Rừng và Sân Trong khiến các bùa chú soi sáng hoạt động rõ nét hơn bình thường.',
    participants: ['npc_hp_luna', 'npc_orig_elara_voss'],
    locationId: 'loc_acad_courtyard',
    priority: 55,
    triggerCondition: {
      kind: 'or',
      conditions: [
        { kind: 'day_phase_in', dayPhases: ['Hoàng hôn', 'Ban đêm'] },
        { kind: 'weather_in', weather: ['Mưa sao ma thuật', 'Sương mù', 'Mưa'] },
      ],
    },
    cooldownGameMinutes: 4320, // Tối đa 3 ngày game mới lặp lại một lần (chống spam!)
    maxOccurrences: 4,
    durationGameMinutes: 720,
    relatedQuestIds: [],
    relatedNpcIds: ['npc_hp_luna', 'npc_orig_elara_voss'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_world_observe_stars',
        label: 'Dành thời gian quan sát hiện tượng thiên văn và ghi chép',
        category: 'accept',
        summaryHint: 'Tăng nhẹ điểm Quan sát và thiện cảm với Luna.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_world_star_obs',
            horizon: 'immediate',
            publicDescription: 'Bạn ghi chép lại quỹ đạo ánh sao ma thuật hiếm gặp.',
            verifiableCause: 'Quan sát hiện tượng thời tiết/bầu trời đêm.',
            progressionXp: {
              skillId: 'charms_lumen_thread',
              amount: 20,
              reason: 'Thực hành quan sát ánh sáng đêm ma thuật',
            },
            relationshipEffects: [
              {
                npcId: 'npc_hp_luna',
                requiresWitnessOrTell: true,
                deltas: { affection: 6, familiarity: 6 },
                memorySummary: 'Cùng ngắm nhìn bầu trời ma thuật lạ lùng trong đêm.',
                emotionAfter: 'Tò mò',
              },
            ],
          },
        ],
      },
      {
        choiceId: 'choice_world_rest_indoors',
        label: 'Quay về ký túc xá nghỉ ngơi sớm',
        category: 'wait_ignore',
        summaryHint: 'Kết thúc sự kiện mà không tiêu hao sức lực.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_world_rest',
            horizon: 'immediate',
            publicDescription: 'Bạn trở về nghỉ ngơi sớm giữ sức cho ngày mai.',
            verifiableCause: 'Chọn nghỉ ngơi thay vì quan sát ngoài trời.',
          },
        ],
      },
    ],
  },

  {
    eventId: 'evt_world_community_starfall',
    schemaVersion: STORY_EVENT_SCHEMA_VERSION,
    scope: 'shared_world',
    storyArcId: 'arc_community_starfall_world',
    eventType: 'community_crisis',
    category: 'world',
    title: 'Sự Kiện Cộng Đồng: Gia Cố Kết Giới Quảng Trường Đồng Hồ Đá',
    description:
      'Một vết nứt ma lực nhẹ xuất hiện gần Quảng Trường Đồng Hồ Đá. Sự kiện diễn ra trong Thế giới Chung — đóng góp của từng phù thủy sẽ cộng dồn để ổn định kết giới chung!',
    participants: ['npc_hp_dumbledore', 'npc_orig_kael_thorne'],
    locationId: 'loc_town_square',
    priority: 92,
    triggerCondition: {
      kind: 'min_game_minutes',
      minGameMinutes: 0,
    },
    cooldownGameMinutes: 0,
    maxOccurrences: 1,
    durationGameMinutes: 14400, // 10 ngày game
    relatedQuestIds: ['quest_community_starfall_ward'],
    relatedNpcIds: ['npc_hp_dumbledore', 'npc_orig_kael_thorne'],
    relatedRelationshipIds: [],
    choices: [
      {
        choiceId: 'choice_comm_channel_ward',
        label: 'Truyền ma lực ổn định kết giới cộng đồng (+25 điểm chung)',
        category: 'help',
        summaryHint: 'Đóng góp trực tiếp vào mục tiêu chung của tất cả người chơi.',
        nextEventState: 'COMPLETED',
        consequences: [
          {
            consequenceId: 'cons_comm_contribute',
            horizon: 'world',
            publicDescription: 'Bạn góp phần truyền ma lực vào cột đồng hồ Quảng Trường để gia cố kết giới.',
            verifiableCause: 'Đóng góp hợp lệ vào sự kiện cộng đồng được xác thực.',
            reputationDelta: 10,
            sharedContributionPoints: 25,
            setSharedWorldFlags: { community_ward_assisted: true },
            advanceQuestObjective: {
              questId: 'quest_community_starfall_ward',
              objectiveId: 'obj_contribute_ward',
            },
            completeQuestIds: ['quest_community_starfall_ward'],
            progressionXp: {
              skillId: 'defense_ward_veil',
              amount: 40,
              reason: 'Tham gia gia cố kết giới cộng đồng',
            },
          },
        ],
      },
    ],
  },
];
