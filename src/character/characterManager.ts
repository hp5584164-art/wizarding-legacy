import type { DataManager } from '../storage/dataManager';
import type { MemoryManager } from '../ai/memoryManager';
import type {
  CharacterDraft,
  CharacterHistoryEntry,
  CharacterSecretEntry,
  PublicCharacterProfile,
  WizardCharacter,
} from '../types/character';
import type { StorageOperationResult } from '../types/worldEngine';

const CHARACTER_LIST_DOMAIN_KEY = 'characters_roster_v1';
const CHARACTER_DRAFT_DOMAIN_KEY = 'character_draft_v1';

export function generateUniqueCharacterId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36);
  return `char_${time}_${rand}`;
}

export function createEmptyCharacter(ownerPlayerId: string): WizardCharacter {
  const now = new Date().toISOString();
  return {
    identity: {
      characterId: generateUniqueCharacterId(),
      ownerPlayerId,
      fullName: '',
      nickname: '',
      birthDate: '',
      startingAge: 11,
      gender: 'Nữ',
      pronouns: 'Cô ấy / Nàng',
      originRegion: 'Thung Lũng Sương Bạc (Anh Quốc)',
      createdAt: now,
      updatedAt: now,
      status: 'draft',
    },
    appearance: {
      hairStyle: 'long_wavy',
      hairColor: 'obsidian',
      eyeColor: 'amber_gold',
      skinTone: 'warm_ivory',
      faceShape: 'oval',
      heightCategory: 'average',
      bodyBuild: 'balanced',
      distinguishingMark: 'none',
      outfitStyle: 'academy_robe',
      overallVibe: 'scholar_mystic',
      customDescription: '',
      portraitConfig: {
        mode: 'procedural_svg',
        customPortraitUrl: null,
      },
    },
    background: {
      magicLineage: 'mixed_heritage',
      socialStanding: 'ordinary',
      familyNote: '',
      homelandDetail: '',
    },
    past: {
      upbringingPlace: '',
      memorableMemory: '',
      importantRelative: '',
      influentialPerson: '',
      pastAchievement: '',
      turningEvent: '',
      pride: '',
      regret: '',
      compiledBiography: '',
    },
    personality: {
      strengths: '',
      weaknesses: '',
      prominentTraits: '',
      likes: '',
      dislikes: '',
      fears: '',
      ambitions: '',
      personalValues: '',
      stressResponse: '',
      naturalDescription: '',
    },
    secrets: {
      personalSecret: { text: '', privacyLevel: 'owner_only' },
      familySecret: { text: '', privacyLevel: 'owner_only' },
      hiddenFromOthers: { text: '', privacyLevel: 'owner_only' },
      undiscoveredTruth: { text: '', privacyLevel: 'future_revealable' },
      secretGoal: { text: '', privacyLevel: 'owner_only' },
    },
    seedUsed: null,
    history: [],
  };
}

export function createEmptyDraft(ownerPlayerId: string): CharacterDraft {
  return {
    draftId: `draft_${Date.now().toString(36)}`,
    ownerPlayerId,
    currentStep: 0,
    lockedSections: {
      identity: false,
      appearance: false,
      background: false,
      past: false,
      personality: false,
      secrets: false,
    },
    data: createEmptyCharacter(ownerPlayerId),
    updatedAt: new Date().toISOString(),
  };
}

export interface CharacterValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateCharacterName(fullName: string): {
  valid: boolean;
  sanitized: string;
  error?: string;
} {
  if (typeof fullName !== 'string') {
    return { valid: false, sanitized: '', error: 'Tên nhân vật không hợp lệ.' };
  }
  const trimmed = fullName.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2) {
    return {
      valid: false,
      sanitized: trimmed,
      error: 'Tên đầy đủ của nhân vật phải có ít nhất 2 ký tự.',
    };
  }
  if (trimmed.length > 60) {
    return {
      valid: false,
      sanitized: trimmed,
      error: 'Tên đầy đủ không được vượt quá 60 ký tự.',
    };
  }
  if (/[<>{}`\\]/.test(trimmed)) {
    return {
      valid: false,
      sanitized: trimmed,
      error: 'Tên nhân vật không được chứa ký tự đặc biệt như < > { } ` \\.',
    };
  }
  return { valid: true, sanitized: trimmed };
}

