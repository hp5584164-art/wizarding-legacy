import type {
  CharacterDraft,
  MagicLineageType,
  SocialStandingType,
  WizardCharacter,
} from '../types/character';
import {
  BUILD_OPTIONS,
  EYE_COLOR_OPTIONS,
  FACE_SHAPE_OPTIONS,
  GENDER_OPTIONS,
  HAIR_COLOR_OPTIONS,
  HAIR_STYLE_OPTIONS,
  HEIGHT_OPTIONS,
  MAGIC_LINEAGE_OPTIONS,
  MARK_OPTIONS,
  OUTFIT_OPTIONS,
  PRONOUN_OPTIONS,
  REGION_OPTIONS,
  SKIN_TONE_OPTIONS,
  SOCIAL_STANDING_OPTIONS,
  VIBE_OPTIONS,
} from './characterCatalog';

function hashSeed(seedText: string): number {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createSeededRng(seedText: string): () => number {
  let state = hashSeed(seedText) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  const idx = Math.floor(rng() * items.length);
  return items[Math.min(idx, items.length - 1)];
}

const SAMPLE_FIRST_NAMES = [
  'Thiên Ân',
  'Minh Khuê',
  'Lâm Phong',
  'Hạ Băng',
  'Gia Huy',
  'Ngọc Diệp',
  'Alistair',
  'Seraphina',
  'Evelyn',
  'Cassian',
];

const SAMPLE_SURNAMES = [
  'Vũ',
  'Trần',
  'Nguyễn',
  'Vandenberg',
  'Blackthorne',
  'Hawthorne',
  'Ashford',
  'Lê',
];

const SAMPLE_NICKNAMES = [
  'Ánh Trăng',
  'Cú Đêm',
  'Tia Lửa',
  'Họa Mi',
  'Lá Phong',
  'Sao Băng',
];

const UPBRINGING_BY_STANDING: Record<SocialStandingType, string[]> = {
  high_status: [
    'Trang viên đá trắng nhìn ra thung lũng sương mù',
    'Khu phố cổ nhiều thư viện tư nhân và tháp đồng hồ',
  ],
  ordinary: [
    'Thị trấn ven sông yên bình với tiệm sách nhỏ',
    'Ngôi nhà gỗ ấm cúng gần rừng thông ngoại ô',
  ],
  hardship: [
    'Khu xóm thợ cảng quanh năm gió biển lạnh buốt',
    'Căn gác nhỏ phía trên tiệm sửa đồng hồ cũ kỹ',
  ],
  ancient_secret: [
    'Ngôi nhà cổ có tầng hầm khóa kín từ nhiều thế hệ',
    'Ấp nhỏ bên rìa khu rừng ít người qua lại',
  ],
};

const FAMILY_NOTE_BY_LINEAGE: Record<
  MagicLineageType,
  Record<SocialStandingType, string[]>
> = {
  wizarding_family: {
    high_status: [
      'Gia tộc có truyền thống nghiên cứu cổ ngữ và chế tác dược liệu nhiều đời.',
    ],
    ordinary: [
      'Gia đình phù thủy bình dị, cha mẹ làm nghề sửa chữa đồ vật phép thuật nhỏ.',
    ],
    hardship: [
      'Dòng họ từng sa sút sau một biến cố, cả nhà nương tựa nhau vượt qua thiếu thốn.',
    ],
    ancient_secret: [
      'Gia đình phù thủy giữ gìn một chiếc hộp khảm bạc chưa từng mở trước mặt con trẻ.',
    ],
  },
  no_magic_tradition: {
    high_status: [
      'Cha mẹ là học giả và thương nhân danh tiếng trong thế giới bình thường, chưa từng biết đến phép thuật.',
    ],
    ordinary: [
      'Gia đình làm nghề thủ công giản dị, ngỡ ngàng nhưng hết lòng ủng hộ con bước vào học viện.',
    ],
    hardship: [
      'Lớn lên trong gia đình lao động vất vả, từng làm thêm từ nhỏ để phụ giúp người thân.',
    ],
    ancient_secret: [
      'Không ai trong nhà dùng phép thuật, nhưng bà ngoại luôn nhắc tránh xa ánh lửa xanh vào đêm trăng non.',
    ],
  },
  mixed_heritage: {
    high_status: [
      'Một bên là gia đình bình thường giàu truyền thống nghệ thuật, bên kia là dòng dõi pháp sư kín tiếng.',
    ],
    ordinary: [
      'Lớn lên giữa hai nếp sống khác biệt, học cách trân trọng cả tri thức thường dân lẫn phép thuật.',
    ],
    hardship: [
      'Gia đình từng phải chuyển chỗ ở nhiều lần để giữ yên ổn giữa hai thế giới.',
    ],
    ancient_secret: [
      'Cuộc hôn nhân của cha mẹ gắn liền với một lời hứa chưa từng được giải thích rõ.',
    ],
  },
  raised_by_others: {
    high_status: [
      'Được một vị học giả cao tuổi nhận nuôi và dạy dỗ lễ nghi cùng chữ nghĩa từ thuở nhỏ.',
    ],
    ordinary: [
      'Lớn lên trong vòng tay của người hàng xóm tốt bụng sau khi cha mẹ vắng mặt.',
    ],
    hardship: [
      'Trưởng thành từ mái ấm cưu mang trẻ nhỏ, sớm tự lập và biết quan tâm bạn bè.',
    ],
    ancient_secret: [
      'Người giám hộ luôn cất giữ một lá thư niêm phong sáp đỏ chờ ngày bạn đủ tuổi.',
    ],
  },
};

const SAMPLE_MEMORIES = [
  'Lần đầu khiến ngọn đèn dầu tự bùng sáng khi đang tìm chiếc chìa khóa bị rơi trong bóng tối.',
  'Buổi chiều mưa trú dưới mái hiên cổ và nghe tiếng chuông đồng ngân vang không rõ nguồn gốc.',
  'Đêm đông nhìn thấy những đốm sáng bạc lơ lửng trên mặt hồ đóng băng.',
];

const SAMPLE_RELATIVES = [
  'Người bà luôn kể chuyện bên bếp lửa và giữ cuốn sổ tay cũ',
  'Người anh/chị họ hay lén mang sách hay về cho đọc',
  'Người dì nghiêm khắc nhưng luôn âm thầm bảo vệ',
];

const SAMPLE_INFLUENTIAL = [
  'Một người bán sách cũ từng tặng cuốn sổ tay trống kèm lời khuyên hãy tự viết lấy số phận',
  'Người thầy dạy nhạc đầu tiên luôn tin rằng sự kiên nhẫn mạnh hơn mọi phép màu',
  'Một vị lữ khách ghé qua thị trấn vào đêm giông bão',
];

const SAMPLE_ACHIEVEMENTS = [
  'Tự giải được một câu đố cổ trong thư viện địa phương trước khi bước vào học viện',
  'Cứu một sinh vật nhỏ bị mắc kẹt trong trận bão tuyết',
  'Ghi chép hoàn chỉnh tập bản đồ bầu trời đêm bằng trí nhớ',
];

const SAMPLE_TURNING_EVENTS = [
  'Nhận được lá thư mời nhập học vào đúng khoảnh khắc tưởng chừng mọi cánh cửa đã khép lại',
  'Vô tình làm nứt tấm gương cổ trong nhà và nghe thấy tiếng thì thầm kỳ lạ',
  'Chứng kiến một hiện tượng phép thuật không thể lý giải giữa ban ngày',
];

const SAMPLE_PRIDES = [
  'Không bao giờ bỏ mặc bạn bè khi gặp hoạn nạn',
  'Giữ lời hứa dù hoàn cảnh thay đổi',
  'Tự mình đứng dậy sau những lần vấp ngã',
];

const SAMPLE_REGRETS = [
  'Từng nói lời nặng nề trong lúc nóng giận và chưa kịp xin lỗi',
  'Đã do dự quá lâu ở một thời khắc cần sự dũng cảm',
  'Chưa đủ tinh tế để nhận ra nỗi buồn của người thân sớm hơn',
];

const SAMPLE_STRENGTHS = [
  'Quan sát tinh tế, kiên trì và biết lắng nghe',
  'Giàu lòng trắc ẩn và giữ bình tĩnh trước bất ngờ',
  'Tư duy độc lập, ham học hỏi và trung thực',
];

const SAMPLE_WEAKNESSES = [
  'Đôi khi quá cứng đầu và tự gánh mọi chuyện một mình',
  'Dễ suy nghĩ quá nhiều về những lỗi lầm đã qua',
  'Hay nghi ngờ thiện ý từ người lạ vào lúc đầu',
];

const SAMPLE_TRAITS = [
  'Trầm lặng, tò mò, tinh tế',
  'Nhiệt thành, thẳng thắn, giàu trí tưởng tượng',
  'Điềm đạm, lịch thiệp, giàu lòng tự trọng',
];

const SAMPLE_LIKES = [
  'Mùi giấy cũ, trà thảo mộc ấm, bầu trời sao đêm',
  'Những bản nhạc cổ điển, giải đố và đi dạo dưới mưa nhẹ',
  'Nghiên cứu cổ vật, ghi chép nhật ký và ngắm bình minh',
];

const SAMPLE_DISLIKES = [
  'Sự giả dối, tiếng ồn ào hỗn loạn và thói ức hiếp kẻ yếu',
  'Sự cẩu thả, bị ép buộc vô lý và thời tiết quá oi bức',
];

const SAMPLE_FEARS = [
  'Bị lãng quên hoặc làm phụ lòng người đã tin tưởng mình',
  'Mất kiểm soát trước sức mạnh của chính bản thân',
  'Cảm giác bất lực khi người thân gặp nguy hiểm',
];

const SAMPLE_AMBITIONS = [
  'Tìm ra chân lý ẩn sau những trang sử bị thất truyền',
  'Trở thành một pháp sư đủ vững vàng để bảo vệ những điều mình trân quý',
  'Chứng minh giá trị bản thân bằng thực lực chứ không dựa vào danh tiếng sẵn có',
];

const SAMPLE_VALUES = [
  'Tự do, tri thức và lòng trung thành',
  'Công bằng, nhân ái và sự chính trực',
  'Lòng can đảm và trách nhiệm với lựa chọn của mình',
];

const SAMPLE_STRESS_RESPONSE = [
  'Im lặng quan sát kỹ tình hình, tìm lối thoát thay vì hoảng loạn',
  'Tìm một góc yên tĩnh để sắp xếp lại suy nghĩ rồi mới hành động',
  'Đứng ra che chắn cho người khác trước khi lo cho bản thân',
];

const SAMPLE_PERSONAL_SECRETS = [
  'Thỉnh thoảng nghe được tiếng vọng rất nhỏ phát ra từ những đồ vật cũ kỹ chưa rõ lý do.',
  'Đang âm thầm giữ một mảnh giấy rách có ký hiệu lạ nhặt được trước ngày lên đường.',
  'Từng vô tình gây ra một sự cố phép thuật nhỏ nhưng chưa từng kể với ai.',
];

const SAMPLE_FAMILY_SECRETS: Record<MagicLineageType, string[]> = {
  wizarding_family: [
    'Một nhánh trong gia phả từng biến mất khỏi thư tịch học viện cách đây nhiều thập kỷ.',
  ],
  no_magic_tradition: [
    'Trong rương đồ cũ của gia đình có một huy hiệu đồng không thuộc về thế giới bình thường.',
  ],
  mixed_heritage: [
    'Hai bên gia đình từng bất đồng sâu sắc về việc có nên để bạn tiếp xúc với phép thuật hay không.',
  ],
  raised_by_others: [
    'Không ai rõ tên thật của cha mẹ ruột bạn là gì, chỉ còn lại một chiếc khăn thêu dấu sao.',
  ],
};

const SAMPLE_SECRET_GOALS = [
  'Giải mã nguồn gốc thật sự của ký hiệu cổ luôn xuất hiện trong giấc mơ.',
  'Tìm lại người bạn hoặc người thân đã mất liên lạc nhiều năm trước.',
  'Khám phá một thư viện cấm hoặc bí mật bị che giấu trong thế giới phép thuật.',
];

export function createNewSeedString(): string {
  return `WL-${Date.now().toString(36).toUpperCase()}-${Math.random()
    .toString(36)
    .slice(2, 6)
    .toUpperCase()}`;
}

/**
 * Tạo gợi ý hoặc nhân vật ngẫu nhiên có thể tái lập bằng Seed.
 * - Không bao giờ ghi đè những phần người chơi đã khóa (lockedSections).
 * - Không tạo chi tiết gia đình/bí mật mâu thuẫn với xuất thân đã chọn.
 */
export function applyRandomizationToDraft(
  draft: CharacterDraft,
  mode: 'fill_empty_only' | 'full_unlocked',
  seedInput?: string
): CharacterDraft {
  const seed = seedInput && seedInput.trim().length > 0
    ? seedInput.trim()
    : createNewSeedString();
  const rng = createSeededRng(seed);

  const next: CharacterDraft = JSON.parse(JSON.stringify(draft)) as CharacterDraft;
  next.data.seedUsed = seed;

  const shouldFill = (sectionLocked: boolean, currentValue: string): boolean => {
    if (sectionLocked) {
      return false;
    }
    if (mode === 'full_unlocked') {
      return true;
    }
    return currentValue.trim().length === 0;
  };

  // 1. Danh tính
  if (!next.lockedSections.identity) {
    if (shouldFill(false, next.data.identity.fullName)) {
      next.data.identity.fullName = `${pick(rng, SAMPLE_SURNAMES)} ${pick(
        rng,
        SAMPLE_FIRST_NAMES
      )}`;
    }
    if (shouldFill(false, next.data.identity.nickname)) {
      next.data.identity.nickname = pick(rng, SAMPLE_NICKNAMES);
    }
    if (shouldFill(false, next.data.identity.birthDate)) {
      const year = 2010 + Math.floor(rng() * 5);
      const month = String(1 + Math.floor(rng() * 12)).padStart(2, '0');
      const day = String(1 + Math.floor(rng() * 28)).padStart(2, '0');
      next.data.identity.birthDate = `${year}-${month}-${day}`;
    }
    if (mode === 'full_unlocked' || !next.data.identity.startingAge) {
      next.data.identity.startingAge = 11 + Math.floor(rng() * 6);
    }
    if (shouldFill(false, next.data.identity.gender)) {
      next.data.identity.gender = pick(rng, GENDER_OPTIONS.slice(0, 3)).value;
    }
    if (shouldFill(false, next.data.identity.pronouns)) {
      next.data.identity.pronouns = pick(rng, PRONOUN_OPTIONS).value;
    }
    if (shouldFill(false, next.data.identity.originRegion)) {
      next.data.identity.originRegion = pick(rng, REGION_OPTIONS).value;
    }
  }

  // 2. Ngoại hình
  if (!next.lockedSections.appearance) {
    const a = next.data.appearance;
    if (shouldFill(false, a.hairStyle)) a.hairStyle = pick(rng, HAIR_STYLE_OPTIONS).value;
    if (shouldFill(false, a.hairColor)) a.hairColor = pick(rng, HAIR_COLOR_OPTIONS).value;
    if (shouldFill(false, a.eyeColor)) a.eyeColor = pick(rng, EYE_COLOR_OPTIONS).value;
    if (shouldFill(false, a.skinTone)) a.skinTone = pick(rng, SKIN_TONE_OPTIONS).value;
    if (shouldFill(false, a.faceShape)) a.faceShape = pick(rng, FACE_SHAPE_OPTIONS).value;
    if (shouldFill(false, a.heightCategory)) a.heightCategory = pick(rng, HEIGHT_OPTIONS).value;
    if (shouldFill(false, a.bodyBuild)) a.bodyBuild = pick(rng, BUILD_OPTIONS).value;
    if (shouldFill(false, a.distinguishingMark)) a.distinguishingMark = pick(rng, MARK_OPTIONS).value;
    if (shouldFill(false, a.outfitStyle)) a.outfitStyle = pick(rng, OUTFIT_OPTIONS).value;
    if (shouldFill(false, a.overallVibe)) a.overallVibe = pick(rng, VIBE_OPTIONS).value;
  }

  // 3. Xuất thân & Gia đình (đảm bảo nhất quán)
  if (!next.lockedSections.background) {
    const bg = next.data.background;
    if (mode === 'full_unlocked' || !bg.magicLineage) {
      bg.magicLineage = pick(rng, MAGIC_LINEAGE_OPTIONS).value;
    }
    if (mode === 'full_unlocked' || !bg.socialStanding) {
      bg.socialStanding = pick(rng, SOCIAL_STANDING_OPTIONS).value;
    }
    if (shouldFill(false, bg.homelandDetail)) {
      bg.homelandDetail = pick(rng, UPBRINGING_BY_STANDING[bg.socialStanding]);
    }
    if (shouldFill(false, bg.familyNote)) {
      bg.familyNote = pick(rng, FAMILY_NOTE_BY_LINEAGE[bg.magicLineage][bg.socialStanding]);
    }
  }

  // 4. Quá khứ (phù hợp xuất thân đã chọn)
  if (!next.lockedSections.past) {
    const p = next.data.past;
    const standing = next.data.background.socialStanding || 'ordinary';
    if (shouldFill(false, p.upbringingPlace)) {
      p.upbringingPlace = pick(rng, UPBRINGING_BY_STANDING[standing]);
    }
    if (shouldFill(false, p.memorableMemory)) p.memorableMemory = pick(rng, SAMPLE_MEMORIES);
    if (shouldFill(false, p.importantRelative)) p.importantRelative = pick(rng, SAMPLE_RELATIVES);
    if (shouldFill(false, p.influentialPerson)) p.influentialPerson = pick(rng, SAMPLE_INFLUENTIAL);
    if (shouldFill(false, p.pastAchievement)) p.pastAchievement = pick(rng, SAMPLE_ACHIEVEMENTS);
    if (shouldFill(false, p.turningEvent)) p.turningEvent = pick(rng, SAMPLE_TURNING_EVENTS);
    if (shouldFill(false, p.pride)) p.pride = pick(rng, SAMPLE_PRIDES);
    if (shouldFill(false, p.regret)) p.regret = pick(rng, SAMPLE_REGRETS);
  }

  // 5. Tính cách
  if (!next.lockedSections.personality) {
    const per = next.data.personality;
    if (shouldFill(false, per.strengths)) per.strengths = pick(rng, SAMPLE_STRENGTHS);
    if (shouldFill(false, per.weaknesses)) per.weaknesses = pick(rng, SAMPLE_WEAKNESSES);
    if (shouldFill(false, per.prominentTraits)) per.prominentTraits = pick(rng, SAMPLE_TRAITS);
    if (shouldFill(false, per.likes)) per.likes = pick(rng, SAMPLE_LIKES);
    if (shouldFill(false, per.dislikes)) per.dislikes = pick(rng, SAMPLE_DISLIKES);
    if (shouldFill(false, per.fears)) per.fears = pick(rng, SAMPLE_FEARS);
    if (shouldFill(false, per.ambitions)) per.ambitions = pick(rng, SAMPLE_AMBITIONS);
    if (shouldFill(false, per.personalValues)) per.personalValues = pick(rng, SAMPLE_VALUES);
    if (shouldFill(false, per.stressResponse)) per.stressResponse = pick(rng, SAMPLE_STRESS_RESPONSE);
  }

  // 6. Bí mật (nhất quán với lineage)
  if (!next.lockedSections.secrets) {
    const sec = next.data.secrets;
    const lineage = next.data.background.magicLineage || 'mixed_heritage';
    if (shouldFill(false, sec.personalSecret.text)) {
      sec.personalSecret.text = pick(rng, SAMPLE_PERSONAL_SECRETS);
    }
    if (shouldFill(false, sec.familySecret.text)) {
      sec.familySecret.text = pick(rng, SAMPLE_FAMILY_SECRETS[lineage]);
    }
    if (shouldFill(false, sec.secretGoal.text)) {
      sec.secretGoal.text = pick(rng, SAMPLE_SECRET_GOALS);
    }
  }

  next.updatedAt = new Date().toISOString();
  return next;
}
