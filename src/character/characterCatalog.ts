import type {
  MagicLineageType,
  SecretPrivacyLevel,
  SocialStandingType,
} from '../types/character';

export interface CatalogOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  swatchHex?: string;
}

export const GENDER_OPTIONS: CatalogOption[] = [
  { value: 'Nữ', label: 'Nữ' },
  { value: 'Nam', label: 'Nam' },
  { value: 'Phi nhị nguyên', label: 'Phi nhị nguyên' },
  { value: 'Tùy chỉnh', label: 'Khác / Tự nhập' },
];

export const PRONOUN_OPTIONS: CatalogOption[] = [
  { value: 'Cô ấy / Nàng', label: 'Cô ấy / Nàng' },
  { value: 'Cậu ấy / Anh ấy', label: 'Cậu ấy / Anh ấy' },
  { value: 'Họ / Người ấy', label: 'Họ / Người ấy' },
  { value: 'Ta / Tôi', label: 'Ta / Tôi' },
];

export const REGION_OPTIONS: CatalogOption[] = [
  { value: 'Thung Lũng Sương Bạc (Anh Quốc)', label: 'Thung Lũng Sương Bạc (Anh Quốc)' },
  { value: 'Phố Cổ Đèn Lồng (Việt Nam)', label: 'Phố Cổ Đèn Lồng (Việt Nam)' },
  { value: 'Cảng Đá Xám (Scotland)', label: 'Cảng Đá Xám (Scotland)' },
  { value: 'Rừng Tuyết Tùng Bắc Âu', label: 'Rừng Tuyết Tùng Bắc Âu' },
  { value: 'Thành Phố Kênh Đào Phương Nam', label: 'Thành Phố Kênh Đào Phương Nam' },
  { value: 'Vùng Cao Nguyên Gió Lạnh', label: 'Vùng Cao Nguyên Gió Lạnh' },
];

export const HAIR_STYLE_OPTIONS: CatalogOption[] = [
  { value: 'short_layered', label: 'Tóc ngắn tỉa lớp phóng khoáng' },
  { value: 'long_wavy', label: 'Tóc dài gợn sóng cổ điển' },
  { value: 'half_up', label: 'Tóc buộc nửa thanh lịch' },
  { value: 'slick_academy', label: 'Tóc chải gọn chuẩn mực học viện' },
  { value: 'bob_framed', label: 'Tóc bob ôm khuôn mặt' },
  { value: 'braided_mystic', label: 'Tóc tết sợi bện huyền bí' },
];

export const HAIR_COLOR_OPTIONS: CatalogOption[] = [
  { value: 'obsidian', label: 'Đen huyền thạch', swatchHex: '#18181f' },
  { value: 'chestnut', label: 'Nâu hạt dẻ ấm', swatchHex: '#5c3824' },
  { value: 'silver_mist', label: 'Bạc sương đêm', swatchHex: '#c8d0dc' },
  { value: 'crimson_amber', label: 'Đỏ đồng ánh hổ phách', swatchHex: '#8d2b24' },
  { value: 'pale_gold', label: 'Vàng nhạt ánh trăng', swatchHex: '#d8b76a' },
  { value: 'midnight_indigo', label: 'Xanh đêm thẫm', swatchHex: '#232e4d' },
];

export const EYE_COLOR_OPTIONS: CatalogOption[] = [
  { value: 'amber_gold', label: 'Vàng hổ phách', swatchHex: '#d6982b' },
  { value: 'emerald', label: 'Xanh ngọc lục bảo', swatchHex: '#2e8b57' },
  { value: 'storm_grey', label: 'Xám khói bão', swatchHex: '#7d8a97' },
  { value: 'sapphire', label: 'Xanh lam ngọc bích', swatchHex: '#2f65a8' },
  { value: 'deep_espresso', label: 'Nâu sẫm trầm tĩnh', swatchHex: '#462a1d' },
  { value: 'amethyst', label: 'Tím thạch anh cổ', swatchHex: '#7851a9' },
];

export const SKIN_TONE_OPTIONS: CatalogOption[] = [
  { value: 'porcelain', label: 'Trắng sứ thanh nhã', swatchHex: '#f5dfd0' },
  { value: 'warm_ivory', label: 'Ngà ấm tự nhiên', swatchHex: '#ebd0b7' },
  { value: 'honey_tan', label: 'Mật ong rạng rỡ', swatchHex: '#d2a57c' },
  { value: 'olive_bronze', label: 'Đồng ô-liu trầm', swatchHex: '#b3815b' },
  { value: 'deep_umber', label: 'Nâu trầm ấm áp', swatchHex: '#7a5038' },
];

export const FACE_SHAPE_OPTIONS: CatalogOption[] = [
  { value: 'oval', label: 'Trái xoan cân đối' },
  { value: 'sharp', label: 'Góc cạnh sắc sảo' },
  { value: 'soft', label: 'Mềm mại hiền hòa' },
  { value: 'heart', label: 'Thanh mảnh cằm nhọn nhẹ' },
];

