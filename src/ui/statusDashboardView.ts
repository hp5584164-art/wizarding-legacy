import type { SystemDiagnosticSnapshot, SystemState } from '../types/worldEngine';

const CONNECTION_VI: Record<SystemState, string> = {
  NO_API_KEY: 'Chưa kết nối (Chưa có API Key)',
  API_KEY_SAVED: 'Đã lưu khóa (Chưa kiểm tra trong phiên)',
  CONNECTING: 'Đang kết nối với thế giới phép thuật...',
  AI_CONNECTION_READY: 'Kết nối đã sẵn sàng',
  CONNECTION_ERROR: 'Không thể kết nối',
};

function formatVietnameseTime(iso: string | null): string {
  if (!iso) {
    return 'Chưa có hoạt động';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Không xác định';
  }
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export interface StatusDashboardCallbacks {
  onClearCache: () => void;
}

export class StatusDashboardView {
  private readonly root: HTMLElement;
  private valConnection!: HTMLElement;
  private valModel!: HTMLElement;
  private valQueue!: HTMLElement;
  private valActiveReq!: HTMLElement;
  private valRetries!: HTMLElement;
  private valCache!: HTMLElement;
  private valLastError!: HTMLElement;
  private valLastActivity!: HTMLElement;
  private valStorage!: HTMLElement;
  private clearCacheBtn!: HTMLButtonElement;

  constructor(root: HTMLElement, callbacks: StatusDashboardCallbacks) {
    this.root = root;
    this.renderBase();
    this.clearCacheBtn.addEventListener('click', () => callbacks.onClearCache());
  }

  private renderBase(): void {
    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="status-panel-heading">
        <div class="card-inner">
          <h2 class="panel-heading" id="status-panel-heading">Bảng Trạng Thái World Engine</h2>
          <p class="panel-subtitle">
            Theo dõi sức khỏe kết nối Gemini, hàng đợi chống trùng lặp, cache tiết kiệm quota và trạng thái lưu dữ liệu.
          </p>

          <div class="diag-list">
            <div class="diag-row">
              <span class="diag-label">Trạng thái kết nối Gemini</span>
              <span class="diag-value" id="diag-connection">—</span>
            </div>
            <div class="diag-row">
              <span class="diag-label">Model đang sử dụng</span>
              <span class="diag-value is-mono" id="diag-model">—</span>
            </div>
            <div class="diag-row">
              <span class="diag-label">Trạng thái hàng đợi</span>
              <span class="diag-value" id="diag-queue">—</span>
            </div>
            <div class="diag-row">
              <span class="diag-label">Yêu cầu đang xử lý</span>
              <span class="diag-value is-mono" id="diag-active-req">—</span>
            </div>
            <div class="diag-row">
              <span class="diag-label">Số lần thử lại (tổng phiên)</span>
              <span class="diag-value" id="diag-retries">0</span>
            </div>
            <div class="diag-row">
              <span class="diag-label">Trạng thái cache</span>
              <span class="diag-value" id="diag-cache">—</span>
            </div>
            <div class="diag-row">
              <span class="diag-label">Lỗi gần nhất</span>
              <span class="diag-value" id="diag-last-error">Không có</span>
            </div>
            <div class="diag-row">
              <span class="diag-label">Hoạt động gần nhất</span>
              <span class="diag-value" id="diag-last-activity">Chưa có</span>
            </div>
            <div class="diag-row">
              <span class="diag-label">Trạng thái lưu dữ liệu</span>
              <span class="diag-value" id="diag-storage">—</span>
            </div>
          </div>

          <button type="button" id="clear-cache-btn" class="btn btn-secondary btn-sm">
            Xóa bộ nhớ đệm AI (Cache)
          </button>

          <div class="phase-scope-box">
            <h3>Phạm vi đã hoàn thiện ở Giai đoạn 2</h3>
            <ul class="phase-scope-list">
              <li><strong>Đã hoạt động thực tế:</strong> Xác thực Gemini BYOK, hàng đợi chống gửi trùng, retry 503 có backoff + jitter, phân loại 429, cache cục bộ, quản lý ngữ cảnh Memory Manager và lưu dữ liệu phân tách theo mã người chơi trên thiết bị.</li>
              <li><strong>Chờ giai đoạn sau:</strong> Tạo nhân vật, thế giới Hogwarts, cốt truyện và đồng bộ đám mây nhiều người chơi trực tuyến (Cloud Storage Adapter hiện ở chế độ chờ backend).</li>
            </ul>
          </div>
        </div>
      </section>
    `;

    this.valConnection = this.root.querySelector('#diag-connection') as HTMLElement;
    this.valModel = this.root.querySelector('#diag-model') as HTMLElement;
    this.valQueue = this.root.querySelector('#diag-queue') as HTMLElement;
    this.valActiveReq = this.root.querySelector('#diag-active-req') as HTMLElement;
    this.valRetries = this.root.querySelector('#diag-retries') as HTMLElement;
    this.valCache = this.root.querySelector('#diag-cache') as HTMLElement;
    this.valLastError = this.root.querySelector('#diag-last-error') as HTMLElement;
    this.valLastActivity = this.root.querySelector('#diag-last-activity') as HTMLElement;
    this.valStorage = this.root.querySelector('#diag-storage') as HTMLElement;
    this.clearCacheBtn = this.root.querySelector('#clear-cache-btn') as HTMLButtonElement;
  }

  render(snapshot: SystemDiagnosticSnapshot): void {
    this.valConnection.textContent = CONNECTION_VI[snapshot.systemState];
    this.valConnection.className = 'diag-value';
    if (snapshot.systemState === 'AI_CONNECTION_READY') {
      this.valConnection.classList.add('tone-ok');
    } else if (snapshot.systemState === 'CONNECTION_ERROR') {
      this.valConnection.classList.add('tone-err');
    } else if (snapshot.systemState === 'CONNECTING') {
      this.valConnection.classList.add('tone-warn');
    }

    this.valModel.textContent = snapshot.model;

    if (snapshot.queue.runningCount > 0 || snapshot.queue.queuedCount > 0) {
      this.valQueue.textContent = `Đang chạy ${snapshot.queue.runningCount}, đang chờ ${snapshot.queue.queuedCount} (Đã gộp trùng: ${snapshot.queue.deduplicatedCount})`;
      this.valQueue.className = 'diag-value tone-warn';
    } else {
      this.valQueue.textContent = `Rảnh (Đã gộp trùng: ${snapshot.queue.deduplicatedCount})`;
      this.valQueue.className = 'diag-value';
    }

    if (snapshot.queue.activeRequestId) {
      this.valActiveReq.textContent = `${snapshot.queue.activeTaskLabel || 'Tác vụ AI'} · Lượt ${snapshot.queue.activeAttempt}/${snapshot.queue.maxAttempts}`;
    } else {
      this.valActiveReq.textContent = 'Không có yêu cầu đang chạy';
    }

    this.valRetries.textContent = `${snapshot.usage.retriedAttempts} lần`;

    const kb = (snapshot.cache.estimatedBytes / 1024).toFixed(1);
    this.valCache.textContent = `${snapshot.cache.entryCount}/${snapshot.cache.maxEntries} mục (${kb} KB) · Tiết kiệm ${snapshot.cache.savedQuotaCalls} lượt gọi`;

    this.valLastError.textContent = snapshot.usage.lastErrorMessage || 'Không có lỗi';
    this.valLastError.className = snapshot.usage.lastErrorMessage
      ? 'diag-value tone-err'
      : 'diag-value';

    this.valLastActivity.textContent = formatVietnameseTime(snapshot.usage.lastActivityTime);

    this.valStorage.textContent = `${snapshot.storageAdapterInfo.label} · ID: ${snapshot.activePlayerId}`;
    this.clearCacheBtn.disabled = snapshot.cache.entryCount === 0;
  }
}
