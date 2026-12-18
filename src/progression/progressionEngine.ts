import { createSeededRng } from '../character/characterRandomizer';
import type { WizardCharacter } from '../types/character';
import type {
  AttributeRecord,
  BaseAttributeKey,
  CharacterAptitude,
  CharacterProgression,
  MagicCapabilityKey,
  MagicCapabilityRecord,
  MasteryTier,
  ProgressionAuditEntry,
  ProgressionChangeSource,
  SkillRecord,
  StatChangeRecord,
} from '../types/progression';
import {
  APTITUDE_CATALOG,
  BASE_ATTRIBUTE_META,
  MAGIC_CAPABILITY_META,
  PROGRESSION_CONFIG,
  SKILL_TEMPLATES,
} from './progressionCatalog';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function computeMasteryTier(unlocked: boolean, level: number): MasteryTier {
  if (!unlocked || level <= 0) {
    return 'Chưa khai mở';
  }
  if (level <= 2) {
    return 'Sơ nhập';
  }
  if (level <= 5) {
    return 'Thông thạo';
  }
  if (level <= 8) {
    return 'Tinh chuyên';
  }
  return 'Đại sư';
}

export function computeSkillXpToNext(level: number): number {
  return 80 + Math.max(1, level) * 45;
}

export function computeOverallXpToNext(overallLevel: number): number {
  return 150 + Math.max(1, overallLevel) * 75;
}

/**
 * Cơ chế giảm hiệu quả khi đạt mức cao (diminishing returns) và chống tăng quá mức:
 * - Không bao giờ vượt growthCap hoặc potentialValue nếu là tăng tự nhiên thông thường.
 * - Mức càng cao, lượng tăng thực tế càng chậm lại.
 */
export function applyDiminishingStatGain(
  currentValue: number,
  rawDelta: number,
  potentialValue: number,
  growthCap: number
): number {
  if (!Number.isFinite(rawDelta) || rawDelta === 0) {
    return currentValue;
  }

  const effectiveCeiling = Math.min(growthCap, PROGRESSION_CONFIG.MAX_STAT_CAP);
  if (rawDelta < 0) {
    return clamp(Math.round(currentValue + rawDelta), PROGRESSION_CONFIG.MIN_STAT_VALUE, effectiveCeiling);
  }

  let efficiency = 1;
  if (currentValue >= 85) {
    efficiency = 0.25;
  } else if (currentValue >= 70) {
    efficiency = 0.5;
  } else if (currentValue >= potentialValue) {
    efficiency = 0.35;
  }

  const scaledDelta = Math.max(1, Math.round(rawDelta * efficiency));
  return clamp(currentValue + scaledDelta, PROGRESSION_CONFIG.MIN_STAT_VALUE, effectiveCeiling);
}

/**
 * Sinh thiên phú ban đầu theo xác suất minh bạch và Seed có thể tái lập.
 * Mỗi nhân vật khởi đầu có 1 thiên phú phổ thông/ít gặp và cơ hội nhỏ (14%) có thêm 1 thiên phú hiếm.
 */
export function rollInitialAptitudes(
  seed: string,
  nowIso: string
): CharacterAptitude[] {
  const rng = createSeededRng(`${seed}:aptitudes`);
  const commonPool = APTITUDE_CATALOG.filter((a) => a.rarity !== 'rare');
  const rarePool = APTITUDE_CATALOG.filter((a) => a.rarity === 'rare');

  const pickWeighted = <T extends { dropWeight: number }>(pool: T[]): T => {
    const total = pool.reduce((sum, item) => sum + item.dropWeight, 0);
    let roll = rng() * total;
    for (const item of pool) {
      roll -= item.dropWeight;
      if (roll <= 0) {
        return item;
      }
    }
    return pool[pool.length - 1];
  };

  const first = pickWeighted(commonPool);
  const chosen: CharacterAptitude[] = [
    {
      aptitudeId: first.aptitudeId,
      name: first.name,
      rarity: first.rarity,
      summary: first.summary,
      strengthNote: first.strengthNote,
      limitationNote: first.limitationNote,
      discoveredAt: nowIso,
    },
  ];

  // Xác suất thiên phú hiếm rõ ràng (PROGRESSION_CONFIG.RARE_APTITUDE_CHANCE)
  if (rng() < PROGRESSION_CONFIG.RARE_APTITUDE_CHANCE && rarePool.length > 0) {
    const rare = pickWeighted(rarePool);
    chosen.push({
      aptitudeId: rare.aptitudeId,
      name: rare.name,
      rarity: rare.rarity,
      summary: rare.summary,
      strengthNote: rare.strengthNote,
      limitationNote: rare.limitationNote,
      discoveredAt: nowIso,
    });
  }

  return chosen;
}

