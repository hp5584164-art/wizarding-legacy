import type {
  AptitudeDefinition,
  BaseAttributeKey,
  MagicCapabilityKey,
  SkillBranchId,
  SkillUnlockConditions,
} from '../types/progression';

export const PROGRESSION_CONFIG = Object.freeze({
  MIN_STAT_VALUE: 1,
  MAX_STAT_CAP: 100,
  MAX_SKILL_LEVEL: 10,
  SESSION_XP_CAP: 400,
  MAX_SINGLE_XP_GRANT: 120,
  RARE_APTITUDE_CHANCE: 0.14,
});

export interface AttributeMeta {
  key: BaseAttributeKey;
  label: string;
  shortLabel: string;
  description: string;
}

export const BASE_ATTRIBUTE_META: AttributeMeta[] = [
  {
    key: 'intelligence',
    label: 'Trí tuệ',
    shortLabel: 'Trí tuệ',
    description: 'Khả năng phân tích nguyên lý phép thuật và tiếp thu tri thức học thuật.',
  },
  {
    key: 'concentration',
    label: 'Khả năng tập trung',
    shortLabel: 'Tập trung',
    description: 'Giữ mạch suy nghĩ và ý niệm ổn định khi thi triển hoặc pha chế.',
  },
  {
    key: 'willpower',
    label: 'Ý chí',
    shortLabel: 'Ý chí',
    description: 'Bản lĩnh vượt qua áp lực, cám dỗ và duy trì quyết tâm trong nghịch cảnh.',
  },
  {
    key: 'creativity',
    label: 'Sáng tạo',
    shortLabel: 'Sáng tạo',
    description: 'Tư duy linh hoạt, ứng biến biến thể phép thuật và giải quyết vấn đề mới.',
  },
  {
    key: 'memory',
    label: 'Trí nhớ',
    shortLabel: 'Trí nhớ',
    description: 'Ghi nhớ chú ngữ, công thức thảo dược và dấu tích cổ ngữ lâu dài.',
  },
  {
    key: 'observation',
    label: 'Khả năng quan sát',
    shortLabel: 'Quan sát',
    description: 'Nhận ra biến động nhỏ trong môi trường, nét mặt và dấu vết ma thuật.',
  },
  {
    key: 'dexterity',
    label: 'Sự khéo léo',
    shortLabel: 'Khéo léo',
    description: 'Độ chuẩn xác của động tác tay, thao tác đũa phép và dụng cụ tinh xảo.',
  },
  {
    key: 'emotionalControl',
    label: 'Kiểm soát cảm xúc',
    shortLabel: 'Cảm xúc',
    description: 'Điều tiết dao động nội tâm để phép thuật không bị bộc phát mất kiểm soát.',
  },
];

export interface MagicCapabilityMeta {
  key: MagicCapabilityKey;
  label: string;
  kind: 'innate' | 'trainable';
  description: string;
}

export const MAGIC_CAPABILITY_META: MagicCapabilityMeta[] = [
  {
    key: 'magicalPotential',
    label: 'Tiềm năng phép thuật',
    kind: 'innate',
    description:
      'Ngưỡng cảm ứng ma thuật bẩm sinh. Tiềm năng cao chỉ mở rộng trần phát triển, không đồng nghĩa với việc đã thành thạo.',
  },
  {
    key: 'magicalControl',
    label: 'Khả năng kiểm soát phép thuật',
    kind: 'trainable',
    description: 'Điều tiết lượng ma lực xuất ra vừa đủ, tránh dư thừa hoặc phản phệ.',
  },
  {
    key: 'spellPrecision',
    label: 'Độ chính xác',
    kind: 'trainable',
    description: 'Mức độ trúng đích và chuẩn xác về hình thái khi thi triển bùa chú.',
  },
  {
    key: 'magicalStability',
    label: 'Độ ổn định',
    kind: 'trainable',
    description: 'Giữ dòng phép thuật liền mạch trước nhiễu loạn hoặc điều kiện khắc nghiệt.',
  },
  {
    key: 'magicalAwareness',
    label: 'Khả năng cảm nhận phép thuật',
    kind: 'trainable',
    description: 'Nhạy bén với dao động ma thuật ẩn, kết giới và ấn ký xung quanh.',
  },
  {
    key: 'magicalEndurance',
    label: 'Sức bền phép thuật',
    kind: 'trainable',
    description: 'Khả năng duy trì hoạt động phép thuật kéo dài mà không nhanh kiệt sức.',
  },
];

