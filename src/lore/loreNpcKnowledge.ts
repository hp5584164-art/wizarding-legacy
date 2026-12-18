import type {
  HistoricalEventRecord,
  LoreEntryRecord,
  NPCHistoricalKnowledgeScope,
  NPCLoreAnswer,
  PlayerDiscoveryState,
} from '../types/lore';
import type { NPCMemoryContainer, NPCStaticProfile } from '../types/npc';

/**
 * Giới hạn tri thức lịch sử thực tế của từng NPC (Prompt 06 + Harry Potter Canon + WL).
 * NPC KHÔNG được biết mọi bí mật hay mọi thời đại ngoài phạm vi sống & nguồn tin của mình.
 */
export const NPC_HISTORICAL_SCOPES: Record<string, NPCHistoricalKnowledgeScope> = {
  npc_hp_dumbledore: {
    npcId: 'npc_hp_dumbledore',
    knownEraIds: ['era_medieval_founders', 'era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['dumbledore', 'grindelwald', 'hoc_vien', 'niem_phong', 'hoi_phuong_hoang', 'godrics_hollow', 'chuong_bac'],
    accessibleSourceIds: ['Hồ sơ Hội đồng Giáo sư', 'Ký ức cá nhân 1945'],
    witnessedEventIds: ['hevt_dumbledore_1945_duel', 'hevt_godrics_hollow_night', 'hevt_silver_bell_awakening'],
    misconceptionByEntityId: {},
    guardedEntityIds: {
      lore_char_dumbledore: {
        minTrust: 35,
        refusalLine: 'Có những sai lầm thời trẻ ở Thung lũng Godric mà ta chỉ kể khi thật sự tin tưởng người đối diện.',
      },
      lore_loc_sealed_archive: {
        minTrust: 30,
        refusalLine: 'Bảy ổ khóa Phòng Lưu Trữ tồn tại để bảo vệ học trò khỏi những ký ức quá sức chịu đựng.',
      },
      lore_org_order_phoenix: {
        minTrust: 30,
        refusalLine: 'Những mạng lưới bảo vệ thầm lặng chỉ hoạt động an toàn khi danh sách của họ không được nhắc tên bừa bãi.',
      },
    },
    biasNote: 'Điềm tĩnh, cân nhắc hậu quả lâu dài và hay giấu phần tổn thương cá nhân.',
  },
  npc_hp_mcgonagall: {
    npcId: 'npc_hp_mcgonagall',
    knownEraIds: ['era_medieval_founders', 'era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['hoc_vien', 'dao_luat', 'tu_dai_sang_lap', 'hoi_dong', 'hoi_phuong_hoang'],
    accessibleSourceIds: ['Biên bản Hội Đồng Giáo Sư', 'Giáo trình Biến Hình'],
    witnessedEventIds: ['hevt_godrics_hollow_night', 'hevt_chamber_secrets_echo'],
    misconceptionByEntityId: {},
    guardedEntityIds: {
      lore_org_order_phoenix: {
        minTrust: 30,
        refusalLine: 'Việc nội bộ của Hội Đồng và những người bảo vệ cũ không phải chuyện bàn ngoài hành lang, trò ạ.',
      },
    },
    biasNote: 'Chuẩn mực, coi trọng sự thật lịch sử đã kiểm chứng và kỷ luật học viện.',
  },
  npc_hp_snape: {
    npcId: 'npc_hp_snape',
    knownEraIds: ['era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['snape', 'niem_phong', 'o_khoa_thu_bay', 'hoi_phuong_hoang', 'doc_duoc'],
    accessibleSourceIds: ['Hồ sơ Nội bộ Slytherin', 'Kho Độc dược & Niêm phong'],
    witnessedEventIds: ['hevt_godrics_hollow_night'],
    misconceptionByEntityId: {},
    guardedEntityIds: {
      lore_char_severus_snape: {
        minTrust: 35,
        refusalLine: 'Lòng trung thành hay quá khứ của ta không phải thứ để kẻ hiếu kỳ đem ra suy đoán.',
      },
      lore_loc_sealed_archive: {
        minTrust: 35,
        refusalLine: 'Đừng bén mảng gần bảy ổ khóa nếu trò không muốn mất hết điểm Nhà.',
      },
    },
    biasNote: 'Kín tiếng, lạnh lùng, thử thách động cơ người hỏi trước khi hé lộ manh mối.',
  },
  npc_hp_hermione: {
    npcId: 'npc_hp_hermione',
    knownEraIds: ['era_medieval_founders', 'era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['hogwarts', 'tu_dai_sang_lap', 'co_ngu', 'chuong_bac', 'niem_phong', 'hoi_nghien_cuu', 'dao_luat'],
    accessibleSourceIds: ['Lịch sử Phép thuật', 'Thư Viện Tầng Khắc Chữ'],
    witnessedEventIds: ['hevt_chamber_secrets_echo', 'hevt_silver_bell_awakening'],
    misconceptionByEntityId: {},
    guardedEntityIds: {
      lore_loc_sealed_archive: {
        minTrust: 20,
        refusalLine: 'Phòng Lưu Trữ Niêm Phong cực kỳ nghiêm ngặt — mình chỉ có thể chia sẻ ghi chú nếu chúng ta thật sự tin cậy nhau.',
      },
    },
    biasNote: 'Đòi hỏi kiểm chứng đa nguồn, phân biệt rất rõ giữa sử liệu và tin đồn.',
  },
  npc_hp_harry: {
    npcId: 'npc_hp_harry',
    knownEraIds: ['era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['harry_potter', 'godrics_hollow', 'dua_phep', 'gryffindor', 'slytherin'],
    accessibleSourceIds: ['Trải nghiệm cá nhân', 'Ký ức tại Hogwarts'],
    witnessedEventIds: ['hevt_godrics_hollow_night', 'hevt_chamber_secrets_echo'],
    misconceptionByEntityId: {
      lore_world_moonshadow_origin:
        'Mình chỉ nghe mọi người đồn Hồ Gương Đen có mạch phép cổ lắm, nhưng thú thật mình chưa từng đọc hết các bia đá đó.',
    },
    guardedEntityIds: {
      lore_char_harry_potter: {
        minTrust: 30,
        refusalLine: 'Thật ra mình không thích nói nhiều về vết sẹo hay đêm năm 1981 với người chưa quen thân.',
      },
    },
    biasNote: 'Chân thành, dựa vào trải nghiệm sống hơn là sách vở hàn lâm.',
  },
  npc_hp_ron: {
    npcId: 'npc_hp_ron',
    knownEraIds: ['era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['gryffindor', 'tin_don', 'thi_tran', 'harry_potter', 'dao_luat'],
    accessibleSourceIds: ['Truyền khẩu gia đình Weasley', 'Tin đồn học sinh'],
    witnessedEventIds: ['hevt_chamber_secrets_echo'],
    misconceptionByEntityId: {
      lore_world_unverified_seventh_lock:
        'Nghe mấy anh khóa trên kể ổ khóa thứ bảy từng bị mở hé năm 1228 thật đấy, dù chẳng ai chụp lại được.',
      lore_loc_mirror_vault:
        'Người ta hay đồn tầng hai có căn hầm quái vật, nghe rợn cả gáy chứ thực hư thế nào mình chịu.',
    },
    guardedEntityIds: {},
    biasNote: 'Hay truyền đạt lại truyền thuyết dân gian và lời đồn học đường với thái độ nhiệt tình.',
  },
  npc_hp_draco: {
    npcId: 'npc_hp_draco',
    knownEraIds: ['era_medieval_founders', 'era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['slytherin', 'tu_dai_sang_lap', 'dao_luat', 'snape'],
    accessibleSourceIds: ['Gia phả Malfoy', 'Truyền thống Slytherin'],
    witnessedEventIds: [],
    misconceptionByEntityId: {
      lore_char_four_founders:
        'Trong nhà tôi luôn dạy Salazar Slytherin là người duy nhất nhìn xa trông rộng khi phản đối thu nhận học sinh ngoài giới.',
    },
    guardedEntityIds: {},
    biasNote: 'Thiên vị góc nhìn thuần huyết và truyền thống Slytherin.',
  },
  npc_hp_luna: {
    npcId: 'npc_hp_luna',
    knownEraIds: ['era_ancient_starlight', 'era_current_player_term', 'era_undiscovered_starfall_rift'],
    knownTopicTags: ['ho_guong_den', 'nguyet_toc', 'thanh_dia', 'ma_luc', 'bi_an'],
    accessibleSourceIds: ['Quan sát mặt hồ đêm trăng', 'Ghi chép sinh vật hiếm'],
    witnessedEventIds: ['hevt_starfall_ward_convergence'],
    misconceptionByEntityId: {},
    guardedEntityIds: {},
    biasNote: 'Nhạy cảm với hiện tượng kỳ lạ và các truyền thuyết ít người tin.',
  },
  npc_hp_cedric: {
    npcId: 'npc_hp_cedric',
    knownEraIds: ['era_medieval_founders', 'era_current_player_term'],
    knownTopicTags: ['hoc_vien', 'dai_sanh', 'an_ninh', 'thi_tran'],
    accessibleSourceIds: ['Truyền thống Hufflepuff & Sinh hoạt chung'],
    witnessedEventIds: [],
    misconceptionByEntityId: {},
    guardedEntityIds: {},
    biasNote: 'Công bằng, thận trọng, không phóng đại sự kiện.',
  },
  npc_hp_hagrid: {
    npcId: 'npc_hp_hagrid',
    knownEraIds: ['era_ancient_starlight', 'era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['thien_nhien', 'ho_guong_den', 'godrics_hollow', 'harry_potter'],
    accessibleSourceIds: ['Kinh nghiệm Đại Ngàn Sương Mù', 'Ký ức năm 1981'],
    witnessedEventIds: ['hevt_godrics_hollow_night'],
    misconceptionByEntityId: {},
    guardedEntityIds: {},
    biasNote: 'Ấm áp, nhớ rõ sinh vật và khoảnh khắc đưa Harry rời Thung lũng Godric.',
  },
  npc_hp_ollivander: {
    npcId: 'npc_hp_ollivander',
    knownEraIds: ['era_medieval_founders', 'era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['dua_phep', 'phuong_hoang', 'sach_co', 'ollivander', 'harry_potter', 'dao_luat'],
    accessibleSourceIds: ['Sổ Cái Đũa Phép Gia Tộc Ollivander'],
    witnessedEventIds: ['hevt_statute_of_secrecy'],
    misconceptionByEntityId: {},
    guardedEntityIds: {
      lore_world_wandlore_twin_cores: {
        minTrust: 25,
        refusalLine: 'Chuyện về cặp lõi lông phượng hoàng song sinh rất nhạy cảm — ta chỉ giải thích sâu cho những ai thật lòng trân trọng nghệ thuật đũa phép.',
      },
    },
    biasNote: 'Am hiểu sâu lịch sử chế tác đũa phép từ năm 382 TCN.',
  },
  npc_hp_rosmerta: {
    npcId: 'npc_hp_rosmerta',
    knownEraIds: ['era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['thi_tran', 'pho_den', 'tin_don', 'hoi_phuong_hoang', 'o_khoa_thu_bay'],
    accessibleSourceIds: ['Quán Lò Sưởi Ấm', 'Tin tức thương nhân Phố Đèn Hổ Phách'],
    witnessedEventIds: ['hevt_starfall_ward_convergence'],
    misconceptionByEntityId: {},
    guardedEntityIds: {
      lore_org_order_phoenix: {
        minTrust: 30,
        refusalLine: 'Khách vào quán thì nhiều, nhưng có những cái tên thời chiến mà dì không thể nhắc với người mới quen.',
      },
    },
    biasNote: 'Nắm rất rõ tin tức dân gian thị trấn nhưng kín kẽ với chuyện thời chiến.',
  },
  npc_orig_minh_nhat: {
    npcId: 'npc_orig_minh_nhat',
    knownEraIds: ['era_ancient_starlight', 'era_medieval_founders', 'era_current_player_term'],
    knownTopicTags: ['co_ngu', 'minh_nhat', 'giao_thoa', 'ham_guong', 'chuong_bac', 'hoi_nghien_cuu'],
    accessibleSourceIds: ['Bản chép cổ ngữ Đông–Tây', 'Chiếc Trâm Đồng gia truyền'],
    witnessedEventIds: ['hevt_silver_bell_awakening'],
    misconceptionByEntityId: {},
    guardedEntityIds: {
      lore_art_east_west_brooch: {
        minTrust: 25,
        refusalLine: 'Mặt sau chiếc trâm đồng là kỷ vật gia đình, mình chưa thể cho người ngoài xem kỹ lúc này.',
      },
      lore_char_merlin_mentor: {
        minTrust: 20,
        refusalLine: 'Giả thuyết về chữ ký hiền giả phương Đông vẫn đang kiểm chứng, khi thân hơn mình sẽ cho bạn xem bản đối chiếu.',
      },
    },
    biasNote: 'Kiên nhẫn, đối chiếu cẩn trọng từng ký tự giữa văn hóa Đông và Tây.',
  },
  npc_orig_huyen_trang: {
    npcId: 'npc_orig_huyen_trang',
    knownEraIds: ['era_ancient_starlight', 'era_current_player_term', 'era_undiscovered_starfall_rift'],
    knownTopicTags: ['nguyet_toc', 'khoi_nguyen', 'ho_guong_den', 'thanh_dia', 'ma_luc'],
    accessibleSourceIds: ['Báo cáo thực địa Đại Ngàn', 'Bản rập bia đá Đền Cổ'],
    witnessedEventIds: [],
    misconceptionByEntityId: {},
    guardedEntityIds: {},
    biasNote: 'Chuyên khảo cổ thực địa, luôn phân biệt giả thuyết khảo cổ với kết luận chắc chắn.',
  },
  npc_orig_ba_lan: {
    npcId: 'npc_orig_ba_lan',
    knownEraIds: ['era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['sach_co', 'doc_duoc', 'thi_tran', 'dao_luat'],
    accessibleSourceIds: ['Tiệm Sách Da Cổ & Thảo Mộc', 'Sổ buôn bán thị trấn'],
    witnessedEventIds: [],
    misconceptionByEntityId: {},
    guardedEntityIds: {},
    biasNote: 'Thực tế, am hiểu nguồn gốc sách cũ và thảo dược.',
  },
  npc_orig_kael_thorne: {
    npcId: 'npc_orig_kael_thorne',
    knownEraIds: ['era_modern_shadows', 'era_current_player_term'],
    knownTopicTags: ['an_ninh', 'giam_sat', 'hem_thi_tham', 'niem_phong', 'chuong_bac'],
    accessibleSourceIds: ['Hồ sơ Hội Giám Sát Cổ Ngữ'],
    witnessedEventIds: ['hevt_starfall_ward_convergence'],
    misconceptionByEntityId: {},
    guardedEntityIds: {
      lore_loc_whisper_alley: {
        minTrust: 25,
        refusalLine: 'Con Hẻm Thì Thầm đang trong diện theo dõi nghiệp vụ, tôi không thể tiết lộ manh mối đầu mối buôn cổ vật.',
      },
    },
    biasNote: 'Cảnh giác cao, nói ngắn gọn, chỉ chia sẻ hồ sơ điều tra khi đủ tin tưởng.',
  },
  npc_orig_elara_voss: {
    npcId: 'npc_orig_elara_voss',
    knownEraIds: ['era_ancient_starlight', 'era_current_player_term', 'era_undiscovered_starfall_rift'],
    knownTopicTags: ['elara', 'la_ban', 'thanh_dia', 'nguyet_toc', 'bi_an'],
    accessibleSourceIds: ['Nhật ký thám hiểm Elara Voss', 'Nửa chiếc la bàn cộng hưởng'],
    witnessedEventIds: [],
    misconceptionByEntityId: {},
    guardedEntityIds: {
      lore_art_elara_broken_compass: {
        minTrust: 25,
        refusalLine: 'Di vật của sư phụ tôi không chỉ là món đồ đồng cũ — hãy cùng nhau đi sâu hơn vào Đại Ngàn trước đã.',
      },
    },
    biasNote: 'Chậm mở lòng, chỉ tin người thực sự dám bước vào vùng sương mù cổ.',
  },
};

export function evaluateNpcLoreQuery(input: {
  npc: NPCStaticProfile;
  memory: NPCMemoryContainer | undefined;
  trustScore: number;
  targetEntry?: LoreEntryRecord;
  targetEvent?: HistoricalEventRecord;
}): NPCLoreAnswer {
  const entityId = input.targetEntry?.entityId ?? input.targetEvent?.eventId ?? 'unknown';
  const tags = input.targetEntry?.tags ?? [];
  const eraId = input.targetEntry?.eraId ?? input.targetEvent?.eraId ?? '';
  const verificationStatus =
    input.targetEntry?.verificationStatus ?? input.targetEvent?.verificationStatus ?? 'UNKNOWN';
  const secretTier = input.targetEntry?.secretTier ?? input.targetEvent?.secretTier ?? 'public';
  const title = input.targetEntry?.title ?? input.targetEvent?.title ?? entityId;

  const scope = NPC_HISTORICAL_SCOPES[input.npc.npcId];
  if (!scope) {
    return {
      npcId: input.npc.npcId,
      npcName: input.npc.fullName,
      entityId,
      knowsAboutSubject: false,
      reliability: 'unknown',
      answerText: `${input.npc.fullName} lắc đầu: "Tôi không có tư liệu hay ký ức đáng tin cậy nào về chủ đề '${title}'."`,
      aiPolished: false,
    };
  }

  // 1. Check guarded secret first (never leak without trust)
  const guard = scope.guardedEntityIds[entityId];
  if (guard && input.trustScore < guard.minTrust) {
    return {
      npcId: input.npc.npcId,
      npcName: input.npc.fullName,
      entityId,
      knowsAboutSubject: true,
      reliability: 'withheld_secret',
      answerText: `${input.npc.fullName} giữ vẻ dè dặt: "${guard.refusalLine}" (Cần Tin cậy >= ${guard.minTrust}, hiện tại ${input.trustScore}).`,
      aiPolished: false,
    };
  }

  // 2. Check NPC misconception (inaccurate belief)
  const misconception = scope.misconceptionByEntityId[entityId];
  if (misconception) {
    return {
      npcId: input.npc.npcId,
      npcName: input.npc.fullName,
      entityId,
      knowsAboutSubject: true,
      reliability: 'misinformed',
      answerText: `${input.npc.fullName} kể theo góc nhìn chưa kiểm chứng: "${misconception}"`,
      aiPolished: false,
      unlockedDiscoveryState: 'known',
      referencedSource: scope.accessibleSourceIds[0],
    };
  }

  // 3. Check witnessed / direct linked / memory / era+topic overlap
  const isWitnessed =
    Boolean(input.targetEvent && scope.witnessedEventIds.includes(input.targetEvent.eventId)) ||
    Boolean(input.targetEntry?.linkedNpcId === input.npc.npcId) ||
    Boolean(input.targetEvent?.participantEntityIds.includes(input.npc.npcId));

  const hasEra = scope.knownEraIds.includes(eraId);
  const tagOverlap = tags.some((t) => scope.knownTopicTags.includes(t));
  const memoryMatches =
    input.memory?.semantic.some((m) =>
      tags.some((t) => m.topic.toLowerCase().includes(t) || m.fact.toLowerCase().includes(t))
    ) ?? false;

  if (!isWitnessed && !tagOverlap && !memoryMatches && !guard) {
    return {
      npcId: input.npc.npcId,
      npcName: input.npc.fullName,
      entityId,
      knowsAboutSubject: false,
      reliability: 'unknown',
      answerText: `${input.npc.fullName} thành thật trả lời: "Lĩnh vực này nằm ngoài những gì tôi từng nghiên cứu hay chứng kiến (${title})."`,
      aiPolished: false,
    };
  }

  // 4. Rumored or legendary topics stay non-verified even when known
  if (verificationStatus === 'RUMORED' || verificationStatus === 'LEGENDARY') {
    const summary = input.targetEntry?.shortSummary ?? input.targetEvent?.summary ?? '';
    return {
      npcId: input.npc.npcId,
      npcName: input.npc.fullName,
      entityId,
      knowsAboutSubject: true,
      reliability: 'rumor_or_legend',
      answerText: `${input.npc.fullName} nhấn mạnh: "Đây là điều người ta hay truyền tai hoặc kể như truyền thuyết — ${summary}"`,
      aiPolished: false,
      unlockedDiscoveryState: 'read_unverified',
      referencedSource: scope.accessibleSourceIds[0],
    };
  }

  // 5. Authoritative vs partial memory
  const secretSuffix =
    secretTier !== 'public' && (!guard || input.trustScore >= guard.minTrust)
      ? input.targetEntry?.secretContent
        ? ` Chi tiết kín: ${input.targetEntry.secretContent}`
        : input.targetEvent?.secretDetail
          ? ` Chi tiết kín: ${input.targetEvent.secretDetail}`
          : ''
      : '';

  const baseBody = input.targetEntry?.body ?? input.targetEvent?.recordedProgression ?? '';
  const summaryText = input.targetEntry?.shortSummary ?? input.targetEvent?.summary ?? '';

  if (isWitnessed || (hasEra && tagOverlap)) {
    const unlockedState: PlayerDiscoveryState =
      secretTier === 'secret' && secretSuffix
        ? 'discovered_suppressed'
        : verificationStatus === 'VERIFIED' || verificationStatus === 'DOCUMENTED'
          ? 'known'
          : 'read_unverified';
    return {
      npcId: input.npc.npcId,
      npcName: input.npc.fullName,
      entityId,
      knowsAboutSubject: true,
      reliability: 'authoritative',
      answerText: `${input.npc.fullName} chia sẻ dựa trên ${scope.accessibleSourceIds[0] ?? 'hiểu biết cá nhân'}: "${summaryText} ${baseBody.slice(0, 220)}${baseBody.length > 220 ? '...' : ''}${secretSuffix}"`,
      aiPolished: false,
      unlockedDiscoveryState: unlockedState,
      referencedSource: scope.accessibleSourceIds[0],
    };
  }

  return {
    npcId: input.npc.npcId,
    npcName: input.npc.fullName,
    entityId,
    knowsAboutSubject: true,
    reliability: 'partial_memory',
    answerText: `${input.npc.fullName} nhớ lại một phần: "${summaryText}"`,
    aiPolished: false,
    unlockedDiscoveryState: 'known',
    referencedSource: scope.accessibleSourceIds[0],
  };
}
