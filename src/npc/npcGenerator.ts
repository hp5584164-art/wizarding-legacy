import {
  EYE_COLOR_OPTIONS,
  FACE_SHAPE_OPTIONS,
  HAIR_COLOR_OPTIONS,
  HAIR_STYLE_OPTIONS,
  MARK_OPTIONS,
  OUTFIT_OPTIONS,
  SKIN_TONE_OPTIONS,
  VIBE_OPTIONS,
} from '../character/characterCatalog';
import { createSeededRng } from '../character/characterRandomizer';
import {
  NPC_SCHEMA_VERSION,
  type NPCGroup,
  type NPCPersonalityNumeric,
  type NPCScheduleSlot,
  type NPCStaticProfile,
} from '../types/npc';
import type { MagicLineageType } from '../types/character';
import { getLocationById } from '../world/worldCatalog';

const FIRST_NAMES_VN_AND_INTL = [
  'Gia Bảo',
  'Khánh Linh',
  'Thảo Vy',
  'Hoàng Nam',
  'Tuấn Kiệt',
  'Bảo Ngọc',
  'Clara',
  'Sebastian',
  'Rowan',
  'Lyra',
  'Alistair',
  'Hannah',
];

const LAST_NAMES_MIXED = [
  'Phạm',
  'Đặng',
  'Bùi',
  'Hoàng',
  'Abbott',
  'Macmillan',
  'Finnigan',
  'Greengrass',
  'Patil',
  'Wood',
];

const HOUSES_BY_STUDENT = [
  'Nhà Gryffindor',
  'Nhà Ravenclaw',
  'Nhà Hufflepuff',
  'Nhà Slytherin',
];

const LINEAGES: MagicLineageType[] = [
  'wizarding_family',
  'no_magic_tradition',
  'mixed_heritage',
  'raised_by_others',
];

const LIKES_POOL = [
  'Đọc sách bên ánh nến',
  'Chăm sóc cây thuốc nhỏ',
  'Ghi nhật ký thời tiết',
  'Trà gừng nóng mùa mưa',
  'Thảo luận chiến thuật bùa chú',
  'Đi dạo quanh hồ lúc bình minh',
];

const DISLIKES_POOL = [
  'Sự ồn ào vô cớ',
  'Kẻ bắt nạt người mới',
  'Sự cẩu thả nguy hiểm',
  'Lời hứa suông không thực hiện',
];

const FEARS_POOL = [
  'Bị cô lập giữa chốn đông người',
  'Mất kiểm soát ma lực trong tình huống khẩn cấp',
  'Làm người tin tưởng mình thất vọng',
];

const SECRETS_POOL = [
  'Đang âm thầm giữ một chiếc chìa khóa đồng khắc số la mã chưa rõ mở cánh cửa nào.',
  'Từng nghe thấy tiếng chuông vọng lên từ Tháp Quan Sát vào một đêm không có gió.',
  'Đang viết dở một cuốn sổ ghi chép lại các lối tắt an toàn trong khuôn viên.',
];

function pick<T>(rng: () => number, items: readonly T[]): T {
  const idx = Math.floor(rng() * items.length);
  return items[Math.min(idx, items.length - 1)];
}

function clampScore(val: number): number {
  return Math.max(10, Math.min(95, Math.round(val)));
}

export interface NPCGenerationOptions {
  group?: NPCGroup;
  seedInput?: string;
  existingIds?: Set<string>;
}

export interface NPCValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateNPCProfileConsistency(npc: NPCStaticProfile): NPCValidationResult {
  const errors: string[] = [];