export const APTITUDE_CATALOG: AptitudeDefinition[] = [
  {
    aptitudeId: 'apt_quick_study',
    name: 'Thính Mẫn Học Thuật',
    rarity: 'common',
    dropWeight: 20,
    summary: 'Nhanh chóng nắm bắt quy luật cơ bản khi tiếp xúc kiến thức phép thuật mới.',
    strengthNote: 'Rút ngắn giai đoạn làm quen lý thuyết và bùa chú sơ cấp.',
    limitationNote: 'Dễ chủ quan hoặc chán nản khi phải lặp lại bài tập cơ bản nhiều lần.',
    softAffinityAttributes: ['intelligence', 'memory'],
  },
  {
    aptitudeId: 'apt_crystal_memory',
    name: 'Ký Ức Thủy Tinh',
    rarity: 'uncommon',
    dropWeight: 14,
    summary: 'Ghi nhớ chính xác từng chi tiết nhỏ trong sách cổ, công thức và lời nói.',
    strengthNote: 'Ít mắc lỗi sai trình tự khi pha chế độc dược hay đọc cổ ngữ.',
    limitationNote: 'Ký ức buồn hoặc ký ức thất bại cũng in sâu lâu hơn, dễ gây áp lực tinh thần.',
    softAffinityAttributes: ['memory', 'concentration'],
  },
  {
    aptitudeId: 'apt_mist_perception',
    name: 'Nhãn Quan Sương Mù',
    rarity: 'common',
    dropWeight: 18,
    summary: 'Nhạy bén với những thay đổi tinh vi trong ánh sáng, âm thanh và dấu vết.',
    strengthNote: 'Dễ phát hiện chi tiết ẩn hoặc phản ứng bất thường của sinh vật và thảo mộc.',
    limitationNote: 'Môi trường quá ồn ào hoặc hỗn loạn dễ làm tiêu hao sự tập trung nhanh chóng.',
    softAffinityAttributes: ['observation'],
  },
  {
    aptitudeId: 'apt_calm_conduit',
    name: 'Mạch Dẫn Tĩnh Lặng',
    rarity: 'uncommon',
    dropWeight: 14,
    summary: 'Dòng ma lực luân chuyển êm ả, ít xảy ra xung đột nội tại.',
    strengthNote: 'Giữ độ ổn định cao khi thực hành các thao tác đòi hỏi sự điềm tĩnh.',
    limitationNote: 'Khó tạo ra bùng nổ tức thời trong các tình huống cần phản ứng cực nhanh.',
    softAffinityAttributes: ['emotionalControl', 'concentration'],
  },
  {
    aptitudeId: 'apt_divergent_spark',
    name: 'Tia Sáng Dị Biệt',
    rarity: 'common',
    dropWeight: 16,
    summary: 'Thường nghĩ ra cách kết hợp phép thuật khác biệt so với lối mòn thông thường.',
    strengthNote: 'Phát huy tốt khi ứng biến hoặc biến hóa hình thái sáng tạo.',
    limitationNote: 'Thử nghiệm ngoài khuôn khổ dễ khiến độ ổn định ban đầu dao động.',
    softAffinityAttributes: ['creativity'],
  },
  {
    aptitudeId: 'apt_steady_poise',
    name: 'Tâm Hải Bất Động',
    rarity: 'common',
    dropWeight: 16,
    summary: 'Giữ được nhịp thở và sự tỉnh táo khi đối diện với tình huống căng thẳng.',
    strengthNote: 'Ít bị hoảng loạn làm lệch động tác đũa phép hoặc rối trí.',
    limitationNote: 'Đôi khi tỏ ra quá khép kín, khó bộc lộ cảm xúc thật với bạn bè.',
    softAffinityAttributes: ['willpower', 'emotionalControl'],
  },
  {
    aptitudeId: 'apt_fluid_adapter',
    name: 'Dòng Chảy Thích Nghi',
    rarity: 'uncommon',
    dropWeight: 14,
    summary: 'Nhanh chóng xoay chuyển phương pháp khi hoàn cảnh bất ngờ thay đổi.',
    strengthNote: 'Hòa nhập tốt với môi trường mới và xử lý tình huống bất định linh hoạt.',
    limitationNote: 'Không phải là thiên phú chuyên sâu một lĩnh vực đơn lẻ ngay từ đầu.',
    softAffinityAttributes: ['dexterity', 'creativity'],
  },
  {
    aptitudeId: 'apt_ancient_resonance',
    name: 'Cộng Hưởng Cổ Thạch (Hiếm)',
    rarity: 'rare',
    dropWeight: 8,
    summary: 'Cảm nhận được tiếng vọng mờ nhạt từ cổ vật, ấn ký và ma trận cổ xưa.',
    strengthNote: 'Có lợi thế cảm nhận tự nhiên khi tiếp cận Cổ ngữ và dấu tích lâu đời.',
    limitationNote: 'Dễ bị choáng nhẹ khi đứng gần các nguồn năng lượng cổ quá mạnh mà chưa đủ sức bền.',
    softAffinityAttributes: ['observation', 'willpower'],
  },
  {
    aptitudeId: 'apt_harmonized_pulse',
    name: 'Nhịp Đập Điều Hòa (Hiếm)',
    rarity: 'rare',
    dropWeight: 6,
    summary: 'Sự hòa quyện hiếm gặp giữa cảm xúc và nhịp điều khiển ma lực.',
    strengthNote: 'Giảm thiểu sự thất thoát ma lực trong quá trình rèn luyện dài hơi.',
    limitationNote: 'Yêu cầu kỷ luật luyện tập đều đặn; nếu bỏ bê lâu ngày sẽ mất nhịp cân bằng.',
    softAffinityAttributes: ['emotionalControl', 'dexterity'],
  },
];

