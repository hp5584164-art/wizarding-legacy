import {
  getHouseAccentColor,
  HALL_OF_PAST_LIVES_MAX_RECORDS,
  HallOfPastLivesStore,
  type HallPastLifeRecord,
} from '../pastLives/hallOfPastLivesStore';

function escHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface LifeEndedDialogOptions {
  store?: HallOfPastLivesStore;
  onStartNewLife: () => void | Promise<void>;
  onChanged?: () => void;
}

export interface OpenHallOptions {
  store?: HallOfPastLivesStore;
  onChanged?: () => void;
}

/**
 * Hộp thoại gọn nhẹ cho "Sổ Lưu Niệm Tiền Kiếp" & màn hình "Khép Lại Một Kiếp Phù Thủy".
 * - Tối ưu RAM 2GB: không nạp ảnh ngoài, không hiệu ứng nặng, cuộn mượt trên màn hình di động.
 * - Tuyệt đối không dùng window.alert / window.confirm để tương thích iframe.
 */
export class HallOfPastLivesModal {
  private backdropEl: HTMLElement | null = null;
  private pendingDeleteId: string | null = null;
  private escListener: ((e: KeyboardEvent) => void) | null = null;

  close(): void {
    if (this.escListener) {
      document.removeEventListener('keydown', this.escListener);
      this.escListener = null;
    }
    this.pendingDeleteId = null;
    if (this.backdropEl && this.backdropEl.parentNode) {
      this.backdropEl.parentNode.removeChild(this.backdropEl);
    }
    this.backdropEl = null;
  }