/**
 * Tạo hệ thống chỉ số khởi đầu phù hợp độ tuổi và xuất thân.
 * Tuyệt đối không cho chỉ số tối đa ngay từ đầu, và phân tách Tiềm năng bẩm sinh với Năng lực rèn luyện.
 */
export function createInitialProgression(
  character: WizardCharacter,
  explicitSeed?: string
): CharacterProgression {
  const now = new Date().toISOString();
  const seed = explicitSeed || character.seedUsed || character.identity.characterId;
  const rng = createSeededRng(`${seed}:stats`);

  const age = clamp(Number(character.identity.startingAge) || 11, 10, 80);
  // Tuổi lớn hơn có nền tảng khởi đầu nhỉnh hơn nhẹ, nhưng vẫn còn rất xa ngưỡng tối đa
  const ageOffset = Math.min(10, Math.max(0, Math.floor((age - 11) * 0.9)));

  const lineageBonus: Partial<Record<BaseAttributeKey, number>> = {};
  if (character.background.magicLineage === 'wizarding_family') {
    lineageBonus.memory = 2;
  } else if (character.background.magicLineage === 'no_magic_tradition') {
    lineageBonus.observation = 2;
  } else if (character.background.magicLineage === 'mixed_heritage') {
    lineageBonus.creativity = 2;
  } else if (character.background.magicLineage === 'raised_by_others') {
    lineageBonus.willpower = 2;
  }

  const standingBonus: Partial<Record<BaseAttributeKey, number>> = {};
  if (character.background.socialStanding === 'high_status') {
    standingBonus.emotionalControl = 2;
  } else if (character.background.socialStanding === 'hardship') {
    standingBonus.willpower = 2;
  } else if (character.background.socialStanding === 'ancient_secret') {
    standingBonus.intelligence = 2;
  } else {
    standingBonus.dexterity = 2;
  }

  const aptitudes = rollInitialAptitudes(seed, now);

  const attributes = {} as Record<BaseAttributeKey, AttributeRecord>;
  for (const meta of BASE_ATTRIBUTE_META) {
    const baseRoll = 14 + Math.floor(rng() * 8); // 14..21
    const bonus = (lineageBonus[meta.key] ?? 0) + (standingBonus[meta.key] ?? 0);
    const currentValue = clamp(baseRoll + ageOffset + bonus, 10, 38);
    const potentialValue = clamp(68 + Math.floor(rng() * 23), 65, 95);

    const initRecord: StatChangeRecord = {
      id: `chg_${meta.key}_init`,
      beforeValue: 0,
      afterValue: currentValue,
      reason: `Khởi tạo phù hợp độ tuổi (${age}) và xuất thân.`,
      source: 'initial_creation',
      timestamp: now,
    };

    attributes[meta.key] = {
      key: meta.key,
      label: meta.label,
      description: meta.description,
      currentValue,
      potentialValue,
      growthCap: PROGRESSION_CONFIG.MAX_STAT_CAP,
      lastChangeSource: 'initial_creation',
      history: [initRecord],
    };
  }

  const magicCapabilities = {} as Record<MagicCapabilityKey, MagicCapabilityRecord>;
  for (const meta of MAGIC_CAPABILITY_META) {
    let currentValue: number;
    let potentialValue: number;

    if (meta.kind === 'innate') {
      // Tiềm năng phép thuật bẩm sinh có biên độ rộng hơn, nhưng không đồng nghĩa đã thành thạo
      currentValue = clamp(32 + Math.floor(rng() * 44), 30, 82);
      potentialValue = clamp(currentValue + 12, 70, 98);
    } else {
      // Các năng lực rèn luyện bắt đầu khiêm tốn (10..22 + tuổi nhẹ)
      currentValue = clamp(10 + Math.floor(rng() * 9) + Math.floor(ageOffset * 0.6), 8, 30);
      potentialValue = clamp(72 + Math.floor(rng() * 20), 68, 95);
    }

    const initRecord: StatChangeRecord = {
      id: `chg_${meta.key}_init`,
      beforeValue: 0,
      afterValue: currentValue,
      reason:
        meta.kind === 'innate'
          ? 'Cảm ứng ma thuật bẩm sinh khi khởi tạo.'
          : 'Mức rèn luyện sơ khởi ban đầu (cần luyện tập để phát triển).',
      source: 'initial_creation',
      timestamp: now,
    };

    magicCapabilities[meta.key] = {
      key: meta.key,
      label: meta.label,
      description: meta.description,
      kind: meta.kind,
      currentValue,
      potentialValue,
      growthCap: PROGRESSION_CONFIG.MAX_STAT_CAP,
      lastChangeSource: 'initial_creation',
      history: [initRecord],
    };
  }

  const skills: SkillRecord[] = SKILL_TEMPLATES.map((tpl) => {
    const level = tpl.unlockedByDefault ? 1 : 0;
    return {
      skillId: tpl.skillId,
      branchId: tpl.branchId,
      name: tpl.name,
      description: tpl.description,
      level,
      maxLevel: PROGRESSION_CONFIG.MAX_SKILL_LEVEL,
      experience: 0,
      experienceToNext: computeSkillXpToNext(Math.max(1, level)),
      masteryTier: computeMasteryTier(tpl.unlockedByDefault, level),
      unlocked: tpl.unlockedByDefault,
      unlockConditions: tpl.unlockConditions,
      history: [],
    };
  });

  const auditLog: ProgressionAuditEntry[] = [
    {
      id: `aud_init_${Date.now().toString(36)}`,
      characterId: character.identity.characterId,
      targetType: 'overall',
      targetKey: 'initial_profile',
      targetLabel: 'Hồ sơ năng lực khởi đầu',
      beforeValue: 0,
      afterValue: 1,
      reason: `Thiết lập chỉ số khởi đầu cho "${character.identity.fullName}" (Tiềm năng phép thuật: ${magicCapabilities.magicalPotential.currentValue}, Kiểm soát phép: ${magicCapabilities.magicalControl.currentValue}).`,
      timestamp: now,
      source: 'initial_creation',
    },
  ];

  return {
    characterId: character.identity.characterId,
    ownerPlayerId: character.identity.ownerPlayerId,
    overallLevel: 1,
    overallXp: 0,
    overallXpToNext: computeOverallXpToNext(1),
    sessionXpEarned: 0,
    sessionXpCap: PROGRESSION_CONFIG.SESSION_XP_CAP,
    lastXpGrantAt: null,
    attributes,
    magicCapabilities,
    aptitudes,
    skills,
    achievements: [
      {
        achievementId: 'ach_awakened_spark',
        title: 'Khởi Điểm Hành Trình Phép Thuật',
        description: 'Hoàn tất thiết lập danh tính và thức tỉnh hồ sơ năng lực ban đầu.',
        unlockedAt: now,
      },
    ],
    auditLog,
    updatedAt: now,
  };
}

