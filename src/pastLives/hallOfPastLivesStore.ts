import { GAME_CONFIG } from '../config/systemConfig';
import type { WizardCharacter } from '../types/character';
import {
  HOUSE_LABELS_VI,
  type BloodStatusType,
  type ChroniclesSaveState,
  type HogwartsHouseId,
} from '../types/chronicles1991';
import type { CharacterProgression } from '../types/progression';

export const HALL_OF_PAST_LIVES_STORAGE_KEY = 'wl_past_lives';
export const HALL_OF_PAST_LIVES_MAX_RECORDS = 15;

export interface HallPastLifeRecord {
  id: string;
  name: string;
  house: string;
  bloodStatus: string;
  ageOrYear: string;
  causeOfEnd: string;
  highlights: string[];
  epitaph: string;
  endedAt: string;
}

export interface HallStorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getBrowserLocalStorage(): HallStorageBackend | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const probe = '__wl_hall_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

export function createMemoryHallBackend(initial?: Record<string, string>): HallStorageBackend {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (k) => (map.has(k) ? (map.get(k) ?? null) : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

export function formatBloodStatusVi(blood: BloodStatusType | string | undefined): string {
  if (blood === 'pure_blood' || blood === 'wizarding_family') return 'Thuần huyết';
  if (blood === 'half_blood' || blood === 'mixed_heritage') return 'Phù thủy lai';
  if (blood === 'muggle_born' || blood === 'no_magic_tradition') return 'Gốc Muggle';
  return blood ? String(blood) : 'Không rõ';
}

export function formatHouseNameVi(houseId: HogwartsHouseId | string | null | undefined): string {
  if (!houseId) return 'Chưa Phân Loại';
  if (houseId in HOUSE_LABELS_VI) {
    return HOUSE_LABELS_VI[houseId as HogwartsHouseId].name;
  }
  return String(houseId);
}

export function getHouseAccentColor(houseName: string): string {
  const lower = (houseName || '').toLowerCase();
  if (lower.includes('gryffindor')) return '#e2684b';
  if (lower.includes('slytherin')) return '#44b87d';
  if (lower.includes('ravenclaw')) return '#63a4e8';
  if (lower.includes('hufflepuff')) return '#e3b84d';
  return '#c7bfb2';
}

function sanitizeRecord(raw: unknown): HallPastLifeRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!name) return null;
  const highlights = Array.isArray(r.highlights)
    ? r.highlights
        .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
        .map((h) => h.trim())
        .slice(0, 3)
    : [];
  return {
    id:
      typeof r.id === 'string' && r.id.trim()
        ? r.id.trim()
        : `life_${Date.now().toString(36)}`,
    name,
    house: typeof r.house === 'string' && r.house.trim() ? r.house.trim() : 'Chưa Phân Loại',
    bloodStatus:
      typeof r.bloodStatus === 'string' && r.bloodStatus.trim()
        ? r.bloodStatus.trim()
        : 'Không rõ',
    ageOrYear:
      typeof r.ageOrYear === 'string' && r.ageOrYear.trim()
        ? r.ageOrYear.trim()
        : 'Năm Nhất (11 tuổi)',
    causeOfEnd:
      typeof r.causeOfEnd === 'string' && r.causeOfEnd.trim()
        ? r.causeOfEnd.trim()
        : 'Khép lại hành trình tại thế giới phù thủy.',
    highlights,
    epitaph:
      typeof r.epitaph === 'string' && r.epitaph.trim()
        ? r.epitaph.trim()
        : 'Ánh đũa phép đã tắt, nhưng dấu ấn vẫn còn khắc trong Sổ Di Sản.',
    endedAt:
      typeof r.endedAt === 'string' && r.endedAt.trim()
        ? r.endedAt.trim()
        : new Date().toLocaleString('vi-VN'),
  };
}

/**
 * Kho lưu trữ gọn nhẹ cho "Sổ Lưu Niệm Tiền Kiếp" (Hall of Past Lives).
 * - Lưu trực tiếp vào localStorage['wl_past_lives'] tối đa 15 kiếp gần nhất.
 * - Không gọi AI API; tương thích thiết bị Android RAM 2GB.
 */
export class HallOfPastLivesStore {
  private readonly customBackend: HallStorageBackend | null;

  constructor(customBackend: HallStorageBackend | null = null) {
    this.customBackend = customBackend;
  }

  private getBackend(): HallStorageBackend | null {
    return this.customBackend ?? getBrowserLocalStorage();
  }