  if (!npc.npcId || npc.npcId.trim().length < 3) {
    errors.push('Thiếu npcId hợp lệ.');
  }
  if (!npc.fullName || npc.fullName.trim().length < 2) {
    errors.push('Thiếu tên đầy đủ.');
  }
  if (npc.group === 'student' && (npc.age < 11 || npc.age > 19)) {
    errors.push(`Học sinh phải ở độ tuổi 11–19 (hiện tại: ${npc.age}).`);
  }
  if (npc.group === 'teacher' && npc.age < 24) {
    errors.push(`Giáo viên phải từ 24 tuổi trở lên (hiện tại: ${npc.age}).`);
  }
  if (!getLocationById(npc.homeLocationId)) {
    errors.push(`homeLocationId không tồn tại trong bản đồ: ${npc.homeLocationId}.`);
  }
  if (npc.defaultSchedules.length === 0) {
    errors.push('NPC chưa có lịch trình hoạt động mặc định.');
  } else {
    for (const slot of npc.defaultSchedules) {
      if (!getLocationById(slot.targetLocationId)) {
        errors.push(`Lịch trình ${slot.slotId} trỏ tới địa điểm không hợp lệ: ${slot.targetLocationId}.`);
      }
      if (slot.startHour < 0 || slot.endHour > 24 || slot.startHour >= slot.endHour) {
        errors.push(`Khung giờ lịch trình ${slot.slotId} không hợp lệ (${slot.startHour}–${slot.endHour}).`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function buildScheduleForGroup(
  rng: () => number,
  group: NPCGroup,
  npcId: string
): { homeLocationId: string; schedules: NPCScheduleSlot[] } {
  if (group === 'student') {
    const studySpot = pick(rng, ['loc_acad_library', 'loc_acad_practice_hall', 'loc_acad_greenhouse']);
    return {
      homeLocationId: 'loc_acad_dorm_commons',
      schedules: [
        { slotId: `${npcId}_s1`, startHour: 0, endHour: 6, dayType: 'all', activity: 'sleeping', targetLocationId: 'loc_acad_dorm_commons', description: 'Nghỉ ngơi tại Ký túc xá', priority: 90, interruptible: false },
        { slotId: `${npcId}_s2`, startHour: 6, endHour: 8, dayType: 'all', activity: 'eating', targetLocationId: 'loc_acad_dining', description: 'Ăn sáng tại Nhà ăn', priority: 75, interruptible: true },
        { slotId: `${npcId}_s3`, startHour: 8, endHour: 13, dayType: 'weekday', activity: 'studying', targetLocationId: 'loc_acad_classrooms', description: 'Nghe giảng buổi sáng', priority: 84, interruptible: false },
        { slotId: `${npcId}_s4`, startHour: 13, endHour: 18, dayType: 'all', activity: 'practicing', targetLocationId: studySpot, description: 'Tự học và thực hành', priority: 76, interruptible: true },
        { slotId: `${npcId}_s5`, startHour: 9, endHour: 13, dayType: 'weekend', activity: 'talking', targetLocationId: 'loc_town_square', description: 'Dạo Quảng trường cuối tuần', priority: 70, interruptible: true },
        { slotId: `${npcId}_s6`, startHour: 18, endHour: 24, dayType: 'all', activity: 'resting', targetLocationId: 'loc_acad_dorm_commons', description: 'Sinh hoạt tối tại ký túc xá', priority: 84, interruptible: true },
      ],
    };
  }

  if (group === 'teacher') {
    const classRoom = pick(rng, ['loc_acad_classrooms', 'loc_acad_practice_hall', 'loc_acad_greenhouse']);
    return {
      homeLocationId: 'loc_acad_faculty_wing',
      schedules: [
        { slotId: `${npcId}_t1`, startHour: 0, endHour: 6, dayType: 'all', activity: 'sleeping', targetLocationId: 'loc_acad_faculty_wing', description: 'Nghỉ tại khu giáo viên', priority: 90, interruptible: false },
        { slotId: `${npcId}_t2`, startHour: 6, endHour: 9, dayType: 'all', activity: 'eating', targetLocationId: 'loc_acad_great_hall', description: 'Dùng bữa sáng', priority: 80, interruptible: true },
        { slotId: `${npcId}_t3`, startHour: 9, endHour: 16, dayType: 'weekday', activity: 'teaching', targetLocationId: classRoom, description: 'Giảng dạy chuyên môn', priority: 92, interruptible: false },
        { slotId: `${npcId}_t4`, startHour: 16, endHour: 20, dayType: 'all', activity: 'studying', targetLocationId: 'loc_acad_library', description: 'Nghiên cứu giáo trình', priority: 78, interruptible: true },
        { slotId: `${npcId}_t5`, startHour: 20, endHour: 24, dayType: 'all', activity: 'resting', targetLocationId: 'loc_acad_faculty_wing', description: 'Làm việc riêng tại văn phòng', priority: 85, interruptible: true },
      ],
    };
  }

  if (group === 'merchant' || group === 'townsfolk') {
    const shopLoc = pick(rng, ['loc_town_magic_shop', 'loc_town_bookstore', 'loc_town_market']);
    return {
      homeLocationId: 'loc_town_residential',
      schedules: [
        { slotId: `${npcId}_m1`, startHour: 0, endHour: 6, dayType: 'all', activity: 'sleeping', targetLocationId: 'loc_town_residential', description: 'Nghỉ ngơi tại nhà', priority: 90, interruptible: false },
        { slotId: `${npcId}_m2`, startHour: 6, endHour: 8, dayType: 'all', activity: 'working', targetLocationId: 'loc_town_square', description: 'Chuẩn bị hàng buổi sáng', priority: 75, interruptible: true },
        { slotId: `${npcId}_m3`, startHour: 8, endHour: 18, dayType: 'all', activity: 'working', targetLocationId: shopLoc, description: 'Buôn bán và gặp gỡ khách', priority: 88, interruptible: true },
        { slotId: `${npcId}_m4`, startHour: 18, endHour: 22, dayType: 'all', activity: 'talking', targetLocationId: 'loc_town_tavern', description: 'Dùng bữa và trò chuyện tối', priority: 74, interruptible: true },
        { slotId: `${npcId}_m5`, startHour: 22, endHour: 24, dayType: 'all', activity: 'resting', targetLocationId: 'loc_town_residential', description: 'Về nhà nghỉ đêm', priority: 88, interruptible: false },
      ],
    };
  }

  // researcher, independent_wizard, academy_staff, organization_member
  const fieldLoc = pick(rng, ['loc_nat_meadow', 'loc_nat_lake', 'loc_acad_observatory', 'loc_acad_courtyard']);
  return {
    homeLocationId: 'loc_town_inn',
    schedules: [
      { slotId: `${npcId}_r1`, startHour: 0, endHour: 6, dayType: 'all', activity: 'sleeping', targetLocationId: 'loc_town_inn', description: 'Nghỉ ngơi tại Nhà Nghỉ Lữ Khách', priority: 88, interruptible: false },
      { slotId: `${npcId}_r2`, startHour: 6, endHour: 12, dayType: 'all', activity: 'exploring', targetLocationId: fieldLoc, description: 'Khảo sát thực địa buổi sáng', priority: 80, interruptible: true },
      { slotId: `${npcId}_r3`, startHour: 12, endHour: 18, dayType: 'all', activity: 'studying', targetLocationId: 'loc_acad_library', description: 'Ghi chép tài liệu tại Thư viện', priority: 78, interruptible: true },
      { slotId: `${npcId}_r4`, startHour: 18, endHour: 22, dayType: 'all', activity: 'resting', targetLocationId: 'loc_town_teahouse', description: 'Thư giãn tại Quán Trà Hoa Đêm', priority: 75, interruptible: true },
      { slotId: `${npcId}_r5`, startHour: 22, endHour: 24, dayType: 'all', activity: 'resting', targetLocationId: 'loc_town_inn', description: 'Trở về phòng trọ', priority: 86, interruptible: true },
    ],
  };
}

/**
 * Bộ tạo NPC ngẫu nhiên có kiểm soát bằng Seed.
 * Đảm bảo ID duy nhất, không trùng tên dựa vào ID, nhất quán tuổi/vai trò/lịch trình.
 */
export function generateSeededNPC(options: NPCGenerationOptions = {}): NPCStaticProfile {
  const seed =
    options.seedInput && options.seedInput.trim().length > 0
      ? options.seedInput.trim()
      : `NPC-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  const rng = createSeededRng(seed);
  const groups: NPCGroup[] = [
    'student',
    'townsfolk',
    'merchant',
    'researcher',
    'independent_wizard',
    'teacher',
    'academy_staff',
    'organization_member',
  ];
  const group: NPCGroup = options.group ?? pick(rng, groups);

  let suffix = 0;
  let npcId = `npc_gen_${seed.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 12)}`;
  if (!npcId || npcId === 'npc_gen_') {
    npcId = `npc_gen_${Math.floor(rng() * 100000)}`;
  }
  while (options.existingIds?.has(npcId)) {
    suffix += 1;
    npcId = `npc_gen_${seed.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 10)}_${suffix}`;
  }

  const gender = rng() > 0.5 ? 'Nữ' : 'Nam';
  const pronouns = gender === 'Nữ' ? 'Cô ấy / Nàng' : 'Cậu ấy / Anh ấy';
  const lastName = pick(rng, LAST_NAMES_MIXED);
  const firstName = pick(rng, FIRST_NAMES_VN_AND_INTL);
  const fullName = `${lastName} ${firstName}`;
  const nickname = firstName.split(' ').slice(-1)[0];

  let age = 14;
  if (group === 'student') {
    age = 11 + Math.floor(rng() * 7); // 11..17
  } else if (group === 'teacher') {
    age = 28 + Math.floor(rng() * 35); // 28..62
  } else {
    age = 20 + Math.floor(rng() * 38); // 20..57
  }

  const birthYear = 2025 - age;
  const birthMonth = String(1 + Math.floor(rng() * 12)).padStart(2, '0');
  const birthDay = String(1 + Math.floor(rng() * 28)).padStart(2, '0');
  const birthDate = `${birthYear}-${birthMonth}-${birthDay}`;

  const houseOrAffiliation =
    group === 'student'
      ? pick(rng, HOUSES_BY_STUDENT)
      : group === 'teacher' || group === 'academy_staff'
        ? 'Học Viện Ánh Trăng Đen'
        : group === 'researcher'
          ? 'Hội Nghiên Cứu Nguyệt Ảnh'
          : 'Thị Trấn Phố Đèn Hổ Phách';

  const roleTitle =
    group === 'student'
      ? `Học sinh Năm ${Math.max(1, age - 10)}`
      : group === 'teacher'
        ? 'Giảng viên trợ giảng'
        : group === 'merchant'
          ? 'Thương nhân địa phương'
          : group === 'researcher'
            ? 'Học giả thực địa'
            : 'Cư dân & Lữ khách phép thuật';

  const lineage = pick(rng, LINEAGES);
  const scores: NPCPersonalityNumeric = {
    sociability: clampScore(30 + rng() * 60),
    confidence: clampScore(30 + rng() * 60),
    curiosity: clampScore(35 + rng() * 60),
    empathy: clampScore(35 + rng() * 55),
    ambition: clampScore(25 + rng() * 65),
    patience: clampScore(30 + rng() * 60),
    honesty: clampScore(45 + rng() * 50),
    aggressiveness: clampScore(12 + rng() * 45),
    cautiousness: clampScore(30 + rng() * 60),
    loyalty: clampScore(45 + rng() * 50),
  };

  const dominantTraits: string[] = [];
  if (scores.curiosity >= 65) dominantTraits.push('Ham tìm tòi');
  if (scores.empathy >= 65) dominantTraits.push('Biết lắng nghe');
  if (scores.sociability >= 65) dominantTraits.push('Cởi mở');
  if (scores.cautiousness >= 65) dominantTraits.push('Thận trọng');
  if (dominantTraits.length === 0) dominantTraits.push('Điềm đạm', 'Tự lập');

  const schedulePlan = buildScheduleForGroup(rng, group, npcId);
  const overallLevel = group === 'student' ? 1 + Math.floor(rng() * 5) : 4 + Math.floor(rng() * 8);

  const profile: NPCStaticProfile = {
    schemaVersion: NPC_SCHEMA_VERSION,
    npcId,
    fullName,
    nickname,
    gender,
    pronouns,
    age,
    birthDate,
    lineage,
    familyBackground:
      lineage === 'wizarding_family'
        ? 'Gia đình có truyền thống nghề phép thuật hiền hòa nhiều thế hệ.'
        : 'Trưởng thành giữa giao thoa bình dị của đời thường và thế giới phép thuật.',
    group,
    loreOrigin: 'generated_wl',
    houseOrAffiliation,
    roleTitle,
    homeLocationId: schedulePlan.homeLocationId,
    appearance: {
      hairStyle: pick(rng, HAIR_STYLE_OPTIONS).value,
      hairColor: pick(rng, HAIR_COLOR_OPTIONS).value,
      eyeColor: pick(rng, EYE_COLOR_OPTIONS).value,
      skinTone: pick(rng, SKIN_TONE_OPTIONS).value,
      faceShape: pick(rng, FACE_SHAPE_OPTIONS).value,
      heightCategory: 'average',
      bodyBuild: 'balanced',
      distinguishingMark: pick(rng, MARK_OPTIONS).value,
      outfitStyle:
        group === 'student'
          ? 'academy_robe'
          : group === 'teacher'
            ? 'tailored_coat'
            : pick(rng, OUTFIT_OPTIONS).value,
      overallVibe: pick(rng, VIBE_OPTIONS).value,
      customDescription: '',
      portraitConfig: { mode: 'procedural_svg', customPortraitUrl: null },
    },
    visualAssets: {
      portraitMode: 'procedural_svg',
      thumbnailRef: `svg://npc/${npcId}/thumb`,
      profileImageRef: `svg://npc/${npcId}/profile`,
      fullBodyRef: `svg://npc/${npcId}/full_body`,
    },
    capabilities: {
      overallLevel,
      specialty:
        group === 'student'
          ? 'Bùa chú cơ bản & Thảo dược'
          : 'Kỹ năng đời sống & Phòng hộ',
      signatureSpellOrSkill: 'Bùa chiếu sáng ổn định',
      staminaMax: 100,
    },
    personality: {
      scores,
      dominantTraits,
      speakingStyle:
        scores.sociability >= 60
          ? 'Thân thiện, dễ bắt chuyện và hay hỏi thăm nhẹ nhàng.'
          : 'Điềm tĩnh, ngắn gọn nhưng giữ phép lịch sự.',
      evolutionLog: [],
    },
    likes: [pick(rng, LIKES_POOL), pick(rng, LIKES_POOL)],
    dislikes: [pick(rng, DISLIKES_POOL)],
    fears: [pick(rng, FEARS_POOL)],
    weaknesses: ['Đôi khi hơi do dự trước lựa chọn đột ngột.'],
    habits: ['Hay dừng lại quan sát bảng thông báo hoặc đồng hồ đá.'],
    personalViews: 'Mỗi ngày bình an cũng cần được giữ gìn bằng sự tử tế.',
    publicBio: `${fullName} (${roleTitle}) sinh hoạt quanh ${houseOrAffiliation}.`,
    discoveredFacts: [
      `${nickname} thường có mặt tại các điểm quen thuộc theo giờ sinh hoạt cố định.`,
    ],
    privateNotes: `Được khởi tạo từ seed ${seed}.`,
    secretText: pick(rng, SECRETS_POOL),
    secretImportanceHint: 'Chi tiết nhỏ có thể mở ra manh mối mới sau này.',
    defaultSchedules: schedulePlan.schedules,
    starterGoals: [
      {
        goalId: `g_${npcId}_1`,
        horizon: 'short_term',
        title: 'Hoàn thành nhịp sinh hoạt và kết bạn mới',
        description: 'Gắn kết thêm với mọi người tại khu vực sinh hoạt.',
        targetLocationId: schedulePlan.schedules[2]?.targetLocationId ?? 'loc_acad_courtyard',
        progress: 25,
        status: 'active',
        completionCondition: 'Có ít nhất 2 cuộc trò chuyện thân thiện.',
        priority: 68,
      },
    ],
    starterSemanticFacts: [
      {
        topic: 'doi_song',
        fact: `${houseOrAffiliation} có nhiều góc yên tĩnh vào đầu giờ sáng.`,
        confidence: 80,
        source: 'Quan sát thường nhật',
      },
    ],
    createdAt: new Date().toISOString(),
    seedUsed: seed,
  };

  return profile;
}