export function checkSkillUnlockEligibility(
  progression: CharacterProgression,
  skill: SkillRecord
): { eligible: boolean; missingReasons: string[] } {
  const missing: string[] = [];
  const cond = skill.unlockConditions;

  if (progression.overallLevel < cond.minOverallLevel) {
    missing.push(`Cần Cấp tổng quát ${cond.minOverallLevel} (hiện có ${progression.overallLevel}).`);
  }

  if (cond.requiredAttributes) {
    for (const [k, minVal] of Object.entries(cond.requiredAttributes)) {
      const attr = progression.attributes[k as BaseAttributeKey];
      if (!attr || (typeof minVal === 'number' && attr.currentValue < minVal)) {
        missing.push(
          `Cần ${attr?.label || k} ≥ ${minVal} (hiện có ${attr?.currentValue ?? 0}).`
        );
      }
    }
  }

  if (cond.requiredMagicCapabilities) {
    for (const [k, minVal] of Object.entries(cond.requiredMagicCapabilities)) {
      const cap = progression.magicCapabilities[k as MagicCapabilityKey];
      if (!cap || (typeof minVal === 'number' && cap.currentValue < minVal)) {
        missing.push(
          `Cần ${cap?.label || k} ≥ ${minVal} (hiện có ${cap?.currentValue ?? 0}).`
        );
      }
    }
  }

  if (cond.requiredSkills) {
    for (const reqSkill of cond.requiredSkills) {
      const found = progression.skills.find((s) => s.skillId === reqSkill.skillId);
      if (!found || !found.unlocked || found.level < reqSkill.minLevel) {
        missing.push(
          `Cần kỹ năng "${found?.name || reqSkill.skillId}" đạt cấp ${reqSkill.minLevel}.`
        );
      }
    }
  }

  return {
    eligible: missing.length === 0,
    missingReasons: missing,
  };
}