export function validateCompleteCharacter(
  character: WizardCharacter
): CharacterValidationResult {
  const errors: string[] = [];

  const nameCheck = validateCharacterName(character.identity.fullName);
  if (!nameCheck.valid && nameCheck.error) {
    errors.push(nameCheck.error);
  }

  if (!character.identity.birthDate || character.identity.birthDate.trim().length === 0) {
    errors.push('Vui lòng chọn hoặc nhập ngày sinh cho nhân vật.');
  }

  const age = Number(character.identity.startingAge);
  if (!Number.isFinite(age) || age < 10 || age > 80) {
    errors.push('Tuổi bắt đầu phải nằm trong khoảng từ 10 đến 80.');
  }

  if (!character.identity.originRegion.trim()) {
    errors.push('Vui lòng chọn quê quán / quốc tịch trong thế giới phép thuật.');
  }

  if (!character.background.familyNote.trim()) {
    errors.push('Vui lòng chọn gợi ý hoặc viết đôi dòng về hoàn cảnh gia đình.');
  }

  if (
    !character.personality.prominentTraits.trim() &&
    !character.personality.naturalDescription.trim()
  ) {
    errors.push('Vui lòng mô tả ít nhất tính cách nổi bật hoặc lời miêu tả tự nhiên.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Chiếu nhân vật sang hồ sơ công khai, tuyệt đối ẩn các bí mật riêng tư (owner_only / future_revealable).
 */
export function buildPublicProfile(
  character: WizardCharacter
): PublicCharacterProfile {
  const secretList: CharacterSecretEntry[] = [
    character.secrets.personalSecret,
    character.secrets.familySecret,
    character.secrets.hiddenFromOthers,
    character.secrets.undiscoveredTruth,
    character.secrets.secretGoal,
  ];

  const publicHints = secretList
    .filter((entry) => entry.privacyLevel === 'public_hint' && entry.text.trim().length > 0)
    .map((entry) => entry.text.trim());

  return {
    characterId: character.identity.characterId,
    ownerPlayerId: character.identity.ownerPlayerId,
    fullName: character.identity.fullName,
    nickname: character.identity.nickname,
    startingAge: character.identity.startingAge,
    gender: character.identity.gender,
    pronouns: character.identity.pronouns,
    originRegion: character.identity.originRegion,
    status: character.identity.status,
    createdAt: character.identity.createdAt,
    appearance: { ...character.appearance },
    backgroundPublicSummary: {
      magicLineage: character.background.magicLineage,
      socialStanding: character.background.socialStanding,
      homelandDetail: character.background.homelandDetail,
    },
    compiledBiography: character.past.compiledBiography,
    personalityPublicSummary: {
      prominentTraits: character.personality.prominentTraits,
      likes: character.personality.likes,
      naturalDescription: character.personality.naturalDescription,
    },
    publicHints,
  };
}

/**
 * CharacterManager quản lý toàn bộ vòng đời nhân vật qua DataManager & StorageAdapter.
 * - Hỗ trợ lưu bản nháp, tạo nhiều nhân vật, xem hồ sơ công khai/riêng tư, chỉnh sửa và xóa có xác nhận.
 * - Bảo vệ phân tách chủ sở hữu (ownerPlayerId).
 */
export class CharacterManager {
  private readonly dataManager: DataManager;
  private readonly memoryManager: MemoryManager;

  constructor(dataManager: DataManager, memoryManager: MemoryManager) {
    this.dataManager = dataManager;
    this.memoryManager = memoryManager;
  }

  async saveDraft(
    actorPlayerId: string,
    draft: CharacterDraft
  ): Promise<StorageOperationResult<CharacterDraft>> {
    if (draft.ownerPlayerId !== actorPlayerId) {
      return {
        ok: false,
        error: 'Từ chối lưu bản nháp: không đúng chủ sở hữu.',
      };
    }

    const updated: CharacterDraft = {
      ...draft,
      updatedAt: new Date().toISOString(),
    };
    const res = await this.dataManager.saveScopedData(
      actorPlayerId,
      draft.ownerPlayerId,
      CHARACTER_DRAFT_DOMAIN_KEY,
      updated
    );
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    return { ok: true, data: updated };
  }

  async loadDraft(
    actorPlayerId: string,
    targetPlayerId: string
  ): Promise<StorageOperationResult<CharacterDraft | null>> {
    return this.dataManager.loadScopedData<CharacterDraft>(
      actorPlayerId,
      targetPlayerId,
      CHARACTER_DRAFT_DOMAIN_KEY
    );
  }

  async clearDraft(actorPlayerId: string): Promise<StorageOperationResult<void>> {
    return this.dataManager.saveScopedData<CharacterDraft | null>(
      actorPlayerId,
      actorPlayerId,
      CHARACTER_DRAFT_DOMAIN_KEY,
      null
    );
  }

  async listCharacters(
    actorPlayerId: string,
    targetPlayerId: string = actorPlayerId
  ): Promise<StorageOperationResult<WizardCharacter[]>> {
    const res = await this.dataManager.loadScopedData<WizardCharacter[]>(
      actorPlayerId,
      targetPlayerId,
      CHARACTER_LIST_DOMAIN_KEY
    );
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    return { ok: true, data: Array.isArray(res.data) ? res.data : [] };
  }

  async finalizeCharacter(
    actorPlayerId: string,
    draft: CharacterDraft
  ): Promise<StorageOperationResult<WizardCharacter>> {
    if (draft.ownerPlayerId !== actorPlayerId) {
      return {
        ok: false,
        error: 'Từ chối tạo nhân vật: bạn không phải chủ sở hữu bản nháp này.',
      };
    }

    const validation = validateCompleteCharacter(draft.data);
    if (!validation.valid) {
      return {
        ok: false,
        error: validation.errors.join(' '),
      };
    }

    const listRes = await this.listCharacters(actorPlayerId, actorPlayerId);
    if (!listRes.ok) {
      return { ok: false, error: listRes.error };
    }

    const existingList = listRes.data ?? [];
    const now = new Date().toISOString();
    const nameCheck = validateCharacterName(draft.data.identity.fullName);

    // Đảm bảo ID duy nhất, không bao giờ dùng tên làm ID
    let finalCharacterId = draft.data.identity.characterId;
    if (
      !finalCharacterId ||
      existingList.some((c) => c.identity.characterId === finalCharacterId)
    ) {
      finalCharacterId = generateUniqueCharacterId();
    }

    const createdEntry: CharacterHistoryEntry = {
      id: `hist_${Date.now().toString(36)}`,
      timestamp: now,
      action: 'created',
      summary: `Khởi tạo nhân vật "${nameCheck.sanitized}" (${draft.data.identity.originRegion}).`,
    };

    const finalized: WizardCharacter = {
      ...JSON.parse(JSON.stringify(draft.data)),
      identity: {
        ...draft.data.identity,
        characterId: finalCharacterId,
        ownerPlayerId: actorPlayerId,
        fullName: nameCheck.sanitized,
        nickname: draft.data.identity.nickname.trim(),
        createdAt: now,
        updatedAt: now,
        status: 'active',
      },
      history: [...draft.data.history, createdEntry],
    };

    const nextList = [finalized, ...existingList];
    const saveRes = await this.dataManager.saveScopedData(
      actorPlayerId,
      actorPlayerId,
      CHARACTER_LIST_DOMAIN_KEY,
      nextList
    );

    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }

    await this.clearDraft(actorPlayerId);
    this.syncCharacterToMemory(finalized);
    return { ok: true, data: finalized };
  }

  async updateCharacter(
    actorPlayerId: string,
    updatedCharacter: WizardCharacter,
    action: CharacterHistoryEntry['action'],
    summary: string
  ): Promise<StorageOperationResult<WizardCharacter>> {
    if (updatedCharacter.identity.ownerPlayerId !== actorPlayerId) {
      return {
        ok: false,
        error: 'Từ chối chỉnh sửa: không có quyền đối với nhân vật của người chơi khác.',
      };
    }

    const validation = validateCompleteCharacter(updatedCharacter);
    if (!validation.valid) {
      return { ok: false, error: validation.errors.join(' ') };
    }

    const listRes = await this.listCharacters(actorPlayerId, actorPlayerId);
    if (!listRes.ok || !listRes.data) {
      return { ok: false, error: listRes.error || 'Không thể tải danh sách nhân vật.' };
    }

    const idx = listRes.data.findIndex(
      (c) => c.identity.characterId === updatedCharacter.identity.characterId
    );
    if (idx === -1) {
      return { ok: false, error: 'Không tìm thấy nhân vật cần cập nhật.' };
    }

    const now = new Date().toISOString();
    const historyEntry: CharacterHistoryEntry = {
      id: `hist_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      timestamp: now,
      action,
      summary,
    };

    const nextChar: WizardCharacter = {
      ...updatedCharacter,
      identity: {
        ...updatedCharacter.identity,
        updatedAt: now,
      },
      history: [...updatedCharacter.history, historyEntry].slice(-40),
    };

    const nextList = [...listRes.data];
    nextList[idx] = nextChar;

    const saveRes = await this.dataManager.saveScopedData(
      actorPlayerId,
      actorPlayerId,
      CHARACTER_LIST_DOMAIN_KEY,
      nextList
    );
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }

    this.syncCharacterToMemory(nextChar);
    return { ok: true, data: nextChar };
  }

  async deleteCharacter(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string
  ): Promise<StorageOperationResult<void>> {
    if (actorPlayerId !== targetOwnerId) {
      return {
        ok: false,
        error: 'Từ chối xóa: không thể xóa nhân vật thuộc về người chơi khác.',
      };
    }

    const listRes = await this.listCharacters(actorPlayerId, targetOwnerId);
    if (!listRes.ok || !listRes.data) {
      return { ok: false, error: listRes.error };
    }

    const nextList = listRes.data.filter(
      (c) => c.identity.characterId !== characterId
    );
    return this.dataManager.saveScopedData(
      actorPlayerId,
      targetOwnerId,
      CHARACTER_LIST_DOMAIN_KEY,
      nextList
    );
  }

  /**
   * Đồng bộ tóm tắt nhân vật vào MemoryManager (không tự gọi Gemini).
   * Lưu ý: Không đưa bí mật owner_only vào phần công khai.
   */
  syncCharacterToMemory(character: WizardCharacter): void {
    this.memoryManager.setCharacterSnapshot(character.identity.ownerPlayerId, {
      characterId: character.identity.characterId,
      name: character.identity.fullName,
      age: character.identity.startingAge,
      originRegion: character.identity.originRegion,
      magicLineage: character.background.magicLineage,
      socialStanding: character.background.socialStanding,
    });
  }
}