export interface SkillBranchDefinition {
  branchId: SkillBranchId;
  name: string;
  englishRef: string;
  description: string;
  restrictedByDefault?: boolean;
}

export const SKILL_BRANCHES: SkillBranchDefinition[] = [
  {
    branchId: 'charms',
    name: 'Bùa chú',
    englishRef: 'Charms',
    description: 'Nghệ thuật dẫn truyền ý niệm qua ngữ điệu và cử chỉ để tạo hiệu ứng lên sự vật.',
  },
  {
    branchId: 'transfiguration',
    name: 'Biến hình',
    englishRef: 'Transfiguration',
    description: 'Chuyển hóa cấu trúc, hình dạng hoặc tính chất vật chất theo quy luật bảo toàn.',
  },
  {
    branchId: 'potions',
    name: 'Độc dược',
    englishRef: 'Potions',
    description: 'Điều chế tinh chất từ dược liệu và khoáng chất dưới sự kiểm soát nhiệt độ chuẩn xác.',
  },
  {
    branchId: 'herbology',
    name: 'Thảo dược',
    englishRef: 'Herbology',
    description: 'Hiểu tập tính, chăm sóc và thu hoạch các loài thực vật mang ma lực.',
  },
  {
    branchId: 'defense_arts',
    name: 'Phòng chống Nghệ thuật Hắc ám',
    englishRef: 'Defense Against Dark Arts',
    description: 'Dựng kết giới hộ thân, nhận diện bẫy ám chú và hóa giải tác động bất lợi.',
  },
  {
    branchId: 'divination',
    name: 'Tiên tri',
    englishRef: 'Divination',
    description: 'Đọc dấu hiệu mơ hồ từ thiên văn, khói hương và chuyển động thời gian.',
  },
  {
    branchId: 'ancient_runes',
    name: 'Cổ ngữ',
    englishRef: 'Ancient Runes',
    description: 'Giải mã văn tự cổ và các vòng khắc dẫn truyền tri thức cổ đại.',
  },
  {
    branchId: 'magical_creatures',
    name: 'Sinh vật huyền bí',
    englishRef: 'Magical Creatures',
    description: 'Quan sát, giao tiếp và thuần dưỡng các loài linh thú trong tự nhiên.',
  },
  {
    branchId: 'dark_arts',
    name: 'Nghệ thuật Hắc ám',
    englishRef: 'Dark Arts',
    description: 'Lĩnh vực nghiên cứu dòng chảy cấm và ma thuật nguy hiểm, bị khóa mặc định khi khởi đầu.',
    restrictedByDefault: true,
  },
];