export interface StatUpdateInput {
  targetType: 'attribute' | 'magic_capability';
  key: BaseAttributeKey | MagicCapabilityKey;
  rawDelta: number;
  reason: string;
  source: ProgressionChangeSource;
}

export function applyValidatedStatChange(
  progression: CharacterProgression,
  input: StatUpdateInput
): { ok: boolean; next: CharacterProgression; error?: string } {
  if (!Number.isFinite(input.rawDelta) || input.rawDelta === 0) {
    return {
      ok: false,
      next: progression,
      error: 'Giá trị thay đổi chỉ số không hợp lệ.',
    };
  }
  if (!input.reason || input.reason.trim().length < 3) {
    return {
      ok: false,
      next: progression,
      error: 'Mọi thay đổi chỉ số phải có nguyên nhân rõ ràng.',
    };
  }

  const next: CharacterProgression = JSON.parse(
    JSON.stringify(progression)
  ) as CharacterProgression;
  const now = new Date().toISOString();

  if (input.targetType === 'attribute') {
    const attr = next.attributes[input.key as BaseAttributeKey];
    if (!attr) {
      return { ok: false, next: progression, error: 'Không tìm thấy thuộc tính cơ bản.' };
    }
    const before = attr.currentValue;
    const after = applyDiminishingStatGain(
      before,
      input.rawDelta,
      attr.potentialValue,
      attr.growthCap
    );
    attr.currentValue = after;
    attr.lastChangeSource = input.source;

    const rec: StatChangeRecord = {
      id: `chg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      beforeValue: before,
      afterValue: after,
      reason: input.reason.trim(),
      source: input.source,
      timestamp: now,
    };
    attr.history.push(rec);
    if (attr.history.length > 40) attr.history = attr.history.slice(-40);

    next.auditLog.push({
      id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      characterId: next.characterId,
      targetType: 'attribute',
      targetKey: attr.key,
      targetLabel: attr.label,
      beforeValue: before,
      afterValue: after,
      reason: input.reason.trim(),
      timestamp: now,
      source: input.source,
    });
  } else {
    const cap = next.magicCapabilities[input.key as MagicCapabilityKey];
    if (!cap) {
      return { ok: false, next: progression, error: 'Không tìm thấy năng lực phép thuật.' };
    }
    if (cap.kind === 'innate' && input.source !== 'life_event' && input.source !== 'engine_balance') {
      return {
        ok: false,
        next: progression,
        error: 'Tiềm năng phép thuật bẩm sinh không thể tự tăng qua luyện tập thông thường.',
      };
    }

    const before = cap.currentValue;
    const after = applyDiminishingStatGain(
      before,
      input.rawDelta,
      cap.potentialValue,
      cap.growthCap
    );
    cap.currentValue = after;
    cap.lastChangeSource = input.source;

    const rec: StatChangeRecord = {
      id: `chg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      beforeValue: before,
      afterValue: after,
      reason: input.reason.trim(),
      source: input.source,
      timestamp: now,
    };
    cap.history.push(rec);
    if (cap.history.length > 40) cap.history = cap.history.slice(-40);

    next.auditLog.push({
      id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      characterId: next.characterId,
      targetType: 'magic_capability',
      targetKey: cap.key,
      targetLabel: cap.label,
      beforeValue: before,
      afterValue: after,
      reason: input.reason.trim(),
      timestamp: now,
      source: input.source,
    });
  }

  if (next.auditLog.length > 80) {
    next.auditLog = next.auditLog.slice(-80);
  }
  next.updatedAt = now;
  return { ok: true, next };
}

