import { GAME_CONFIG } from '../config/systemConfig';
import type {
  PlayerRecord,
  StorageAdapterInfo,
  StorageOperationResult,
} from '../types/worldEngine';
import type { StorageAdapter } from './storageAdapter';

function generatePlayerId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const timePart = Date.now().toString(36);
  return `wl_player_${timePart}_${rand}`;
}

/**
 * DataManager quản lý dữ liệu trò chơi phân tách theo từng playerId.
 * - Chuẩn bị cho mô hình nhiều người chơi trực tuyến qua StorageAdapter.
 * - Ngăn chặn dữ liệu người chơi này đọc/ghi đè lên không gian của người chơi khác.
 * - Tuyệt đối không lưu API key Gemini vào hồ sơ người chơi.
 */
export class DataManager {
  private readonly adapter: StorageAdapter;
  private activePlayerId: string | null = null;

  constructor(adapter: StorageAdapter) {
    this.adapter = adapter;
  }

  getAdapterInfo(): StorageAdapterInfo {
    return this.adapter.getInfo();
  }

  private getPlayerRecordKey(playerId: string): string {
    return `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:${playerId}:profile`;
  }

  private getScopedKey(playerId: string, domainKey: string): string {
    return `${GAME_CONFIG.DATA_NAMESPACE_PREFIX}player:${playerId}:${domainKey}`;
  }

  private assertOwnership(actorPlayerId: string, targetPlayerId: string): void {
    if (!actorPlayerId || actorPlayerId !== targetPlayerId) {
      throw new Error(
        'Từ chối truy cập: không được phép đọc hoặc ghi đè dữ liệu của người chơi khác.'
      );
    }
  }

  private assertNoApiKeyLeak(payload: unknown): void {
    const serialized = JSON.stringify(payload);
    if (
      serialized.includes('x-goog-api-key') ||
      serialized.includes(GAME_CONFIG.STORAGE_KEY) ||
      /"apiKey"\s*:/i.test(serialized)
    ) {
      throw new Error(
        'Vi phạm quy tắc bảo mật: không được phép lưu API Key vào dữ liệu trò chơi.'
      );
    }
  }

  async initializeActivePlayer(): Promise<StorageOperationResult<PlayerRecord>> {
    const existingIdRes = await this.adapter.getItem(GAME_CONFIG.PLAYER_ID_STORAGE_KEY);
    let playerId =
      existingIdRes.ok && existingIdRes.data && existingIdRes.data.trim().length > 0
        ? existingIdRes.data.trim()
        : generatePlayerId();

    this.activePlayerId = playerId;

    if (!existingIdRes.ok || !existingIdRes.data) {
      await this.adapter.setItem(GAME_CONFIG.PLAYER_ID_STORAGE_KEY, playerId);
    }

    const profileRes = await this.loadPlayerRecord(playerId, playerId);
    const now = new Date().toISOString();

    if (profileRes.ok && profileRes.data) {
      const updated: PlayerRecord = {
        ...profileRes.data,
        updatedAt: now,
        sessionCount: profileRes.data.sessionCount + 1,
      };
      await this.savePlayerRecord(playerId, updated);
      return { ok: true, data: updated };
    }

    const initialRecord: PlayerRecord = {
      playerId,
      displayName: 'Học viên ẩn danh',
      createdAt: now,
      updatedAt: now,
      sessionCount: 1,
      preferences: {
        reducedMotion: false,
      },
    };
    const saveRes = await this.savePlayerRecord(playerId, initialRecord);
    if (!saveRes.ok) {
      return {
        ok: false,
        data: initialRecord,
        error: saveRes.error || 'Không thể lưu hồ sơ người chơi cục bộ.',
      };
    }

    return { ok: true, data: initialRecord };
  }

  getActivePlayerId(): string {
    if (!this.activePlayerId) {
      this.activePlayerId = generatePlayerId();
    }
    return this.activePlayerId;
  }

  setActivePlayerId(playerId: string): void {
    this.activePlayerId = playerId;
  }

  async savePlayerRecord(
    actorPlayerId: string,
    record: PlayerRecord
  ): Promise<StorageOperationResult<void>> {
    try {
      this.assertOwnership(actorPlayerId, record.playerId);
      this.assertNoApiKeyLeak(record);
      return await this.adapter.setItem(
        this.getPlayerRecordKey(record.playerId),
        JSON.stringify(record)
      );
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Lỗi lưu dữ liệu người chơi.',
      };
    }
  }

  async loadPlayerRecord(
    actorPlayerId: string,
    targetPlayerId: string
  ): Promise<StorageOperationResult<PlayerRecord | null>> {
    try {
      this.assertOwnership(actorPlayerId, targetPlayerId);
      const res = await this.adapter.getItem(this.getPlayerRecordKey(targetPlayerId));
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      if (!res.data) {
        return { ok: true, data: null };
      }
      const parsed = JSON.parse(res.data) as PlayerRecord;
      return { ok: true, data: parsed };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Dữ liệu người chơi bị lỗi định dạng.',
      };
    }
  }

  async saveScopedData<T>(
    actorPlayerId: string,
    targetPlayerId: string,
    domainKey: string,
    value: T
  ): Promise<StorageOperationResult<void>> {
    try {
      this.assertOwnership(actorPlayerId, targetPlayerId);
      this.assertNoApiKeyLeak(value);
      return await this.adapter.setItem(
        this.getScopedKey(targetPlayerId, domainKey),
        JSON.stringify(value)
      );
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Không thể lưu dữ liệu phân vùng.',
      };
    }
  }

  async loadScopedData<T>(
    actorPlayerId: string,
    targetPlayerId: string,
    domainKey: string
  ): Promise<StorageOperationResult<T | null>> {
    try {
      this.assertOwnership(actorPlayerId, targetPlayerId);
      const res = await this.adapter.getItem(this.getScopedKey(targetPlayerId, domainKey));
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      if (!res.data) {
        return { ok: true, data: null };
      }
      return { ok: true, data: JSON.parse(res.data) as T };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Không thể đọc dữ liệu phân vùng.',
      };
    }
  }
}