  list(): HallPastLifeRecord[] {
    const backend = this.getBackend();
    if (!backend) return [];
    try {
      const raw = backend.getItem(HALL_OF_PAST_LIVES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map(sanitizeRecord)
        .filter((x): x is HallPastLifeRecord => x !== null)
        .slice(0, HALL_OF_PAST_LIVES_MAX_RECORDS);
    } catch {
      return [];
    }
  }

  count(): number {
    return this.list().length;
  }

  recordLifeEnd(input: {
    id?: string;
    name: string;
    house: string;
    bloodStatus: string;
    ageOrYear: string;
    causeOfEnd: string;
    highlights?: string[];
    epitaph?: string;
    endedAt?: string;
  }): HallPastLifeRecord {
    const existing = this.list();
    const recordId =
      input.id?.trim() || `life_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const built: HallPastLifeRecord = {
      id: recordId,
      name: input.name.trim() || 'Phù thủy vô danh',
      house: input.house.trim() || 'Chưa Phân Loại',
      bloodStatus: input.bloodStatus.trim() || 'Không rõ',
      ageOrYear: input.ageOrYear.trim() || 'Năm Nhất (11 tuổi)',
      causeOfEnd: input.causeOfEnd.trim() || 'Khép lại hành trình phép thuật.',
      highlights: (input.highlights ?? [])
        .map((h) => h.trim())
        .filter(Boolean)
        .slice(0, 3),
      epitaph:
        input.epitaph?.trim() ||
        buildDeterministicEpitaph(input.house, input.causeOfEnd, input.name),
      endedAt: input.endedAt?.trim() || new Date().toLocaleString('vi-VN'),
    };

    const deduped = existing.filter((item) => item.id !== built.id);
    const updated = [built, ...deduped].slice(0, HALL_OF_PAST_LIVES_MAX_RECORDS);

    const backend = this.getBackend();
    if (backend) {
      backend.setItem(HALL_OF_PAST_LIVES_STORAGE_KEY, JSON.stringify(updated));
    }
    return built;
  }

  removeById(id: string): HallPastLifeRecord[] {
    const filtered = this.list().filter((item) => item.id !== id);
    const backend = this.getBackend();
    if (backend) {
      backend.setItem(HALL_OF_PAST_LIVES_STORAGE_KEY, JSON.stringify(filtered));
    }
    return filtered;
  }

  /**
   * Kiểm chứng an toàn: API Key và wl_past_lives không bị xóa khi đặt lại nhân vật.
   */
  verifyPreservedAssets(): { hasApiKey: boolean; pastLivesCount: number } {
    const backend = this.getBackend();
    const key = backend ? backend.getItem(GAME_CONFIG.STORAGE_KEY) : null;
    return {
      hasApiKey: typeof key === 'string' && key.trim().length > 0,
      pastLivesCount: this.count(),
    };
  }
}

function buildDeterministicEpitaph(house: string, causeOfEnd: string, name: string): string {
  const lowerCause = (causeOfEnd || '').toLowerCase();
  if (lowerCause.includes('lời nguyền') || lowerCause.includes('ngã xuống') || lowerCause.includes('tử vong')) {
    if (house.includes('Gryffindor')) {
      return `“${name} ngã xuống không lùi bước — ngọn lửa đỏ thẫm khắc tên người quả cảm.”`;
    }
    if (house.includes('Slytherin')) {
      return `“Tham vọng của ${name} dừng lại giữa màn sương hầm ngục, để lại bài học lạnh giá cho hậu thế.”`;
    }
    if (house.includes('Ravenclaw')) {
      return `“Trí tuệ vượt khỏi trang sách, ${name} khép mi mắt giữa muôn vàn câu hỏi còn dang dở.”`;
    }
    if (house.includes('Hufflepuff')) {
      return `“Trung thành tới hơi thở cuối cùng, ${name} an nghỉ trong lòng đất ấm áp phương Bắc.”`;
    }
    return `“Dù phép thuật có lúc khắc nghiệt, tên của ${name} vẫn được lưu giữ trong Sổ Di Sản.”`;
  }

  if (house.includes('Gryffindor')) {
    return `“Một hành trình rực lửa đã trọn vẹn — thanh danh ${name} vang vọng trên tháp Gryffindor.”`;
  }
  if (house.includes('Slytherin')) {
    return `“Khép lại một chương mưu lược và bản lĩnh — di sản ${name} còn in dấu nơi Hồ Đen.”`;
  }
  if (house.includes('Ravenclaw')) {
    return `“Cánh cửa tháp tri thức ghi nhớ bước chân ${name} trên hành trình tìm kiếm chân lý.”`;
  }
  if (house.includes('Hufflepuff')) {
    return `“Bền bỉ, chân thành và ngay thẳng — ${name} để lại dấu ấn ấm áp giữa bạn bè bốn Nhà.”`;
  }
  return `“Một chương đời phù thủy khép lại yên bình, mở đường cho kiếp sống mới vươn lên.”`;
}

export function buildHallRecordFromChronicles1991(
  save: ChroniclesSaveState,
  params: {
    reasonKind: 'death' | 'completed';
    causeOfEnd?: string;
    customEpitaph?: string;
  }
): Omit<HallPastLifeRecord, 'id' | 'endedAt'> {
  const houseName = formatHouseNameVi(save.student.houseId);
  const bloodName = formatBloodStatusVi(save.student.origin.bloodStatus);
  const birthYear = Number((save.student.birthDate || '').slice(0, 4)) || 1980;
  const ageAtEnd = Math.max(11, save.worldClock.year - birthYear);
  const ageOrYear = save.student.houseConfirmedBySorting
    ? `Năm Nhất 1991–1992 (${ageAtEnd} tuổi)`
    : `Trước Phân Loại (${ageAtEnd} tuổi)`;

  const highlights: string[] = [];
  if (save.student.wandSummary) {
    highlights.push(`Sở hữu đũa phép: ${save.student.wandSummary}`);
  }
  const unlockedSpells = Object.entries(save.spells)
    .filter(([, p]) => p.unlocked && p.castsSucceeded > 0)
    .map(([id]) => id.replace(/^spell_/, '').replace(/_/g, ' '));
  if (unlockedSpells.length > 0) {
    highlights.push(`Làm chủ bùa chú: ${unlockedSpells.slice(0, 3).join(', ')}`);
  }
  if (save.highestDivergenceLevel >= 3) {
    highlights.push(
      `Tạo nhánh lịch sử thay thế (Divergence Cấp ${save.highestDivergenceLevel})`
    );
  } else {
    const completedQuests = Object.values(save.quests).filter(
      (q) => q.status === 'COMPLETED' || q.status === 'ALTERNATIVE_COMPLETED'
    );
    if (completedQuests.length > 0) {
      highlights.push(`Hoàn thành: ${completedQuests[0].title}`);
    }
  }
  if (highlights.length === 0 && save.personalChronicle.length > 0) {
    highlights.push(save.personalChronicle[0]);
  }
  if (highlights.length === 0) {
    highlights.push(`Bước chân qua ${save.unlockedLocationIds.length} khu vực của thế giới phù thủy`);
  }

  const defaultCause =
    params.reasonKind === 'death'
      ? 'Ngã xuống sau tai nạn phép thuật nghiêm trọng khiến sinh lực cạn kiệt hoàn toàn (HP 0).'
      : `Hoàn thành chặng đường niên khóa ${save.worldClock.year} và khép lại hành trình tại Hogwarts.`;
  const causeOfEnd = params.causeOfEnd?.trim() || defaultCause;

  return {
    name: save.student.fullName,
    house: houseName,
    bloodStatus: bloodName,
    ageOrYear,
    causeOfEnd,
    highlights: highlights.slice(0, 3),
    epitaph:
      params.customEpitaph?.trim() ||
      buildDeterministicEpitaph(houseName, causeOfEnd, save.student.fullName),
  };
}

export function buildHallRecordFromWizardCharacter(
  char: WizardCharacter,
  prog: CharacterProgression | null,
  params: {
    reasonKind: 'death' | 'completed';
    causeOfEnd?: string;
    house?: string;
    customEpitaph?: string;
  }
): Omit<HallPastLifeRecord, 'id' | 'endedAt'> {
  const houseName = params.house?.trim() || 'Tự Do / Đa Học Viện';
  const bloodName = formatBloodStatusVi(char.background.magicLineage);
  const levelText = prog
    ? `Cấp ${prog.overallLevel} · ${char.identity.startingAge} tuổi`
    : `${char.identity.startingAge} tuổi`;

  const highlights: string[] = [];
  if (prog) {
    const masteredSkills = prog.skills
      .filter((s) => s.level >= 2)
      .slice(0, 2)
      .map((s) => s.name);
    if (masteredSkills.length > 0) {
      highlights.push(`Kỹ năng nổi trội: ${masteredSkills.join(', ')}`);
    }
    const unlockedSkillsCount = prog.skills.filter((s) => s.unlocked).length;
    highlights.push(`Đạt cấp độ phù thủy ${prog.overallLevel} (${unlockedSkillsCount} kỹ năng khai mở)`);
  }
  if (char.personality.prominentTraits) {
    highlights.push(`Khí chất: ${char.personality.prominentTraits}`);
  }

  const defaultCause =
    params.reasonKind === 'death'
      ? 'Chấm dứt sinh mệnh sau biến cố phép thuật nghiêm trọng.'
      : `Khép lại trọn vẹn một kiếp sống phù thủy ở tuổi ${char.identity.startingAge}.`;
  const causeOfEnd = params.causeOfEnd?.trim() || defaultCause;

  return {
    name: char.identity.fullName,
    house: houseName,
    bloodStatus: bloodName,
    ageOrYear: levelText,
    causeOfEnd,
    highlights: highlights.slice(0, 3),
    epitaph:
      params.customEpitaph?.trim() ||
      buildDeterministicEpitaph(houseName, causeOfEnd, char.identity.fullName),
  };
}