  private ensureBackdrop(): HTMLElement {
    this.close();
    const el = document.createElement('div');
    el.className = 'modal-backdrop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.addEventListener('click', (e) => {
      if (e.target === el) {
        this.close();
      }
    });
    this.escListener = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.close();
      }
    };
    document.addEventListener('keydown', this.escListener);
    document.body.appendChild(el);
    this.backdropEl = el;
    return el;
  }

  openHall(options: OpenHallOptions = {}): void {
    const store = options.store ?? new HallOfPastLivesStore();
    const backdrop = this.ensureBackdrop();
    backdrop.setAttribute('aria-labelledby', 'hall-modal-title');
    this.renderHallContents(backdrop, store, options.onChanged);
  }

  private renderHallContents(
    backdrop: HTMLElement,
    store: HallOfPastLivesStore,
    onChanged?: () => void
  ): void {
    const records = store.list();

    backdrop.innerHTML = `
      <div class="modal-dialog hall-modal-dialog">
        <div class="modal-header">
          <div>
            <h2 class="modal-title" id="hall-modal-title">Sổ Lưu Niệm Tiền Kiếp (${records.length}/${HALL_OF_PAST_LIVES_MAX_RECORDS})</h2>
            <p class="field-hint" style="margin: 2px 0 0;">
              Lưu cục bộ trên trình duyệt (wl_past_lives) · Tối đa 15 kiếp gần nhất · Không gọi AI API
            </p>
          </div>
          <button type="button" id="hall-close-x" class="modal-close-btn" aria-label="Đóng Sổ Lưu Niệm Tiền Kiếp">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div class="hall-scroll-list">
          ${
            records.length === 0
              ? `<div class="hall-empty-box">
                   <p>Chưa có dấu ấn tiền kiếp nào được ghi lại trong Sổ Di Sản.</p>
                 </div>`
              : records.map((rec) => this.renderRecordCard(rec)).join('')
          }
        </div>

        <div class="modal-actions horizontal" style="margin-top: 14px; justify-content: flex-end;">
          <button type="button" id="hall-close-btn" class="btn btn-ghost btn-sm">
            Đóng Sổ Lưu Niệm
          </button>
        </div>
      </div>
    `;

    backdrop.querySelector('#hall-close-x')?.addEventListener('click', () => this.close());
    backdrop.querySelector('#hall-close-btn')?.addEventListener('click', () => this.close());

    backdrop.querySelectorAll<HTMLButtonElement>('[data-hall-ask-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.pendingDeleteId = btn.getAttribute('data-hall-ask-del');
        this.renderHallContents(backdrop, store, onChanged);
      });
    });

    backdrop.querySelectorAll<HTMLButtonElement>('[data-hall-cancel-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.pendingDeleteId = null;
        this.renderHallContents(backdrop, store, onChanged);
      });
    });

    backdrop.querySelectorAll<HTMLButtonElement>('[data-hall-confirm-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-hall-confirm-del');
        if (id) {
          store.removeById(id);
          this.pendingDeleteId = null;
          onChanged?.();
          this.renderHallContents(backdrop, store, onChanged);
        }
      });
    });
  }

  private renderRecordCard(rec: HallPastLifeRecord): string {
    const houseColor = getHouseAccentColor(rec.house);
    const isPendingDel = this.pendingDeleteId === rec.id;

    return `
      <article class="hall-record-card">
        <div class="hall-record-head">
          <div>
            <strong class="hall-record-name">${escHtml(rec.name)}</strong>
            <div class="hall-record-meta">
              <span class="hall-house-text" style="color: ${escHtml(houseColor)}; font-weight: 700;">
                ${escHtml(rec.house)}
              </span>
              <span>·</span>
              <span>${escHtml(rec.bloodStatus)}</span>
              <span>·</span>
              <span>${escHtml(rec.ageOrYear)}</span>
            </div>
          </div>
          <span class="hall-ended-at tabular-nums">${escHtml(rec.endedAt)}</span>
        </div>

        <p class="hall-cause-line">
          <strong>Lý do khép lại:</strong> ${escHtml(rec.causeOfEnd)}
        </p>

        ${
          rec.highlights.length > 0
            ? `<ul class="hall-highlights-list">
                ${rec.highlights.map((h) => `<li>${escHtml(h)}</li>`).join('')}
               </ul>`
            : ''
        }

        <blockquote class="hall-epitaph">${escHtml(rec.epitaph)}</blockquote>

        <div class="hall-record-footer">
          ${
            isPendingDel
              ? `<div class="hall-confirm-delete-row">
                   <span>Xác nhận xóa bản ghi này khỏi Sổ?</span>
                   <div class="hall-confirm-btns">
                     <button type="button" class="btn btn-ghost btn-sm" data-hall-cancel-del="${escHtml(rec.id)}">Hủy</button>
                     <button type="button" class="btn btn-danger btn-sm" data-hall-confirm-del="${escHtml(rec.id)}">Xác nhận xóa</button>
                   </div>
                 </div>`
              : `<button type="button" class="btn btn-ghost btn-sm" data-hall-ask-del="${escHtml(rec.id)}">
                   Xóa bản ghi
                 </button>`
          }
        </div>
      </article>
    `;
  }

  openLifeEnded(record: HallPastLifeRecord, options: LifeEndedDialogOptions): void {
    const store = options.store ?? new HallOfPastLivesStore();
    const backdrop = this.ensureBackdrop();
    backdrop.setAttribute('aria-labelledby', 'life-ended-modal-title');
    const houseColor = getHouseAccentColor(record.house);
    const totalRecords = store.count();

    backdrop.innerHTML = `
      <div class="modal-dialog hall-modal-dialog">
        <div class="modal-header">
          <div>
            <h2 class="modal-title" id="life-ended-modal-title">Khép Lại Một Kiếp Phù Thủy</h2>
            <p class="field-hint" style="margin: 2px 0 0;">
              Dấu ấn cuộc đời đã được ghi nhận vào Sổ Lưu Niệm Tiền Kiếp.
            </p>
          </div>
          <button type="button" id="ended-close-x" class="modal-close-btn" aria-label="Đóng hộp thoại">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <article class="hall-record-card is-highlight">
          <div class="hall-record-head">
            <div>
              <strong class="hall-record-name">${escHtml(record.name)}</strong>
              <div class="hall-record-meta">
                <span class="hall-house-text" style="color: ${escHtml(houseColor)}; font-weight: 700;">
                  ${escHtml(record.house)}
                </span>
                <span>·</span>
                <span>${escHtml(record.bloodStatus)}</span>
                <span>·</span>
                <span>${escHtml(record.ageOrYear)}</span>
              </div>
            </div>
            <span class="hall-ended-at tabular-nums">${escHtml(record.endedAt)}</span>
          </div>

          <p class="hall-cause-line">
            <strong>Nguyên nhân / Kết thúc:</strong> ${escHtml(record.causeOfEnd)}
          </p>

          ${
            record.highlights.length > 0
              ? `<ul class="hall-highlights-list">
                  ${record.highlights.map((h) => `<li>${escHtml(h)}</li>`).join('')}
                 </ul>`
              : ''
          }

          <blockquote class="hall-epitaph">${escHtml(record.epitaph)}</blockquote>
        </article>

        <p class="field-hint" style="margin: 12px 0 14px;">
          Khi nhấn <strong>Khởi Đầu Kiếp Mới</strong>, hệ thống chỉ đặt lại kiếp hiện tại để tạo nhân vật mới — <strong>Gemini API Key</strong> và toàn bộ <strong>Sổ Tiền Kiếp (${totalRecords})</strong> đều được giữ nguyên an toàn.
        </p>

        <div class="modal-actions horizontal">
          <button type="button" id="ended-start-new-btn" class="btn btn-primary btn-sm">
            Khởi Đầu Kiếp Mới
          </button>
          <button type="button" id="ended-view-hall-btn" class="btn btn-ghost btn-sm">
            Sổ Tiền Kiếp (${totalRecords})
          </button>
        </div>
      </div>
    `;

    backdrop.querySelector('#ended-close-x')?.addEventListener('click', () => this.close());
    backdrop.querySelector('#ended-start-new-btn')?.addEventListener('click', async () => {
      this.close();
      await options.onStartNewLife();
    });
    backdrop.querySelector('#ended-view-hall-btn')?.addEventListener('click', () => {
      this.openHall({ store, onChanged: options.onChanged });
    });
  }
}
