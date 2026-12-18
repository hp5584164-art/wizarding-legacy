import type { DataManager } from '../storage/dataManager';
import type { WizardCharacter } from '../types/character';
import type {
  CharacterProgression,
  ProgressionChangeSource,
} from '../types/progression';
import type { StorageOperationResult } from '../types/worldEngine';
import {
  applySkillExperience,
  applyValidatedStatChange,
  attemptUnlockSkill,
  createInitialProgression,
  type StatUpdateInput,
} from './progressionEngine';

function getProgressionDomainKey(characterId: string): string {
  return `character_progression_v1:${characterId}`;
}

/**
 * ProgressionManager quản lý lưu trữ, phân quyền và khóa tuần tự (mutex)
 * cho toàn bộ chỉ số, kỹ năng, kinh nghiệm và lịch sử phát triển của nhân vật.
 * - Hai yêu cầu cập nhật đồng thời cho cùng 1 characterId sẽ chạy nối tiếp nhau, không ghi đè lẫn nhau.
 */
export class ProgressionManager {
  private readonly dataManager: DataManager;
  private readonly characterLocks = new Map<string, Promise<unknown>>();

  constructor(dataManager: DataManager) {
    this.dataManager = dataManager;
  }

  private runWithCharacterLock<T>(
    characterId: string,
    operation: () => Promise<T>
  ): Promise<T> {
    const previous = this.characterLocks.get(characterId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => operation());
    this.characterLocks.set(
      characterId,
      next.finally(() => {
        if (this.characterLocks.get(characterId) === next) {
          this.characterLocks.delete(characterId);
        }
      })
    );
    return next;
  }

  async initializeForCharacter(
    actorPlayerId: string,
    character: WizardCharacter,
    explicitSeed?: string
  ): Promise<StorageOperationResult<CharacterProgression>> {
    if (character.identity.ownerPlayerId !== actorPlayerId) {
      return {
        ok: false,
        error: 'Từ chối khởi tạo chỉ số: không đúng chủ sở hữu nhân vật.',
      };
    }

    return this.runWithCharacterLock(character.identity.characterId, async () => {
      const existing = await this.dataManager.loadScopedData<CharacterProgression>(
        actorPlayerId,
        character.identity.ownerPlayerId,
        getProgressionDomainKey(character.identity.characterId)
      );

      if (existing.ok && existing.data) {
        return { ok: true, data: existing.data };
      }

      const initial = createInitialProgression(character, explicitSeed);
      const saveRes = await this.dataManager.saveScopedData(
        actorPlayerId,
        character.identity.ownerPlayerId,
        getProgressionDomainKey(character.identity.characterId),
        initial
      );
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }
      return { ok: true, data: initial };
    });
  }

  async loadProgression(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string
  ): Promise<StorageOperationResult<CharacterProgression | null>> {
    return this.dataManager.loadScopedData<CharacterProgression>(
      actorPlayerId,
      targetOwnerId,
      getProgressionDomainKey(characterId)
    );
  }

  async ensureProgression(
    actorPlayerId: string,
    character: WizardCharacter
  ): Promise<StorageOperationResult<CharacterProgression>> {
    const loaded = await this.loadProgression(
      actorPlayerId,
      character.identity.ownerPlayerId,
      character.identity.characterId
    );
    if (!loaded.ok) {
      return { ok: false, error: loaded.error };
    }
    if (loaded.data) {
      return { ok: true, data: loaded.data };
    }
    return this.initializeForCharacter(actorPlayerId, character);
  }

  async applyStatChange(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string,
    input: StatUpdateInput
  ): Promise<StorageOperationResult<CharacterProgression>> {
    if (actorPlayerId !== targetOwnerId) {
      return {
        ok: false,
        error: 'Từ chối cập nhật chỉ số: không có quyền đối với nhân vật của người chơi khác.',
      };
    }

    return this.runWithCharacterLock(characterId, async () => {
      const loaded = await this.loadProgression(actorPlayerId, targetOwnerId, characterId);
      if (!loaded.ok || !loaded.data) {
        return {
          ok: false,
          error: loaded.error || 'Chưa khởi tạo hồ sơ năng lực cho nhân vật.',
        };
      }

      const updated = applyValidatedStatChange(loaded.data, input);
      if (!updated.ok) {
        return { ok: false, error: updated.error };
      }

      const saveRes = await this.dataManager.saveScopedData(
        actorPlayerId,
        targetOwnerId,
        getProgressionDomainKey(characterId),
        updated.next
      );
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }
      return { ok: true, data: updated.next };
    });
  }

  async grantSkillExperience(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string,
    skillId: string,
    xpAmount: number,
    reason: string,
    source: ProgressionChangeSource
  ): Promise<StorageOperationResult<{ progression: CharacterProgression; leveledUp: boolean }>> {
    if (actorPlayerId !== targetOwnerId) {
      return {
        ok: false,
        error: 'Từ chối cộng kinh nghiệm: không phải chủ sở hữu nhân vật.',
      };
    }

    return this.runWithCharacterLock(characterId, async () => {
      const loaded = await this.loadProgression(actorPlayerId, targetOwnerId, characterId);
      if (!loaded.ok || !loaded.data) {
        return {
          ok: false,
          error: loaded.error || 'Không tìm thấy dữ liệu năng lực nhân vật.',
        };
      }

      const res = applySkillExperience(loaded.data, skillId, xpAmount, reason, source);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }

      const saveRes = await this.dataManager.saveScopedData(
        actorPlayerId,
        targetOwnerId,
        getProgressionDomainKey(characterId),
        res.next
      );
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }
      return {
        ok: true,
        data: { progression: res.next, leveledUp: res.leveledUp },
      };
    });
  }

  async unlockSkill(
    actorPlayerId: string,
    targetOwnerId: string,
    characterId: string,
    skillId: string,
    source: ProgressionChangeSource = 'experience'
  ): Promise<StorageOperationResult<CharacterProgression>> {
    if (actorPlayerId !== targetOwnerId) {
      return {
        ok: false,
        error: 'Từ chối mở khóa kỹ năng: không phải chủ sở hữu nhân vật.',
      };
    }

    return this.runWithCharacterLock(characterId, async () => {
      const loaded = await this.loadProgression(actorPlayerId, targetOwnerId, characterId);
      if (!loaded.ok || !loaded.data) {
        return { ok: false, error: loaded.error || 'Chưa có hồ sơ năng lực.' };
      }

      const res = attemptUnlockSkill(loaded.data, skillId, source);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }

      const saveRes = await this.dataManager.saveScopedData(
        actorPlayerId,
        targetOwnerId,
        getProgressionDomainKey(characterId),
        res.next
      );
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }
      return { ok: true, data: res.next };
    });
  }
}
