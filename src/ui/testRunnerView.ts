import type { SimulatedTestResult } from '../types/worldEngine';

export interface TestRunnerCallbacks {
  onRunAllTests: () => void;
}

const STATUS_LABEL: Record<SimulatedTestResult['status'], string> = {
  pending: 'CHƯA CHẠY',
  passed: 'ĐẠT',
  failed: 'CHƯA ĐẠT',
};

export class TestRunnerView {
  private readonly root: HTMLElement;
  private runBtn!: HTMLButtonElement;
  private totalEl!: HTMLElement;
  private passedEl!: HTMLElement;
  private failedEl!: HTMLElement;
  private durationEl!: HTMLElement;
  private tbody!: HTMLTableSectionElement;
  private statusNoteEl!: HTMLElement;
  private latestTotalCases = 240;

  constructor(root: HTMLElement, callbacks: TestRunnerCallbacks) {
    this.root = root;
    this.renderBase();
    this.runBtn.addEventListener('click', () => callbacks.onRunAllTests());
  }

  private renderBase(): void {
    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="test-runner-heading">
        <div class="card-inner">
          <div class="test-header-bar">
            <div>
              <h2 class="panel-heading" id="test-runner-heading">Chế Độ Kiểm Thử Mô Phỏng Lỗi</h2>
              <p class="panel-subtitle" style="margin-bottom: 0;">
                Sử dụng dữ liệu giả lập cô lập hoàn toàn — KHÔNG gọi Gemini thật và KHÔNG tiêu tốn quota của bạn.
              </p>
            </div>
            <button type="button" id="run-all-tests-btn" class="btn btn-primary btn-sm" style="width: auto; min-width: 220px;">
              Chạy toàn bộ kiểm thử (${this.latestTotalCases} ca)
            </button>
          </div>

          <p class="field-hint" id="test-runner-note" style="margin-bottom: 14px;">
            Nhấn nút trên để kiểm tra World Engine (503, 429, 401, timeout), Nhân vật, Chỉ số &amp; Kỹ năng, Thế giới &amp; Bản đồ Sống, Hệ thống NPC Tự Chủ, Quan Hệ Xã Hội, Sự Kiện Động &amp; Cốt Truyện Phân Nhánh, Thế Giới Sống Tiến Hóa, Lore &amp; Lịch Sử, Vận Mệnh &amp; Dòng Thời Gian, và Tiền Kiếp &amp; Di Sản Luân Hồi.
          </p>

          <div class="test-summary-grid">
            <div class="summary-metric">
              <div class="summary-metric-label">Tổng bài kiểm thử</div>
              <div class="summary-metric-value" id="test-total-count">0</div>
            </div>
            <div class="summary-metric">
              <div class="summary-metric-label">Đã đạt</div>
              <div class="summary-metric-value" id="test-passed-count" style="color: var(--ok-accent);">0</div>
            </div>
            <div class="summary-metric">
              <div class="summary-metric-label">Chưa đạt</div>
              <div class="summary-metric-value" id="test-failed-count" style="color: var(--err-accent);">0</div>
            </div>
            <div class="summary-metric">
              <div class="summary-metric-label">Tổng thời gian</div>
              <div class="summary-metric-value" id="test-duration-total">0ms</div>
            </div>
          </div>

          <div class="test-table-wrap">
            <table class="test-table">
              <thead>
                <tr>
                  <th>Kịch bản kiểm thử</th>
                  <th>Nhóm</th>
                  <th>Kết quả</th>
                  <th>Thời gian</th>
                  <th>Chi tiết thực thi</th>
                </tr>
              </thead>
              <tbody id="test-results-body"></tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    this.runBtn = this.root.querySelector('#run-all-tests-btn') as HTMLButtonElement;
    this.totalEl = this.root.querySelector('#test-total-count') as HTMLElement;
    this.passedEl = this.root.querySelector('#test-passed-count') as HTMLElement;
    this.failedEl = this.root.querySelector('#test-failed-count') as HTMLElement;
    this.durationEl = this.root.querySelector('#test-duration-total') as HTMLElement;
    this.tbody = this.root.querySelector('#test-results-body') as HTMLTableSectionElement;
    this.statusNoteEl = this.root.querySelector('#test-runner-note') as HTMLElement;
  }

  setRunning(isRunning: boolean): void {
    this.runBtn.disabled = isRunning;
    this.runBtn.textContent = isRunning
      ? 'Đang chạy kiểm thử mô phỏng...'
      : `Chạy toàn bộ kiểm thử (${this.latestTotalCases} ca)`;
    this.statusNoteEl.textContent = isRunning
      ? 'Đang thực thi tuần tự các ca kiểm thử chịu lỗi (có kiểm tra thời gian chờ backoff thực tế)...'
      : 'Đã hoàn tất lượt chạy kiểm thử mô phỏng gần nhất.';
  }

  renderResults(results: SimulatedTestResult[]): void {
    const total = results.length;
    this.latestTotalCases = total;
    if (!this.runBtn.disabled) {
      this.runBtn.textContent = `Chạy toàn bộ kiểm thử (${total} ca)`;
    }
    const passed = results.filter((r) => r.status === 'passed').length;
    const failed = results.filter((r) => r.status === 'failed').length;
    const totalMs = results.reduce((sum, r) => sum + r.durationMs, 0);

    this.totalEl.textContent = String(total);
    this.passedEl.textContent = String(passed);
    this.failedEl.textContent = String(failed);
    this.durationEl.textContent = totalMs >= 1000 ? `${(totalMs / 1000).toFixed(1)}s` : `${totalMs}ms`;

    this.tbody.innerHTML = '';
    for (const item of results) {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      tdName.textContent = item.name;

      const tdCat = document.createElement('td');
      tdCat.textContent = item.category;
      tdCat.style.color = 'var(--text-muted)';

      const tdStatus = document.createElement('td');
      const statusSpan = document.createElement('span');
      statusSpan.className = `test-status-text ${item.status}`;
      statusSpan.textContent = STATUS_LABEL[item.status];
      tdStatus.appendChild(statusSpan);

      const tdDuration = document.createElement('td');
      tdDuration.textContent = item.durationMs > 0 ? `${item.durationMs}ms` : '—';
      tdDuration.style.fontVariantNumeric = 'tabular-nums';

      const tdDetail = document.createElement('td');
      tdDetail.textContent = item.detail;
      tdDetail.style.color = 'var(--text-secondary)';

      tr.appendChild(tdName);
      tr.appendChild(tdCat);
      tr.appendChild(tdStatus);
      tr.appendChild(tdDuration);
      tr.appendChild(tdDetail);
      this.tbody.appendChild(tr);
    }
  }
}