export function applySkillExperience(
  progression: CharacterProgression,
  skillId: string,
  xpAmount: number,
  reason: string,
  source: ProgressionChangeSource
): { ok: boolean; next: CharacterProgression; leveledUp: boolean; error?: string } {
  if (!Number.isFinite(xpAmount) || xpAmount <= 0) {
    return {
      ok: false,
      next: progression,
      leveledUp: false,
      error: 'Lượng kinh nghiệm cộng thêm phải là số dương hợp lệ.',
    };
  }
  if (!reason || reason.trim().length < 3) {
    return {
      ok: false,
      next: progression,
      leveledUp: false,
      error: 'Cần ghi rõ nguyên nhân nhận kinh nghiệm.',
    };
  }

  const next: CharacterProgression = JSON.parse(
    JSON.stringify(progression)
  ) as CharacterProgression;

  const skill = next.skills.find((s) => s.skillId === skillId);
  if (!skill) {
    return {
      ok: false,
      next: progression,
      leveledUp: false,
      error: 'Không tìm thấy kỹ năng tương ứng.',
    };
  }
  if (!skill.unlocked) {
    return {
      ok: false,
      next: progression,
      leveledUp: false,
      error: `Kỹ năng "${skill.name}" chưa được mở khóa nên chưa thể tích lũy kinh nghiệm.`,
    };
  }

  // Giới hạn tốc độ tăng XP trong phiên (chống cày vô hạn trong thời gian ngắn)
  const remainingSessionBudget = Math.max(0, next.sessionXpCap - next.sessionXpEarned);
  if (remainingSessionBudget <= 0) {
    return {
      ok: false,
      next: progression,
      leveledUp: false,
      error: 'Đã chạm giới hạn kinh nghiệm rèn luyện trong phiên này để đảm bảo cân bằng.',
    };
  }

  const clampedGrant = Math.min(
    Math.floor(xpAmount),
    PROGRESSION_CONFIG.MAX_SINGLE_XP_GRANT,
    remainingSessionBudget
  );

  const now = new Date().toISOString();
  const levelBefore = skill.level;
  skill.experience += clampedGrant;
  next.sessionXpEarned += clampedGrant;
  next.lastXpGrantAt = now;

  let leveledUp = false;
  while (skill.level < skill.maxLevel && skill.experience >= skill.experienceToNext) {
    skill.experience -= skill.experienceToNext;
    skill.level += 1;
    skill.experienceToNext = computeSkillXpToNext(skill.level);
    skill.masteryTier = computeMasteryTier(true, skill.level);
    leveledUp = true;
  }
  if (skill.level >= skill.maxLevel) {
    skill.experience = 0;
  }

  // Cộng 50% XP kỹ năng vào tiến trình tổng quát
  const overallGain = Math.max(1, Math.floor(clampedGrant * 0.5));
  next.overallXp += overallGain;
  while (next.overallXp >= next.overallXpToNext) {
    next.overallXp -= next.overallXpToNext;
    next.overallLevel += 1;
    next.overallXpToNext = computeOverallXpToNext(next.overallLevel);
  }

  skill.history.push({
    id: `chg_${Date.now().toString(36)}`,
    beforeValue: levelBefore,
    afterValue: skill.level,
    reason: `${reason.trim()} (+${clampedGrant} XP)`,
    source,
    timestamp: now,
  });

  next.auditLog.push({
    id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    characterId: next.characterId,
    targetType: 'skill',
    targetKey: skill.skillId,
    targetLabel: skill.name,
    beforeValue: leveledUp ? `Cấp ${levelBefore}` : `${skill.experience - clampedGrant} XP`,
    afterValue: leveledUp ? `Cấp ${skill.level}` : `${skill.experience} XP (+${clampedGrant})`,
    reason: reason.trim(),
    timestamp: now,
    source,
  });

  if (next.auditLog.length > 80) {
    next.auditLog = next.auditLog.slice(-80);
  }
  next.updatedAt = now;
  return { ok: true, next, leveledUp };
}

export function attemptUnlockSkill(
  progression: CharacterProgression,
  skillId: string,
  source: ProgressionChangeSource = 'experience'
): { ok: boolean; next: CharacterProgression; error?: string } {
  const next: CharacterProgression = JSON.parse(
    JSON.stringify(progression)
  ) as CharacterProgression;

  const skill = next.skills.find((s) => s.skillId === skillId);
  if (!skill) {
    return { ok: false, next: progression, error: 'Không tìm thấy kỹ năng cần mở khóa.' };
  }
  if (skill.unlocked) {
    return { ok: false, next: progression, error: `Kỹ năng "${skill.name}" đã được mở sẵn.` };
  }

  const check = checkSkillUnlockEligibility(next, skill);
  if (!check.eligible) {
    return {
      ok: false,
      next: progression,
      error: `Chưa đủ điều kiện mở khóa "${skill.name}": ${check.missingReasons.join(' ')}`,
    };
  }

  const now = new Date().toISOString();
  skill.unlocked = true;
  skill.level = 1;
  skill.experience = 0;
  skill.experienceToNext = computeSkillXpToNext(1);
  skill.masteryTier = computeMasteryTier(true, 1);

  next.auditLog.push({
    id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    characterId: next.characterId,
    targetType: 'skill',
    targetKey: skill.skillId,
    targetLabel: skill.name,
    beforeValue: 'Đã khóa',
    afterValue: 'Cấp 1 (Sơ nhập)',
    reason: 'Đủ điều kiện khai mở kỹ năng mới.',
    timestamp: now,
    source,
  });

  next.updatedAt = now;
  return { ok: true, next };
}
