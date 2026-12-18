import { GAME_CONFIG } from '../config/systemConfig';
import type { SystemDiagnosticSnapshot, SystemState } from '../types/worldEngine';

const STATE_TEXT: Record<SystemState, string> = {
  NO_API_KEY: 'Chưa có API Key',
  API_KEY_SAVED: 'Đã lưu (chưa xác nhận phiên)',
  CONNECTING: 'Đang kết nối...',
  AI_CONNECTION_READY: 'Kết nối đã sẵn sàng',
  CONNECTION_ERROR: 'Kết nối thất bại',
};

function createStatusIcon(tone: SystemDiagnosticSnapshot['notification']['tone']): string {
  if (tone === 'loading') {
    return '<div class="spinner" aria-hidden="true"></div>';
  }
  if (tone === 'success') {
    return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
  }
  if (tone === 'error') {
    return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
  }
  return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
}

export interface PortalCallbacks {
  onConnectSubmit: (rawKey: string) => void;
  onCancelConnect: () => void;
  onOpenGuide: () => void;
  onRequestDeleteKey: () => void;
  onOpenHallOfPastLives?: () => void;
}

export class PortalView {
  private readonly root: HTMLElement;
  private isChangeMode = false;

  private form!: HTMLFormElement;
  private input!: HTMLInputElement;
  private inputHint!: HTMLElement;
  private toggleKeyBtn!: HTMLButtonElement;
  private eyeShow!: SVGElement;
  private eyeHide!: SVGElement;
  private connectBtn!: HTMLButtonElement;
  private connectBtnText!: HTMLElement;
  private cancelBtn!: HTMLButtonElement;
  private openGuideBtn!: HTMLButtonElement;
  private stateIndicator!: HTMLElement;
  private notificationBox!: HTMLElement;
  private notificationIcon!: HTMLElement;
  private notificationTitle!: HTMLElement;
  private notificationDetail!: HTMLElement;
  private quotaGuidanceLink!: HTMLAnchorElement;
  private savedStatusText!: HTMLElement;
  private savedKeyMask!: HTMLElement;
  private changeKeyBtn!: HTMLButtonElement;
  private deleteKeyBtn!: HTMLButtonElement;
  private hallBtn!: HTMLButtonElement;

  constructor(root: HTMLElement, callbacks: PortalCallbacks) {
    this.root = root;
    this.renderBase();
    this.bindEvents(callbacks);
  }

