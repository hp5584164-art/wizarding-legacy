/**
 * Kiểu dữ liệu cho Hệ thống Chỉ số, Thiên phú, Năng lực Phép thuật & Tiến trình (Prompt 04).
 */

export type BaseAttributeKey =
  | 'intelligence'
  | 'concentration'
  | 'willpower'
  | 'creativity'
  | 'memory'
  | 'observation'
  | 'dexterity'
  | 'emotionalControl';

export type MagicCapabilityKey =
  | 'magicalPotential'
  | 'magicalControl'
  | 'spellPrecision'
  | 'magicalStability'
  | 'magicalAwareness'
  | 'magicalEndurance';

export type SkillBranchId =
  | 'charms'
  | 'transfiguration'
  | 'potions'
  | 'herbology'
  | 'defense_arts'
  | 'divination'
  | 'ancient_runes'
  | 'magical_creatures'
  | 'dark_arts';

export type ProgressionChangeSource =
  | 'initial_creation'
  | 'practice'
  | 'study'
  | 'experience'
  | 'success'
  | 'failure'
  | 'habit'
  | 'life_event'
  | 'engine_balance';

export type MasteryTier =
  | 'Chưa khai mở'
  | 'Sơ nhập'
  | 'Thông thạo'
  | 'Tinh chuyên'
  | 'Đại sư';

export interface StatChangeRecord {
  id: string;
  beforeValue: number;
  afterValue: number;
  reason: string;
  source: ProgressionChangeSource;
  timestamp: string;
}

export interface AttributeRecord {
  key: BaseAttributeKey;
  label: string;
  description: string;
  currentValue: number;
  potentialValue: number;
  growthCap: number;
  lastChangeSource: ProgressionChangeSource;
  history: StatChangeRecord[];
}

export interface MagicCapabilityRecord {
  key: MagicCapabilityKey;
  label: string;
  description: string;
  kind: 'innate' | 'trainable';
  currentValue: number;
  potentialValue: number;
  growthCap: number;
  lastChangeSource: ProgressionChangeSource;
  history: StatChangeRecord[];
}

export interface AptitudeDefinition {
  aptitudeId: string;
  name: string;
  rarity: 'common' | 'uncommon' | 'rare';
  dropWeight: number;
  summary: string;
  strengthNote: string;
  limitationNote: string;
  softAffinityAttributes: BaseAttributeKey[];
}

export interface CharacterAptitude {
  aptitudeId: string;
  name: string;
  rarity: 'common' | 'uncommon' | 'rare';
  summary: string;
  strengthNote: string;
  limitationNote: string;
  discoveredAt: string;
}

export interface SkillUnlockConditions {
  minOverallLevel: number;
  requiredAttributes?: Partial<Record<BaseAttributeKey, number>>;
  requiredMagicCapabilities?: Partial<Record<MagicCapabilityKey, number>>;
  requiredSkills?: Array<{ skillId: string; minLevel: number }>;
  note: string;
}

export interface SkillRecord {
  skillId: string;
  branchId: SkillBranchId;
  name: string;
  description: string;
  level: number;
  maxLevel: number;
  experience: number;
  experienceToNext: number;
  masteryTier: MasteryTier;
  unlocked: boolean;
  unlockConditions: SkillUnlockConditions;
  history: StatChangeRecord[];
}

export interface AchievementRecord {
  achievementId: string;
  title: string;
  description: string;
  unlockedAt: string;
}

export interface ProgressionAuditEntry {
  id: string;
  characterId: string;
  targetType: 'attribute' | 'magic_capability' | 'skill' | 'aptitude' | 'overall';
  targetKey: string;
  targetLabel: string;
  beforeValue: number | string;
  afterValue: number | string;
  reason: string;
  timestamp: string;
  source: ProgressionChangeSource;
}

export interface CharacterProgression {
  characterId: string;
  ownerPlayerId: string;
  overallLevel: number;
  overallXp: number;
  overallXpToNext: number;
  sessionXpEarned: number;
  sessionXpCap: number;
  lastXpGrantAt: string | null;
  attributes: Record<BaseAttributeKey, AttributeRecord>;
  magicCapabilities: Record<MagicCapabilityKey, MagicCapabilityRecord>;
  aptitudes: CharacterAptitude[];
  skills: SkillRecord[];
  achievements: AchievementRecord[];
  auditLog: ProgressionAuditEntry[];
  updatedAt: string;
}

export type AIProgressionTaskType =
  | 'explain_capabilities'
  | 'describe_aptitudes'
  | 'suggest_growth_path'
  | 'summarize_progress';
