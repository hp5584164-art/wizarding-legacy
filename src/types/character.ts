/**
 * Định nghĩa cấu trúc dữ liệu cho Hệ thống Tạo Nhân Vật & Danh Tính (Prompt 03).
 * Hỗ trợ phân quyền thông tin công khai/riêng tư, lưu bản nháp, lịch sử thay đổi và mở rộng hình ảnh sau này.
 */

export type CharacterStatus = 'draft' | 'active' | 'archived';

export type MagicLineageType =
  | 'wizarding_family'
  | 'no_magic_tradition'
  | 'mixed_heritage'
  | 'raised_by_others';

export type SocialStandingType =
  | 'high_status'
  | 'ordinary'
  | 'hardship'
  | 'ancient_secret';

export type SecretPrivacyLevel =
  | 'public_hint'
  | 'owner_only'
  | 'future_revealable';

export interface CharacterIdentity {
  characterId: string;
  ownerPlayerId: string;
  fullName: string;
  nickname: string;
  birthDate: string;
  startingAge: number;
  gender: string;
  pronouns: string;
  originRegion: string;
  createdAt: string;
  updatedAt: string;
  status: CharacterStatus;
}

export interface CharacterPortraitConfig {
  mode: 'procedural_svg' | 'custom_url';
  customPortraitUrl: string | null;
}

export interface CharacterAppearance {
  hairStyle: string;
  hairColor: string;
  eyeColor: string;
  skinTone: string;
  faceShape: string;
  heightCategory: string;
  bodyBuild: string;
  distinguishingMark: string;
  outfitStyle: string;
  overallVibe: string;
  customDescription: string;
  portraitConfig: CharacterPortraitConfig;
}

export interface CharacterBackground {
  magicLineage: MagicLineageType;
  socialStanding: SocialStandingType;
  familyNote: string;
  homelandDetail: string;
}

export interface CharacterPast {
  upbringingPlace: string;
  memorableMemory: string;
  importantRelative: string;
  influentialPerson: string;
  pastAchievement: string;
  turningEvent: string;
  pride: string;
  regret: string;
  compiledBiography: string;
}

export interface CharacterPersonality {
  strengths: string;
  weaknesses: string;
  prominentTraits: string;
  likes: string;
  dislikes: string;
  fears: string;
  ambitions: string;
  personalValues: string;
  stressResponse: string;
  naturalDescription: string;
}

export interface CharacterSecretEntry {
  text: string;
  privacyLevel: SecretPrivacyLevel;
}

export interface CharacterSecrets {
  personalSecret: CharacterSecretEntry;
  familySecret: CharacterSecretEntry;
  hiddenFromOthers: CharacterSecretEntry;
  undiscoveredTruth: CharacterSecretEntry;
  secretGoal: CharacterSecretEntry;
}

export interface CharacterHistoryEntry {
  id: string;
  timestamp: string;
  action:
    | 'created'
    | 'updated_identity'
    | 'updated_appearance'
    | 'updated_background'
    | 'updated_past'
    | 'updated_personality'
    | 'updated_secrets'
    | 'ai_assisted_edit';
  summary: string;
}

export interface WizardCharacter {
  identity: CharacterIdentity;
  appearance: CharacterAppearance;
  background: CharacterBackground;
  past: CharacterPast;
  personality: CharacterPersonality;
  secrets: CharacterSecrets;
  seedUsed: string | null;
  history: CharacterHistoryEntry[];
}

export type WizardStepIndex = 0 | 1 | 2 | 3 | 4 | 5;

export interface CharacterDraft {
  draftId: string;
  ownerPlayerId: string;
  currentStep: WizardStepIndex;
  lockedSections: {
    identity: boolean;
    appearance: boolean;
    background: boolean;
    past: boolean;
    personality: boolean;
    secrets: boolean;
  };
  data: WizardCharacter;
  updatedAt: string;
}

export interface PublicCharacterProfile {
  characterId: string;
  ownerPlayerId: string;
  fullName: string;
  nickname: string;
  startingAge: number;
  gender: string;
  pronouns: string;
  originRegion: string;
  status: CharacterStatus;
  createdAt: string;
  appearance: CharacterAppearance;
  backgroundPublicSummary: {
    magicLineage: MagicLineageType;
    socialStanding: SocialStandingType;
    homelandDetail: string;
  };
  compiledBiography: string;
  personalityPublicSummary: {
    prominentTraits: string;
    likes: string;
    naturalDescription: string;
  };
  publicHints: string[];
}

export type AIWriterTaskType =
  | 'biography'
  | 'expand_memory'
  | 'personality'
  | 'family_context'
  | 'secret_suggestion'
  | 'depth_details';