export const HEIGHT_OPTIONS: CatalogOption[] = [
  { value: 'petite', label: 'Nhỏ nhắn' },
  { value: 'average', label: 'Trung bình cân đối' },
  { value: 'tall', label: 'Cao ráo nổi bật' },
];

export const BUILD_OPTIONS: CatalogOption[] = [
  { value: 'slender', label: 'Thanh mảnh linh hoạt' },
  { value: 'balanced', label: 'Cân đối khỏe khoắn' },
  { value: 'athletic', label: 'Dẻo dai săn chắc' },
  { value: 'sturdy', label: 'Vững chãi điềm đạm' },
];

export const MARK_OPTIONS: CatalogOption[] = [
  { value: 'none', label: 'Không có dấu ấn đặc biệt' },
  { value: 'scar_brow', label: 'Vết sẹo mảnh ngang chân mày' },
  { value: 'freckles', label: 'Tàn nhang nhẹ hai bên má' },
  { value: 'beauty_mark', label: 'Nốt ruồi duyên dưới khóe mắt' },
  { value: 'rune_mark', label: 'Vết bớt hình ấn cổ trên cổ' },
  { value: 'glasses', label: 'Kính gọng đồng cổ điển' },
];

export const OUTFIT_OPTIONS: CatalogOption[] = [
  { value: 'academy_robe', label: 'Áo choàng Học Viện viền chỉ vàng' },
  { value: 'tailored_coat', label: 'Áo khoác dài cổ đứng học giả' },
  { value: 'wanderer_cloak', label: 'Áo choàng lữ hành sẫm màu' },
  { value: 'formal_tunic', label: 'Lễ phục cổ điển nút đồng' },
];

export const VIBE_OPTIONS: CatalogOption[] = [
  { value: 'scholar_mystic', label: 'Học giả trầm lặng & huyền bí' },
  { value: 'warm_spirited', label: 'Ấm áp, nhiệt huyết & dễ gần' },
  { value: 'aristocratic_poise', label: 'Điềm tĩnh, tao nhã & sắc sảo' },
  { value: 'rebellious_spark', label: 'Tự do, tinh nghịch & bất kham' },
];

export const MAGIC_LINEAGE_OPTIONS: CatalogOption<MagicLineageType>[] = [
  {
    value: 'wizarding_family',
    label: 'Gia đình phù thủy',
    hint: 'Lớn lên cùng truyền thống phép thuật và những quy tắc lâu đời.',
  },
  {
    value: 'no_magic_tradition',
    label: 'Gia đình không có truyền thống phép thuật',
    hint: 'Khám phá thế giới phép thuật như một chân trời hoàn toàn mới mẻ.',
  },
  {
    value: 'mixed_heritage',
    label: 'Gia đình có nguồn gốc hỗn hợp',
    hint: 'Gắn kết giữa hai thế giới — vừa đời thường vừa huyền bí.',
  },
  {
    value: 'raised_by_others',
    label: 'Trẻ được nuôi dưỡng bởi người khác',
    hint: 'Lớn lên dưới sự chăm sóc của người giám hộ, cô nhi viện hoặc sư phụ.',
  },
];

export const SOCIAL_STANDING_OPTIONS: CatalogOption<SocialStandingType>[] = [
  {
    value: 'high_status',
    label: 'Gia đình có địa vị xã hội cao',
    hint: 'Có danh tiếng và kỳ vọng lớn, nhưng không áp đặt tính cách của bạn.',
  },
  {
    value: 'ordinary',
    label: 'Gia đình bình thường',
    hint: 'Cuộc sống giản dị, ấm êm và tự do chọn con đường riêng.',
  },
  {
    value: 'hardship',
    label: 'Gia đình có hoàn cảnh khó khăn',
    hint: 'Trải qua nhiều thiếu thốn nhưng rèn luyện ý chí bền bỉ.',
  },
  {
    value: 'ancient_secret',
    label: 'Gia đình có bí mật lâu đời',
    hint: 'Mang theo một câu chuyện hoặc dấu tích chưa từng được kể hết.',
  },
];

export const PRIVACY_LEVEL_OPTIONS: CatalogOption<SecretPrivacyLevel>[] = [
  {
    value: 'owner_only',
    label: 'Chỉ chủ nhân biết (Riêng tư tuyệt đối)',
    hint: 'Ẩn hoàn toàn khỏi hồ sơ công khai và người chơi khác.',
  },
  {
    value: 'future_revealable',
    label: 'Có thể tiết lộ trong tương lai',
    hint: 'Tạm thời ẩn, chỉ mở khóa khi cốt truyện hoặc tương tác sau này cho phép.',
  },
  {
    value: 'public_hint',
    label: 'Gợi ý công khai mơ hồ',
    hint: 'Người khác chỉ thấy một chi tiết úp mở, không lộ toàn bộ sự thật.',
  },
];

export function findOptionLabel<T extends string>(
  list: CatalogOption<T>[],
  value: string
): string {
  const found = list.find((item) => item.value === value);
  return found ? found.label : value;
}
