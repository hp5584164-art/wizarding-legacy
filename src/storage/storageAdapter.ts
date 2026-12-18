import type { StorageAdapterInfo, StorageOperationResult } from '../types/worldEngine';

/**
 * Giao diện StorageAdapter cho phép chuyển đổi mượt mà giữa lưu trữ cục bộ (thiết bị)
 * và lưu trữ đám mây (backend nhiều người chơi trong các giai đoạn sau).
 */
export interface StorageAdapter {
  isAvailable(): boolean;
  getInfo(): StorageAdapterInfo;
  getItem(key: string): Promise<StorageOperationResult<string | null>>;
  setItem(key: string, value: string): Promise<StorageOperationResult<void>>;
  removeItem(key: string): Promise<StorageOperationResult<void>>;
  listKeys(prefix: string): Promise<StorageOperationResult<string[]>>;
}

/**
 * Adapter lưu trữ cục bộ qua localStorage của trình duyệt.
 * Lưu ý: Chỉ dùng cho dữ liệu trên thiết bị cá nhân, không phải đồng bộ trực tuyến nhiều người chơi.
 */
export class LocalStorageAdapter implements StorageAdapter {
  isAvailable(): boolean {
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return false;
      }
      const probe = '__wl_adapter_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return true;
    } catch {
      return false;
    }
  }

  getInfo(): StorageAdapterInfo {
    const available = this.isAvailable();
    return {
      mode: 'local',
      label: available
        ? 'Lưu trữ cục bộ (LocalStorage trên thiết bị)'
        : 'Bộ nhớ cục bộ bị hạn chế',
      available,
      multiplayerReady: false,
      note: 'Phục vụ thử nghiệm cục bộ. Chưa đồng bộ đám mây hay nhiều người chơi trực tuyến.',
    };
  }

  async getItem(key: string): Promise<StorageOperationResult<string | null>> {
    if (!this.isAvailable()) {
      return {
        ok: false,
        error: 'Trình duyệt không hỗ trợ hoặc đang chặn quyền đọc localStorage.',
      };
    }
    try {
      return { ok: true, data: window.localStorage.getItem(key) };
    } catch {
      return { ok: false, error: 'Không thể đọc dữ liệu từ localStorage.' };
    }
  }

  async setItem(key: string, value: string): Promise<StorageOperationResult<void>> {
    if (!this.isAvailable()) {
      return {
        ok: false,
        error: 'Trình duyệt không hỗ trợ hoặc đang chặn quyền ghi localStorage.',
      };
    }
    try {
      window.localStorage.setItem(key, value);
      const verified = window.localStorage.getItem(key);
      if (verified !== value) {
        return {
          ok: false,
          error: 'Không thể xác nhận dữ liệu vừa lưu vào localStorage.',
        };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Bộ nhớ trình duyệt đã đầy hoặc bị giới hạn quyền ghi.',
      };
    }
  }

  async removeItem(key: string): Promise<StorageOperationResult<void>> {
    if (!this.isAvailable()) {
      return { ok: false, error: 'Không thể truy cập localStorage để xóa dữ liệu.' };
    }
    try {
      window.localStorage.removeItem(key);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Lỗi khi xóa dữ liệu khỏi localStorage.' };
    }
  }

  async listKeys(prefix: string): Promise<StorageOperationResult<string[]>> {
    if (!this.isAvailable()) {
      return { ok: false, data: [], error: 'localStorage không khả dụng.' };
    }
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(prefix)) {
          keys.push(k);
        }
      }
      return { ok: true, data: keys };
    } catch {
      return { ok: false, data: [], error: 'Không thể liệt kê dữ liệu đã lưu.' };
    }
  }
}

/**
 * Adapter lưu trữ đám mây (giao diện chuẩn bị cho giai đoạn backend trực tuyến).
 * LƯU Ý BẢO MẬT: Backend lưu dữ liệu trò chơi tuyệt đối KHÔNG nhận hay lưu API key Gemini cá nhân.
 */
export class CloudStorageAdapter implements StorageAdapter {
  private readonly baseUrl: string | null;

  constructor(baseUrl: string | null = null) {
    this.baseUrl = baseUrl;
  }

  isAvailable(): boolean {
    return false;
  }

  getInfo(): StorageAdapterInfo {
    return {
      mode: 'cloud',
      label: 'Lưu trữ đám mây (Chờ kết nối Backend)',
      available: false,
      multiplayerReady: true,
      note: this.baseUrl
        ? 'Đã cấu hình điểm cuối nhưng chưa kích hoạt xác thực phiên.'
        : 'Chưa kết nối máy chủ backend ở Giai đoạn 2.',
    };
  }

  async getItem(): Promise<StorageOperationResult<string | null>> {
    return {
      ok: false,
      error: 'Cloud Storage chưa được kích hoạt (đang chờ triển khai backend và xác thực tài khoản).',
    };
  }

  async setItem(): Promise<StorageOperationResult<void>> {
    return {
      ok: false,
      error: 'Cloud Storage chưa được kích hoạt (đang chờ triển khai backend và xác thực tài khoản).',
    };
  }

  async removeItem(): Promise<StorageOperationResult<void>> {
    return {
      ok: false,
      error: 'Cloud Storage chưa được kích hoạt.',
    };
  }

  async listKeys(): Promise<StorageOperationResult<string[]>> {
    return {
      ok: false,
      data: [],
      error: 'Cloud Storage chưa được kích hoạt.',
    };
  }
}

/**
 * Adapter bộ nhớ tạm trong RAM (dành riêng cho kiểm thử cô lập, không chạm dữ liệu thật).
 */
export class MemoryStorageAdapter implements StorageAdapter {
  private store = new Map<string, string>();

  isAvailable(): boolean {
    return true;
  }

  getInfo(): StorageAdapterInfo {
    return {
      mode: 'local',
      label: 'Bộ nhớ tạm mô phỏng (Kiểm thử)',
      available: true,
      multiplayerReady: false,
      note: 'Chỉ tồn tại trong phiên kiểm thử mô phỏng.',
    };
  }

  async getItem(key: string): Promise<StorageOperationResult<string | null>> {
    return { ok: true, data: this.store.has(key) ? (this.store.get(key) ?? null) : null };
  }

  async setItem(key: string, value: string): Promise<StorageOperationResult<void>> {
    this.store.set(key, value);
    return { ok: true };
  }

  async removeItem(key: string): Promise<StorageOperationResult<void>> {
    this.store.delete(key);
    return { ok: true };
  }

  async listKeys(prefix: string): Promise<StorageOperationResult<string[]>> {
    const keys = Array.from(this.store.keys()).filter((k) => k.startsWith(prefix));
    return { ok: true, data: keys };
  }
}