  private renderBase(): void {
    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="portal-heading">
        <svg class="corner-ornament corner-tl" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M2 14V4C2 2.9 2.9 2 4 2H14M6 10V6H10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
        <svg class="corner-ornament corner-tr" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M2 14V4C2 2.9 2.9 2 4 2H14M6 10V6H10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
        <svg class="corner-ornament corner-bl" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M2 14V4C2 2.9 2.9 2 4 2H14M6 10V6H10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
        <svg class="corner-ornament corner-br" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M2 14V4C2 2.9 2.9 2 4 2H14M6 10V6H10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>

        <div class="card-inner">
          <header class="portal-header">
            <div class="crest-wrap" aria-hidden="true">
              <svg width="32" height="32" viewBox="0 0 36 36" fill="none">
                <circle cx="18" cy="18" r="14" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3 2"/>
                <path d="M18 3L21.5 14.5L33 18L21.5 21.5L18 33L14.5 21.5L3 18L14.5 14.5L18 3Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
                <circle cx="18" cy="18" r="3" fill="currentColor"/>
              </svg>
            </div>
            <p class="game-brand">WIZARDING LEGACY</p>
            <h1 class="portal-title" id="portal-heading">CỔNG KẾT NỐI PHÉP THUẬT</h1>
            <p class="portal-intro">
              Để bước vào thế giới phép thuật, hãy kết nối ý thức của bạn với trí tuệ Gemini.
            </p>
          </header>

          <div class="ornate-divider" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M8 1L10 6L15 8L10 10L8 15L6 10L1 8L6 6L8 1Z" fill="currentColor"/>
            </svg>
          </div>

          <section class="status-region" aria-label="Trạng thái kết nối">
            <div class="status-header-row">
              <span>Trạng thái cổng</span>
              <span class="state-label" id="state-indicator" data-state="NO_API_KEY">Chưa có API Key</span>
            </div>
            <div class="notification-box" id="notification-box" data-tone="info" role="status" aria-live="polite">
              <div class="notification-main">
                <div class="notification-icon" id="notification-icon" aria-hidden="true"></div>
                <div>
                  <div class="notification-title" id="notification-title"></div>
                  <div class="notification-detail" id="notification-detail"></div>
                  <a
                    id="quota-guidance-link"
                    class="notification-link hidden"
                    href="${GAME_CONFIG.GOOGLE_AI_STUDIO_RATE_LIMIT_URL}"
                    target="_blank"
                    rel="noopener noreferrer"
                  >Kiểm tra giới hạn quota tại Google AI Studio</a>
                </div>
              </div>
            </div>
          </section>

          <form id="api-portal-form" class="form-section" novalidate>
            <label for="api-key-input" class="field-label">Gemini API Key</label>
            <div class="input-group">
              <input
                id="api-key-input"
                class="api-input"
                type="password"
                inputmode="text"
                autocomplete="off"
                autocapitalize="off"
                autocorrect="off"
                spellcheck="false"
                placeholder="Dán Gemini API Key của bạn vào đây..."
                aria-describedby="api-input-hint"
              />
              <button
                type="button"
                id="toggle-key-btn"
                class="toggle-visibility-btn"
                aria-label="Hiện API Key"
                aria-pressed="false"
                title="Hiện / Ẩn API Key"
              >
                <svg id="eye-icon-show" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/>
                  <circle cx="12" cy="12" r="3"/>
                </svg>
                <svg id="eye-icon-hide" class="hidden" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/>
                  <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/>
                  <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/>
                  <line x1="2" y1="2" x2="22" y2="22"/>
                </svg>
              </button>
            </div>
            <p class="field-hint" id="api-input-hint">
              Khóa chỉ được gửi qua header bảo mật tới Google Gemini API khi bạn nhấn kết nối.
            </p>

            <div class="actions-stack" style="margin-top: 14px;">
              <button type="submit" id="connect-btn" class="btn btn-primary">
                <span id="connect-btn-text">KẾT NỐI VÀ BẮT ĐẦU</span>
              </button>
              <button type="button" id="cancel-connect-btn" class="btn btn-ghost btn-sm hidden">
                Hủy yêu cầu kết nối
              </button>
              <button type="button" id="open-guide-btn" class="btn btn-secondary btn-sm">
                HƯỚNG DẪN LẤY API KEY
              </button>
              <button type="button" id="portal-hall-past-lives-btn" class="btn btn-ghost btn-sm">
                Sổ Tiền Kiếp (0)
              </button>
            </div>
          </form>

          <section class="saved-panel" aria-label="Thông tin API Key đã lưu">
            <div class="saved-panel-title">
              <span>Thông tin API Key đã lưu</span>
              <span id="saved-status-text">Chưa lưu</span>
            </div>
            <div id="saved-key-mask" class="saved-key-display is-empty">
              Chưa có API Key nào được lưu trên thiết bị này.
            </div>
            <div class="saved-actions-row">
              <button type="button" id="change-key-btn" class="btn btn-secondary btn-sm" disabled>
                Thay đổi API Key
              </button>
              <button type="button" id="delete-key-btn" class="btn btn-danger btn-sm" disabled>
                Xóa API Key
              </button>
            </div>
          </section>

          <aside class="security-notice" aria-label="Cảnh báo bảo mật">
            <strong>Lưu ý bảo mật BYOK:</strong>
            API Key được lưu trên thiết bị của bạn (localStorage không phải kho lưu trữ bí mật tuyệt đối). Không chia sẻ thiết bị hoặc trình duyệt với người khác nếu bạn không tin tưởng họ. Khóa chỉ được gọi trực tiếp tới Gemini từ trình duyệt, không gửi lên backend.
          </aside>
        </div>
      </section>
    `;

    this.form = this.root.querySelector('#api-portal-form') as HTMLFormElement;
    this.input = this.root.querySelector('#api-key-input') as HTMLInputElement;
    this.inputHint = this.root.querySelector('#api-input-hint') as HTMLElement;
    this.toggleKeyBtn = this.root.querySelector('#toggle-key-btn') as HTMLButtonElement;
    this.eyeShow = this.root.querySelector('#eye-icon-show') as SVGElement;
    this.eyeHide = this.root.querySelector('#eye-icon-hide') as SVGElement;
    this.connectBtn = this.root.querySelector('#connect-btn') as HTMLButtonElement;
    this.connectBtnText = this.root.querySelector('#connect-btn-text') as HTMLElement;
    this.cancelBtn = this.root.querySelector('#cancel-connect-btn') as HTMLButtonElement;
    this.openGuideBtn = this.root.querySelector('#open-guide-btn') as HTMLButtonElement;
    this.stateIndicator = this.root.querySelector('#state-indicator') as HTMLElement;
    this.notificationBox = this.root.querySelector('#notification-box') as HTMLElement;
    this.notificationIcon = this.root.querySelector('#notification-icon') as HTMLElement;
    this.notificationTitle = this.root.querySelector('#notification-title') as HTMLElement;
    this.notificationDetail = this.root.querySelector('#notification-detail') as HTMLElement;
    this.quotaGuidanceLink = this.root.querySelector('#quota-guidance-link') as HTMLAnchorElement;
    this.savedStatusText = this.root.querySelector('#saved-status-text') as HTMLElement;
    this.savedKeyMask = this.root.querySelector('#saved-key-mask') as HTMLElement;
    this.changeKeyBtn = this.root.querySelector('#change-key-btn') as HTMLButtonElement;
    this.deleteKeyBtn = this.root.querySelector('#delete-key-btn') as HTMLButtonElement;
    this.hallBtn = this.root.querySelector('#portal-hall-past-lives-btn') as HTMLButtonElement;
  }

  private bindEvents(callbacks: PortalCallbacks): void {
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      const rawVal = this.input.value;
      if (this.isChangeMode && rawVal.trim().length === 0) {
        callbacks.onConnectSubmit('');
        return;
      }
      callbacks.onConnectSubmit(rawVal);
    });

    this.toggleKeyBtn.addEventListener('click', () => {
      const isPassword = this.input.type === 'password';
      this.input.type = isPassword ? 'text' : 'password';
      this.toggleKeyBtn.setAttribute('aria-pressed', isPassword ? 'true' : 'false');
      this.toggleKeyBtn.setAttribute('aria-label', isPassword ? 'Ẩn API Key' : 'Hiện API Key');
      this.eyeShow.classList.toggle('hidden', isPassword);
      this.eyeHide.classList.toggle('hidden', !isPassword);
    });

    this.cancelBtn.addEventListener('click', () => {
      callbacks.onCancelConnect();
    });

    this.openGuideBtn.addEventListener('click', () => {
      callbacks.onOpenGuide();
    });

    this.changeKeyBtn.addEventListener('click', () => {
      this.isChangeMode = true;
      this.input.value = '';
      this.inputHint.textContent =
        'Nhập Gemini API Key mới vào ô trên rồi nhấn "KẾT NỐI VÀ BẮT ĐẦU" để xác thực và thay thế khóa cũ.';
      this.input.focus();
    });

    this.deleteKeyBtn.addEventListener('click', () => {
      callbacks.onRequestDeleteKey();
    });

    this.hallBtn.addEventListener('click', () => {
      callbacks.onOpenHallOfPastLives?.();
    });
  }

  updateHallCount(count: number): void {
    if (this.hallBtn) {
      this.hallBtn.textContent = `Sổ Tiền Kiếp (${count})`;
    }
  }

  clearInputSafely(): void {
    this.isChangeMode = false;
    this.input.value = '';
    this.input.type = 'password';
    this.toggleKeyBtn.setAttribute('aria-pressed', 'false');
    this.toggleKeyBtn.setAttribute('aria-label', 'Hiện API Key');
    this.eyeShow.classList.remove('hidden');
    this.eyeHide.classList.add('hidden');
  }

  render(snapshot: SystemDiagnosticSnapshot): void {
    const isConnecting = snapshot.systemState === 'CONNECTING';

    this.stateIndicator.setAttribute('data-state', snapshot.systemState);
    this.stateIndicator.textContent = STATE_TEXT[snapshot.systemState];

    this.notificationBox.setAttribute('data-tone', snapshot.notification.tone);
    this.notificationIcon.innerHTML = createStatusIcon(snapshot.notification.tone);
    this.notificationTitle.textContent = snapshot.notification.title;
    this.notificationDetail.textContent = snapshot.notification.detail;

    if (snapshot.quotaPaused) {
      this.quotaGuidanceLink.classList.remove('hidden');
    } else {
      this.quotaGuidanceLink.classList.add('hidden');
    }

    this.connectBtn.disabled = isConnecting;
    this.connectBtnText.textContent = isConnecting
      ? 'ĐANG KẾT NỐI...'
      : snapshot.quotaPaused
        ? 'XÁC NHẬN THỬ LẠI KẾT NỐI'
        : 'KẾT NỐI VÀ BẮT ĐẦU';
    this.input.disabled = isConnecting;
    this.toggleKeyBtn.disabled = isConnecting;
    this.cancelBtn.classList.toggle('hidden', !isConnecting);

    if (!snapshot.storageAvailable) {
      this.savedStatusText.textContent = 'Bộ nhớ bị hạn chế';
      this.savedKeyMask.textContent =
        'Trình duyệt đang chặn localStorage. Khóa sẽ không thể lưu lại giữa các lần tải trang.';
      this.savedKeyMask.classList.add('is-empty');
      this.changeKeyBtn.disabled = true;
      this.deleteKeyBtn.disabled = true;
      return;
    }

    if (snapshot.hasSavedKey) {
      this.savedStatusText.textContent =
        snapshot.systemState === 'AI_CONNECTION_READY' ? 'Đã xác nhận' : 'Đã lưu cục bộ';
      this.savedKeyMask.textContent = snapshot.maskedKey;
      this.savedKeyMask.classList.remove('is-empty');
      this.changeKeyBtn.disabled = isConnecting;
      this.deleteKeyBtn.disabled = isConnecting;

      if (!this.isChangeMode) {
        this.inputHint.textContent =
          'Đã có khóa lưu trên thiết bị. Nhấn "KẾT NỐI VÀ BẮT ĐẦU" để kiểm tra khóa đã lưu, hoặc dán khóa mới để thay thế.';
      }
    } else {
      this.savedStatusText.textContent = 'Chưa lưu';
      this.savedKeyMask.textContent = 'Chưa có API Key nào được lưu trên thiết bị này.';
      this.savedKeyMask.classList.add('is-empty');
      this.changeKeyBtn.disabled = true;
      this.deleteKeyBtn.disabled = true;
      this.inputHint.textContent =
        'Khóa chỉ được gửi qua header bảo mật tới Google Gemini API khi bạn nhấn kết nối.';
    }
  }
}
