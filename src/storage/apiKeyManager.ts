import { GAME_CONFIG } from '../config/systemConfig';
import type { StorageOperationResult } from '../types/worldEngine';

export interface KeyValidationResult {
  valid: boolean;
  sanitizedKey: string;
  message: string;
}

export interface KeyStoreBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function createBrowserKeyStore(): KeyStoreBackend | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const probe = '__wl_key_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Quản lý Gemini API Key theo mô hình BYOK (Bring Your Own Key).
 * - Khóa chỉ tồn tại cục bộ trên thiết bị người chơi.
 * - Không bao giờ ghi khóa ra console, URL, thông báo lỗi hoặc gửi về backend.
 */
export class APIKeyManager {
  private readonly storageKey: string;
  private readonly customStore: KeyStoreBackend | null;
  private storageAvailable = true;

  constructor(
    storageKey: string = GAME_CONFIG.STORAGE_KEY,
    customStore: KeyStoreBackend | null = null
  ) {
    this.storageKey = storageKey;
    this.customStore = customStore;
    this.checkStorageAvailability();
  }

  private getBackend(): KeyStoreBackend | null {
    if (this.customStore) {
      return this.customStore;
    }
    return createBrowserKeyStore();
  }

  checkStorageAvailability(): boolean {
    if (this.customStore) {
      this.storageAvailable = true;
      return true;
    }
    const backend = createBrowserKeyStore();
    this.storageAvailable = backend !== null;
    return this.storageAvailable;
  }

  isStorageAvailable(): boolean {
    return this.storageAvailable;
  }

  loadApiKey(): string | null {
    const backend = this.getBackend();
    if (!backend) {
      this.storageAvailable = false;
      return null;
    }
    try {
      this.storageAvailable = true;
      const raw = backend.getItem(this.storageKey);
      if (typeof raw === 'string' && raw.trim().length > 0) {
        return raw.trim();
      }
      return null;
    } catch {
      this.storageAvailable = false;
      return null;
    }
  }

  saveApiKey(apiKey: string): StorageOperationResult<void> {
    const validation = this.validateApiKey(apiKey);
    if (!validation.valid) {
      return { ok: false, error: validation.message };
    }

    const backend = this.getBackend();
    if (!backend) {
      this.storageAvailable = false;
      return {
        ok: false,
        error:
          'Trình duyệt không hỗ trợ hoặc đang chặn localStorage (ví dụ: chế độ riêng tư). API Key không thể lưu lâu dài.',
      };
    }

    try {
      backend.setItem(this.storageKey, validation.sanitizedKey);
      const readBack = backend.getItem(this.storageKey);
      if (readBack !== validation.sanitizedKey) {
        return {
          ok: false,
          error: 'Không thể xác nhận API Key đã được ghi vào bộ nhớ thiết bị.',
        };
      }
      this.storageAvailable = true;
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Bộ nhớ trình duyệt bị đầy hoặc bị hạn chế quyền ghi.',
      };
    }
  }

  deleteApiKey(): StorageOperationResult<void> {
    const backend = this.getBackend();
    if (!backend) {
      this.storageAvailable = false;
      return { ok: false, error: 'Không thể truy cập localStorage để xóa API Key.' };
    }
    try {
      backend.removeItem(this.storageKey);
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Đã xảy ra sự cố khi xóa API Key khỏi thiết bị.',
      };
    }
  }

  validateApiKey(rawKey: string): KeyValidationResult {
    if (typeof rawKey !== 'string') {
      return { valid: false, sanitizedKey: '', message: 'Vui lòng nhập Gemini API Key.' };
    }
    const trimmed = rawKey.trim();
    if (trimmed.length === 0) {
      return {
        valid: false,
        sanitizedKey: '',
        message: 'Ô nhập API Key không được để trống.',
      };
    }
    if (trimmed.length < 16) {
      return {
        valid: false,
        sanitizedKey: trimmed,
        message:
          'API Key quá ngắn. Vui lòng kiểm tra lại chuỗi khóa sao chép từ Google AI Studio.',
      };
    }
    if (!/^[\x21-\x7E]+$/.test(trimmed)) {
      return {
        valid: false,
        sanitizedKey: trimmed,
        message: 'API Key chứa khoảng trắng bên trong hoặc ký tự không hợp lệ.',
      };
    }
    return { valid: true, sanitizedKey: trimmed, message: '' };
  }

  maskApiKey(key: string | null): string {
    if (!key || key.length === 0) {
      return '';
    }
    if (key.length <= 8) {
      return '••••••••';
    }
    return `${key.slice(0, 4)}••••••••••••${key.slice(-4)}`;
  }
}