export interface SkillTemplate {
  skillId: string;
  branchId: SkillBranchId;
  name: string;
  description: string;
  unlockedByDefault: boolean;
  unlockConditions: SkillUnlockConditions;
}

export const SKILL_TEMPLATES: SkillTemplate[] = [
  {
    skillId: 'charms_lumen_thread',
    branchId: 'charms',
    name: 'Sợi Sáng Dẫn Đường',
    description: 'Tạo nguồn sáng dịu ổn định ở đầu đũa phép để soi rọi bóng tối.',
    unlockedByDefault: true,
    unlockConditions: { minOverallLevel: 1, note: 'Kỹ năng nhập môn mở sẵn.' },
  },
  {
    skillId: 'charms_whisper_seal',
    branchId: 'charms',
    name: 'Ấn Chú Tĩnh Âm',
    description: 'Thu hẹp phạm vi âm thanh xung quanh khi cần tập trung nghiên cứu.',
    unlockedByDefault: false,
    unlockConditions: {
      minOverallLevel: 2,
      requiredAttributes: { concentration: 24 },
      requiredMagicCapabilities: { magicalControl: 18 },
      note: 'Yêu cầu Cấp tổng quát 2, Tập trung ≥ 24, Kiểm soát phép ≥ 18.',
    },
  },
  {
    skillId: 'transfig_form_echo',
    branchId: 'transfiguration',
    name: 'Chuyển Sắc Vật Thể',
    description: 'Thay đổi màu sắc và kết cấu bề mặt của đồ vật nhỏ trong thời gian ngắn.',
    unlockedByDefault: true,
    unlockConditions: { minOverallLevel: 1, note: 'Kỹ năng nhập môn mở sẵn.' },
  },
  {
    skillId: 'transfig_matter_shift',
    branchId: 'transfiguration',
    name: 'Định Hình Cấu Trúc',
    description: 'Biến đổi hình khối vật liệu rắn sang dạng khác vẫn giữ nguyên khối lượng.',
    unlockedByDefault: false,
    unlockConditions: {
      minOverallLevel: 3,
      requiredAttributes: { intelligence: 28, creativity: 24 },
      requiredSkills: [{ skillId: 'transfig_form_echo', minLevel: 2 }],
      note: 'Yêu cầu Cấp tổng quát 3, Trí tuệ ≥ 28, Sáng tạo ≥ 24 và Chuyển Sắc Vật Thể cấp 2.',
    },
  },
  {
    skillId: 'potions_decoction_base',
    branchId: 'potions',
    name: 'Hòa Tan Tinh Chất Sơ Cấp',
    description: 'Canh chỉnh nhịp khuấy và nhiệt lượng cơ bản để dung dịch không kết tủa.',
    unlockedByDefault: true,
    unlockConditions: { minOverallLevel: 1, note: 'Kỹ năng nhập môn mở sẵn.' },
  },
  {
    skillId: 'potions_essence_stabilize',
    branchId: 'potions',
    name: 'Ổn Định Dược Tính Kép',
    description: 'Kết hợp hai dược liệu trái tính mà vẫn giữ dược lực an toàn.',
    unlockedByDefault: false,
    unlockConditions: {
      minOverallLevel: 3,
      requiredAttributes: { memory: 26, dexterity: 24 },
      requiredSkills: [{ skillId: 'potions_decoction_base', minLevel: 2 }],
      note: 'Yêu cầu Cấp tổng quát 3, Trí nhớ ≥ 26, Khéo léo ≥ 24 và Hòa Tan Sơ Cấp cấp 2.',
    },
  },
  {
    skillId: 'herbology_root_tending',
    branchId: 'herbology',
    name: 'Nhận Diện & Dưỡng Rễ Phép',
    description: 'Phân biệt dược tính lá rễ và điều chỉnh độ ẩm cho cây ma pháp non.',
    unlockedByDefault: true,
    unlockConditions: { minOverallLevel: 1, note: 'Kỹ năng nhập môn mở sẵn.' },
  },
  {
    skillId: 'defense_ward_veil',
    branchId: 'defense_arts',
    name: 'Màn Chắn Khí Tức',
    description: 'Dựng lớp chắn mỏng làm chệch hướng tác động vật lý nhẹ và tia phép yếu.',
    unlockedByDefault: true,
    unlockConditions: { minOverallLevel: 1, note: 'Kỹ năng nhập môn mở sẵn.' },
  },
  {
    skillId: 'defense_hex_unravel',
    branchId: 'defense_arts',
    name: 'Giải Kết Ám Tác',
    description: 'Tìm nút thắt của bùa quấy nhiễu và tháo gỡ an toàn không gây phản lực.',
    unlockedByDefault: false,
    unlockConditions: {
      minOverallLevel: 3,
      requiredAttributes: { willpower: 26, observation: 24 },
      requiredMagicCapabilities: { magicalStability: 22 },
      note: 'Yêu cầu Cấp tổng quát 3, Ý chí ≥ 26, Quan sát ≥ 24 và Độ ổn định ≥ 22.',
    },
  },
  {
    skillId: 'divination_star_reading',
    branchId: 'divination',
    name: 'Đọc Dấu Khói & Tinh Đồ',
    description: 'Diễn giải các dấu hiệu biểu tượng ban đầu bằng sự tĩnh tâm.',
    unlockedByDefault: false,
    unlockConditions: {
      minOverallLevel: 2,
      requiredAttributes: { observation: 24, emotionalControl: 22 },
      note: 'Yêu cầu Cấp tổng quát 2, Quan sát ≥ 24, Kiểm soát cảm xúc ≥ 22.',
    },
  },
  {
    skillId: 'runes_cipher_primer',
    branchId: 'ancient_runes',
    name: 'Giải Đọc Ấn Ký Sơ Khai',
    description: 'Nhận diện các ký tự cổ khắc trên đá, giấy da và vật dụng học viện.',
    unlockedByDefault: false,
    unlockConditions: {
      minOverallLevel: 2,
      requiredAttributes: { intelligence: 25, memory: 25 },
      note: 'Yêu cầu Cấp tổng quát 2, Trí tuệ ≥ 25, Trí nhớ ≥ 25.',
    },
  },
  {
    skillId: 'creatures_calm_approach',
    branchId: 'magical_creatures',
    name: 'Tiếp Cận Linh Thú Nhỏ',
    description: 'Đọc ngôn ngữ cơ thể và giữ khoảng cách an toàn để lấy lòng tin từ sinh vật.',
    unlockedByDefault: false,
    unlockConditions: {
      minOverallLevel: 2,
      requiredAttributes: { emotionalControl: 23, observation: 23 },
      note: 'Yêu cầu Cấp tổng quát 2, Kiểm soát cảm xúc ≥ 23, Quan sát ≥ 23.',
    },
  },
  {
    skillId: 'dark_shadow_trace',
    branchId: 'dark_arts',
    name: 'Dò Dấu Dòng Chảy Cấm',
    description: 'Nhận biết và nghiên cứu lý thuyết về các loại ma thuật bị cấm trong thư tịch kín.',
    unlockedByDefault: false,
    unlockConditions: {
      minOverallLevel: 5,
      requiredAttributes: { willpower: 35, emotionalControl: 32 },
      requiredMagicCapabilities: { magicalStability: 30, magicalControl: 28 },
      note: 'Bị khóa nghiêm ngặt: Yêu cầu Cấp tổng quát 5, Ý chí ≥ 35, Kiểm soát cảm xúc ≥ 32, Độ ổn định ≥ 30.',
    },
  },
];
