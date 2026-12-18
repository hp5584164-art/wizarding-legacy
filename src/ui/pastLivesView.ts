import type { WorldEngine } from '../engine/worldEngine';
import { MpPastLivesClient, type ServerPastLivesOverview } from '../multiplayer/mpPastLivesClient';
import type { WizardCharacter } from '../types/character';
import {
  CONTINUITY_MODEL_LABELS,
  FAMILY_RELATION_LABELS,
  JOURNAL_SECTION_LABELS,
  LEGACY_ACCESS_LABELS,
  LEGACY_CATEGORY_LABELS,
  MEMORY_STATE_LABELS,
  NPC_EPISTEMIC_LABELS,
  PAST_LIFE_STATUS_LABELS,
  type ContinuityModel,
  type FamilyRelationKind,
  type JournalQueryFilters,
  type PaginatedJournalResult,
  type PastLifePrivacyScope,
  type PastLivesDashboardSnapshot,
  type ReincarnationTriggerType,
} from '../types/pastLives';

type PastLivesSubTab =
  | 'archive'
  | 'journal'
  | 'memories'
  | 'reincarnation'
  | 'legacies'
  | 'bloodline';

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PRIVACY_LABELS: Record<PastLifePrivacyScope, string> = {
  PRIVATE_OWNER: 'Riêng tư (chỉ chủ sở hữu)',
  SHARED_FAMILY: 'Chia sẻ nội bộ gia tộc',
  PUBLIC_HISTORICAL: 'Hồ sơ lịch sử công khai',
  WORLD_CANON: 'Biên niên sử thế giới',
};

const AUTHENTICITY_LABELS: Record<string, string> = {
  AUTHENTIC: 'Ký ức xác thực',
  DISTORTED: 'Ký ức có sai lệch',
  LEGEND: 'Truyền thuyết dân gian',
  UNVERIFIED_CLAIM: 'Lời kể chưa kiểm chứng',
};

export class PastLivesView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly mpPastLivesClient: MpPastLivesClient;
  private readonly onNavigateToCreator: () => void;

  private characters: WizardCharacter[] = [];
  private activeCharacterId: string | null = null;
  private snapshot: PastLivesDashboardSnapshot | null = null;
  private serverOverview: ServerPastLivesOverview | null = null;

  private activeSubTab: PastLivesSubTab = 'archive';
  private selectedPastLifeId: string | null = null;
  private journalPageResult: PaginatedJournalResult | null = null;
  private journalFilters: JournalQueryFilters = {
    pastLifeId: 'all',
    eraId: 'all',
    section: 'all',
    searchQuery: '',
    bookmarkedOnly: false,
    page: 1,
    pageSize: 4,
  };
  private aiInsight: { text: string; usedAI: boolean } | null = null;
  private statusBanner: { tone: 'info' | 'success' | 'error'; text: string } | null = null;
  private isBusy = false;

  constructor(
    root: HTMLElement,
    engine: WorldEngine,
    options: { onNavigateToCreator: () => void }
  ) {
    this.root = root;
    this.engine = engine;
    this.mpPastLivesClient = new MpPastLivesClient(engine.multiplayerClient);
    this.onNavigateToCreator = options.onNavigateToCreator;
  }

  private getActiveCharacter(): WizardCharacter | null {
    if (!this.activeCharacterId) return this.characters[0] ?? null;
    return this.characters.find((c) => c.identity.characterId === this.activeCharacterId) ?? null;
  }

  async refreshView(selectCharId?: string): Promise<void> {
    const playerId = this.engine.dataManager.getActivePlayerId();
    const charRes = await this.engine.characterManager.listCharacters(playerId, playerId);
    this.characters = charRes.ok && charRes.data ? charRes.data : [];

    if (selectCharId) {
      this.activeCharacterId = selectCharId;
    } else if (
      !this.activeCharacterId ||
      !this.characters.some((c) => c.identity.characterId === this.activeCharacterId)
    ) {
      this.activeCharacterId = this.characters[0]?.identity.characterId ?? null;
    }

    const activeChar = this.getActiveCharacter();
    if (activeChar) {
      const snapRes = await this.engine.pastLivesEngine.getDashboardSnapshot(playerId, activeChar);
      this.snapshot = snapRes.ok && snapRes.data ? snapRes.data : null;

      if (this.snapshot && this.snapshot.pastLives.length > 0) {
        if (
          !this.selectedPastLifeId ||
          !this.snapshot.pastLives.some((p) => p.pastLifeId === this.selectedPastLifeId)
        ) {
          this.selectedPastLifeId = this.snapshot.pastLives[0].pastLifeId;
        }
      } else {
        this.selectedPastLifeId = null;
      }

      // Lazy load: chỉ truy vấn trang nhật ký khi người dùng đang mở tab Nhật Ký
      if (this.activeSubTab === 'journal') {
        await this.loadJournalPage(activeChar);
      }
    } else {
      this.snapshot = null;
    }

    if (this.engine.multiplayerClient.isAuthenticated()) {
      this.serverOverview = await this.mpPastLivesClient.fetchOverview(
        activeChar?.identity.characterId
      );
    } else {
      this.serverOverview = null;
    }

    this.render();
  }

  private async loadJournalPage(character: WizardCharacter): Promise<void> {
    const playerId = this.engine.dataManager.getActivePlayerId();
    const res = await this.engine.pastLivesEngine.queryJournal({
      actorPlayerId: playerId,
      character,
      filters: this.journalFilters,
    });
    if (res.ok && res.data) {
      this.journalPageResult = res.data;
    }
  }

  private renderSubTabBody(char: WizardCharacter, snap: PastLivesDashboardSnapshot): string {
    if (this.activeSubTab === 'archive') {
      const selectedLife =
        snap.pastLives.find((p) => p.pastLifeId === this.selectedPastLifeId) ??
        snap.pastLives[0] ??
        null;

      return `
        <div class="canon-workspace-grid">
          <div class="canon-story-list">
            <h3 class="step-heading">Kho Lưu Trữ Tiền Kiếp (${snap.pastLives.length})</h3>
            ${
              snap.pastLives.length === 0
                ? `<p class="field-hint">Nhân vật này chưa có hồ sơ tiền kiếp nào — hệ thống không gán ép tiền kiếp mặc định. Bạn có thể khám phá dấu vết bên dưới khi sẵn sàng.</p>`
                : snap.pastLives
                    .map(
                      (pl) => `
                  <button type="button" class="canon-story-item${selectedLife?.pastLifeId === pl.pastLifeId ? ' is-selected' : ''}" data-select-pl="${escapeHtml(pl.pastLifeId)}">
                    <div class="field-hint">${escapeHtml(PAST_LIFE_STATUS_LABELS[pl.status])} · ${escapeHtml(pl.eraLabel)}</div>
                    <div class="canon-story-item-title">${escapeHtml(pl.fullName)}</div>
                    <div class="field-hint">Dòng thời gian: ${escapeHtml(pl.timelineId)} · ${escapeHtml(PRIVACY_LABELS[pl.privacyScope])}</div>
                  </button>`
                    )
                    .join('')
            }

            <div class="canon-ref-box" style="margin-top:8px;">
              <h4 class="field-label">Khám phá dấu vết lịch sử / Hạt giống Prompt 13</h4>
              <p class="field-hint" style="margin-bottom:10px;">
                Khởi mở đầu mối lịch sử gắn với Học Viện Ánh Trăng Đen &amp; Hogwarts hoặc liên kết từ Động cơ Dòng thời gian.
              </p>
              <div style="display:flex; flex-wrap:wrap; gap:8px;">
                <button type="button" id="pl-discover-lead-btn" class="btn btn-primary btn-sm">Khám phá dấu vết lịch sử</button>
                <button type="button" id="pl-import-p13-btn" class="btn btn-secondary btn-sm">Liên kết hạt giống Dòng thời gian</button>
              </div>
            </div>
          </div>

          <div>
            ${
              selectedLife
                ? `
              <div class="canon-ref-box">
                <div class="field-hint">${escapeHtml(PAST_LIFE_STATUS_LABELS[selectedLife.status])} · ${escapeHtml(selectedLife.eraLabel)} · ${escapeHtml(selectedLife.bloodlineLabel)}</div>
                <h3 class="step-heading" style="margin-top:4px;">${escapeHtml(selectedLife.fullName)}</h3>
                <p style="color:var(--text-secondary); margin:8px 0;">${escapeHtml(selectedLife.appearanceSummary)}</p>
                <p class="field-hint">Nơi sinh: ${escapeHtml(selectedLife.birthPlace)} ${selectedLife.hogwartsHouse ? `· Nhà: ${escapeHtml(selectedLife.hogwartsHouse)}` : ''} · Vai trò: ${escapeHtml(selectedLife.occupation)}</p>
                <p class="field-hint" style="margin-top:6px;">Gia đình &amp; Huyết thống: ${escapeHtml(selectedLife.familySummary)}</p>
                ${selectedLife.endOfLifeCause ? `<p class="field-hint" style="margin-top:6px;">Kết thúc cuộc đời: ${escapeHtml(selectedLife.endOfLifeCause)}</p>` : ''}

                <div style="display:grid; grid-template-columns:1fr; gap:10px; margin-top:12px;">
                  <div>
                    <strong class="field-label">Năng lực &amp; Thành tựu</strong>
                    <ul class="history-list">
                      ${[...selectedLife.magicalAbilities, ...selectedLife.achievements].map((x) => `<li>${escapeHtml(x)}</li>`).join('') || '<li>Chưa ghi nhận thêm.</li>'}
                    </ul>
                  </div>
                  <div>
                    <strong class="field-label">Sai lầm &amp; Bí mật</strong>
                    <ul class="history-list">
                      ${[...selectedLife.mistakes, ...selectedLife.secrets].map((x) => `<li>${escapeHtml(x)}</li>`).join('') || '<li>Không có ghi chép công khai.</li>'}
                    </ul>
                  </div>
                </div>

                <div style="margin-top:14px; padding-top:12px; border-top:1px solid rgba(255,255,255,0.08);">
                  <label class="field-label" for="pl-privacy-select">Quyền riêng tư hồ sơ tiền kiếp</label>
                  <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    <select id="pl-privacy-select" class="creator-select" style="flex:1; min-width:210px;">
                      <option value="PRIVATE_OWNER"${selectedLife.privacyScope === 'PRIVATE_OWNER' ? ' selected' : ''}>Riêng tư (chỉ chủ sở hữu)</option>
                      <option value="SHARED_FAMILY"${selectedLife.privacyScope === 'SHARED_FAMILY' ? ' selected' : ''}>Chia sẻ nội bộ gia tộc</option>
                      <option value="PUBLIC_HISTORICAL"${selectedLife.privacyScope === 'PUBLIC_HISTORICAL' ? ' selected' : ''}>Hồ sơ lịch sử công khai</option>
                    </select>
                    <button type="button" id="pl-save-privacy-btn" class="btn btn-secondary btn-sm" data-pl-id="${escapeHtml(selectedLife.pastLifeId)}">Cập nhật quyền</button>
                  </div>
                </div>
              </div>`
                : `<div class="canon-ref-box"><p class="field-hint">Chọn một tiền kiếp ở cột trái hoặc nhấn "Khám phá dấu vết lịch sử" để mở hồ sơ chi tiết.</p></div>`
            }

            <div class="canon-ref-box" style="margin-top:12px;">
              <h4 class="field-label">Mạch Liên Kết Luân Hồi / Di Sản (${snap.continuities.length})</h4>
              ${
                snap.continuities.length === 0
                  ? `<p class="field-hint">Chưa xác định mô hình liên kết (không mặc định linh hồn tái sinh cho mọi nhân vật).</p>`
                  : snap.continuities
                      .map(
                        (c) => `
                    <div class="canon-exec-row">
                      <div>
                        <strong>${escapeHtml(c.title)}</strong>
                        <div class="field-hint">${escapeHtml(CONTINUITY_MODEL_LABELS[c.model])} · ${c.orderedPastLifeIds.length} kiếp</div>
                        <div class="field-hint">${escapeHtml(c.loreExplanation)}</div>
                      </div>
                    </div>`
                      )
                      .join('')
              }
            </div>
          </div>
        </div>
      `;
    }

    if (this.activeSubTab === 'journal') {
      const jr = this.journalPageResult;
      return `
        <div class="canon-ref-box">
          <div class="step-header-row">
            <div>
              <h3 class="step-heading">Nhật Ký Tiền Kiếp (Lazy Load &amp; Phân Trang)</h3>
              <p class="field-hint">Chỉ nạp từng trang mục nhật ký khi cần để tối ưu bộ nhớ cho thiết bị RAM 2GB.</p>
            </div>
            <span class="field-hint" style="font-variant-numeric:tabular-nums;">Tổng mục: ${snap.totalJournalCount}</span>
          </div>

          <div class="canon-filter-row">
            <input type="text" id="pl-jrnl-search" class="creator-input" style="max-width:260px;" placeholder="Tìm kỷ niệm, nguồn gốc..." value="${escapeHtml(this.journalFilters.searchQuery || '')}" />
            <select id="pl-jrnl-section" class="creator-select" style="max-width:220px;">
              <option value="all"${this.journalFilters.section === 'all' ? ' selected' : ''}>Tất cả phân mục</option>
              ${Object.entries(JOURNAL_SECTION_LABELS)
                .map(
                  ([k, label]) =>
                    `<option value="${k}"${this.journalFilters.section === k ? ' selected' : ''}>${escapeHtml(label)}</option>`
                )
                .join('')}
            </select>
            <label class="lock-toggle">
              <input type="checkbox" id="pl-jrnl-bookmark-only"${this.journalFilters.bookmarkedOnly ? ' checked' : ''} />
              <span>Chỉ xem mục đánh dấu</span>
            </label>
            <button type="button" id="pl-jrnl-filter-btn" class="btn btn-primary btn-sm" style="width:auto;">Tìm kiếm</button>
          </div>

          ${
            !jr || jr.items.length === 0
              ? `<p class="field-hint">Chưa có mục nhật ký nào khớp điều kiện lọc. Hãy khám phá dấu vết lịch sử hoặc đổi bộ lọc.</p>`
              : jr.items
                  .map(
                    (item) => `
                <div class="canon-exec-row">
                  <div style="flex:1;">
                    <div class="field-hint">${escapeHtml(JOURNAL_SECTION_LABELS[item.section])} · ${escapeHtml(AUTHENTICITY_LABELS[item.authenticity] || item.authenticity)} · Timeline: ${escapeHtml(item.timelineId)}</div>
                    <strong>${escapeHtml(item.title)}</strong>
                    <p style="color:var(--text-secondary); margin:4px 0;">${escapeHtml(item.content)}</p>
                    <div class="field-hint">Nguồn gốc: ${escapeHtml(item.sourceOrigin)}</div>
                  </div>
                  <button type="button" class="btn btn-ghost btn-sm" data-bookmark-entry="${escapeHtml(item.entryId)}">
                    ${item.isBookmarked ? 'Bỏ đánh dấu' : 'Đánh dấu'}
                  </button>
                </div>`
                  )
                  .join('')
          }

          ${
            jr
              ? `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:12px;">
              <button type="button" id="pl-jrnl-prev" class="btn btn-ghost btn-sm"${jr.page <= 1 ? ' disabled' : ''}>Trang trước</button>
              <span class="field-hint" style="font-variant-numeric:tabular-nums;">Trang ${jr.page} / ${jr.totalPages} (${jr.totalItems} mục)</span>
              <button type="button" id="pl-jrnl-next" class="btn btn-ghost btn-sm"${jr.page >= jr.totalPages ? ' disabled' : ''}>Trang sau</button>
            </div>`
              : ''
          }
        </div>
      `;
    }

    if (this.activeSubTab === 'memories') {
      return `
        <div class="destiny-grid-two">
          <div class="canon-ref-box">
            <h3 class="step-heading">Ký Ức Xuyên Kiếp (${snap.memories.length})</h3>
            <p class="field-hint" style="margin-bottom:10px;">
              Ký ức được hé mở dần — nhân vật hiện tại luôn tự chủ chọn đón nhận, nghi vấn hay gác lại.
            </p>
            ${
              snap.memories.length === 0
                ? `<p class="field-hint">Chưa có mảnh ký ức xuyên kiếp nào được kích hoạt.</p>`
                : snap.memories
                    .map(
                      (m) => `
                  <div class="destiny-chain-node" style="margin-bottom:10px;">
                    <div class="field-hint" style="font-variant-numeric:tabular-nums;">
                      ${escapeHtml(MEMORY_STATE_LABELS[m.state])} · Đầy đủ ${m.completenessPct}% · Tin cậy ${m.reliabilityScore}% · ${escapeHtml(AUTHENTICITY_LABELS[m.authenticity] || m.authenticity)}
                    </div>
                    <strong style="color:var(--gold-bright);">${escapeHtml(m.title)}</strong>
                    <p style="color:var(--text-secondary); margin:4px 0;">
                      ${escapeHtml(m.state === 'VERIFIED' || m.state === 'RECOGNIZED' ? m.fullVerifiedNarrative : m.fragmentSummary)}
                    </p>
                    <div class="field-hint">Điều kiện: ${escapeHtml(m.unlockConditionSummary)} · Nguồn: ${escapeHtml(m.sourceOrigin)}</div>
                    <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">
                      <button type="button" class="btn btn-secondary btn-sm" data-mem-discover="${escapeHtml(m.memoryId)}">Lần theo mảnh ký ức</button>
                      <button type="button" class="btn btn-primary btn-sm" data-mem-verify="${escapeHtml(m.memoryId)}">Xác thực bằng chứng</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-mem-reject="${escapeHtml(m.memoryId)}">Giữ khoảng cách</button>
                    </div>
                  </div>`
                    )
                    .join('')
            }
          </div>

          <div class="canon-ref-box">
            <h3 class="step-heading">Nhận Thức Của NPC Về Tiền Kiếp (${snap.npcKnowledge.length})</h3>
            <p class="field-hint" style="margin-bottom:10px;">
              Quan hệ quá khứ tuyệt đối KHÔNG tự động chuyển thành tình cảm hay lòng tin ở kiếp hiện tại.
            </p>
            ${
              snap.npcKnowledge.length === 0
                ? `<p class="field-hint">Chưa có NPC nào liên quan tới tiền kiếp của nhân vật này.</p>`
                : snap.npcKnowledge
                    .map(
                      (nk) => `
                  <div class="canon-exec-row">
                    <div>
                      <div class="field-hint">${escapeHtml(NPC_EPISTEMIC_LABELS[nk.epistemicStatus])} · ${nk.hasRecognizedPresentCharacter ? 'Đã có bằng chứng liên hệ' : 'Chưa nhận diện nhân vật hiện tại'}</div>
                      <strong>${escapeHtml(nk.npcName)}</strong>
                      <p style="color:var(--text-secondary); margin:3px 0;">${escapeHtml(nk.knownSummary)}</p>
                      <div class="field-hint">Yêu cầu chứng cứ: ${escapeHtml(nk.requiredEvidenceToRecognizePresent)}</div>
                    </div>
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      `;
    }

    if (this.activeSubTab === 'reincarnation') {
      return `
        <div class="destiny-grid-two">
          <form id="pl-reincarnate-form" class="canon-ref-box">
            <h3 class="step-heading">Khởi Tạo Kiếp Sống Mới (Có Xác Nhận)</h3>
            <p class="field-hint" style="margin-bottom:10px;">
              Bảo toàn nguyên vẹn nhân vật cũ "${escapeHtml(char.identity.fullName)}" (ID: ${escapeHtml(char.identity.characterId)}) dưới dạng Tiền Kiếp; tạo Character ID mới và KHÔNG tự động sao chép chỉ số hay kỹ năng.
            </p>
            <div class="creator-field">
              <label class="field-label" for="reinc-new-name">Tên nhân vật mới *</label>
              <input id="reinc-new-name" class="creator-input" type="text" placeholder="Ví dụ: Lâm Thiên Vũ" required />
            </div>
            <div class="creator-grid-2">
              <div class="creator-field">
                <label class="field-label" for="reinc-model">Mô hình liên kết</label>
                <select id="reinc-model" class="creator-select">
                  <option value="REINCARNATION">Luân hồi linh hồn (Reincarnation)</option>
                  <option value="SPIRITUAL_ECHO">Dư âm tinh thần (Spiritual Echo)</option>
                  <option value="ANCESTRAL_LEGACY">Di sản huyết thống (Ancestral Legacy)</option>
                  <option value="MAGICAL_RESONANCE">Cộng hưởng phép thuật (Magical Resonance)</option>
                </select>
              </div>
              <div class="creator-field">
                <label class="field-label" for="reinc-trigger">Cơ chế kích hoạt</label>
                <select id="reinc-trigger" class="creator-select">
                  <option value="PLAYER_CONFIRMED_REBIRTH">Người chơi xác nhận bước sang kiếp mới</option>
                  <option value="END_OF_LIFE">Khép lại cuối đời tự nhiên</option>
                  <option value="MAGICAL_EVENT">Biến cố phép thuật Chuông Bạc</option>
                </select>
              </div>
            </div>
            <div class="creator-field">
              <label class="field-label" for="reinc-notes">Lời nhắn &amp; tổng kết cuối đời</label>
              <textarea id="reinc-notes" class="creator-textarea" rows="3" placeholder="Điều nhân vật hiện tại muốn để lại cho thế hệ sau..."></textarea>
            </div>
            <label class="lock-toggle" style="margin-bottom:10px;">
              <input type="checkbox" id="reinc-confirm-check" />
              <span>Tôi xác nhận lưu trữ nhân vật hiện tại thành Tiền Kiếp và tạo nhân vật hoàn toàn mới.</span>
            </label>
            <button type="submit" class="btn btn-primary btn-sm">Xác nhận luân hồi</button>
          </form>

          <div class="canon-ref-box">
            <h3 class="step-heading">Lịch Sử Luân Hồi (${snap.reincarnationHistory.length})</h3>
            ${
              snap.reincarnationHistory.length === 0
                ? `<p class="field-hint">Chưa có chu kỳ luân hồi nào được thực hiện.</p>`
                : snap.reincarnationHistory
                    .map(
                      (rc) => `
                  <div class="canon-exec-row">
                    <div>
                      <div class="field-hint">${new Date(rc.createdAt).toLocaleString('vi-VN')} · ${escapeHtml(CONTINUITY_MODEL_LABELS[rc.continuityModel])}</div>
                      <strong>${escapeHtml(rc.previousCharacterName)} → ${escapeHtml(rc.newCharacterName)}</strong>
                      <p class="field-hint">${escapeHtml(rc.relationBetweenLives)}</p>
                      <p class="field-hint">Ghi chú cuối đời: ${escapeHtml(rc.finalLifeNotes || '—')}</p>
                    </div>
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      `;
    }

    if (this.activeSubTab === 'legacies') {
      return `
        <div class="destiny-grid-two">
          <div class="canon-ref-box">
            <h3 class="step-heading">Kho Di Sản Xuyên Thế Hệ (${snap.legacies.length})</h3>
            <p class="field-hint" style="margin-bottom:10px;">
              Di sản không tự động thuộc về hậu duệ và không quyết định số phận — bạn có thể Tiếp nhận (nếu đủ điều kiện) hoặc Từ chối hoàn toàn.
            </p>
            ${
              snap.legacies.length === 0
                ? `<p class="field-hint">Chưa ghi nhận di sản nào.</p>`
                : snap.legacies
                    .map(
                      (lg) => `
                  <div class="destiny-chain-node" style="margin-bottom:10px;">
                    <div class="field-hint">${escapeHtml(LEGACY_CATEGORY_LABELS[lg.category])} · ${escapeHtml(LEGACY_ACCESS_LABELS[lg.accessState])}</div>
                    <strong style="color:var(--gold-bright);">${escapeHtml(lg.title)}</strong>
                    <p style="color:var(--text-secondary); margin:4px 0;">${escapeHtml(lg.description)}</p>
                    <div class="field-hint">Điều kiện: ${escapeHtml(lg.inheritanceConditionSummary)}</div>
                    ${lg.curseOrOathNote ? `<div class="field-hint">Lời thề/Lời nguyền: ${escapeHtml(lg.curseOrOathNote)}</div>` : ''}
                    <div style="display:flex; gap:8px; margin-top:8px;">
                      <button type="button" class="btn btn-primary btn-sm" data-leg-accept="${escapeHtml(lg.legacyId)}">Tiếp nhận</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-leg-decline="${escapeHtml(lg.legacyId)}">Từ chối</button>
                    </div>
                  </div>`
                    )
                    .join('')
            }
          </div>

          <div class="canon-ref-box">
            <h3 class="step-heading">Việc Còn Dang Dở &amp; Lời Hứa Cũ (${snap.unfinishedBusiness.length})</h3>
            ${
              snap.unfinishedBusiness.length === 0
                ? `<p class="field-hint">Không có lời hứa hay món nợ nào còn bỏ ngỏ.</p>`
                : snap.unfinishedBusiness
                    .map(
                      (ub) => `
                  <div class="destiny-chain-node" style="margin-bottom:10px;">
                    <div class="field-hint">${escapeHtml(ub.originCharacterName)} · Trạng thái: ${escapeHtml(ub.status)}</div>
                    <strong>${escapeHtml(ub.title)}</strong>
                    <p style="color:var(--text-secondary); margin:4px 0;">${escapeHtml(ub.summary)}</p>
                    <div style="display:flex; gap:8px; margin-top:6px;">
                      <button type="button" class="btn btn-secondary btn-sm" data-ub-resolve="${escapeHtml(ub.itemId)}">Hoàn thành</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-ub-decline="${escapeHtml(ub.itemId)}">Khước từ</button>
                    </div>
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      `;
    }

    // bloodline + timeline connections + backup + AI insight
    const firstBld = snap.bloodlines[0] ?? null;
    return `
      <div class="destiny-grid-two">
        <div class="canon-ref-box">
          <h3 class="step-heading">Gia Phả &amp; Huyết Thống</h3>
          ${
            !firstBld
              ? `<p class="field-hint">Chưa có gia phả liên kết (người có cùng dòng máu không mặc định là cùng linh hồn).</p>`
              : `
            <p style="color:var(--gold-bright); font-weight:700;">${escapeHtml(firstBld.familyName)}</p>
            <p class="field-hint" style="margin-bottom:8px;">Gia huấn: "${escapeHtml(firstBld.crestMotto)}"</p>
            ${firstBld.members
              .slice()
              .sort((a, b) => a.generationIndex - b.generationIndex)
              .map(
                (m) => `
                <div class="canon-exec-row">
                  <div>
                    <div class="field-hint" style="font-variant-numeric:tabular-nums;">Thế hệ ${m.generationIndex} · ${escapeHtml(FAMILY_RELATION_LABELS[m.relationKind])} · ${m.isLiving ? 'Còn sống' : 'Đã qua đời'}</div>
                    <strong>${escapeHtml(m.fullName)}</strong>
                    <div class="field-hint">${escapeHtml(m.bloodlineTraitOrNote)}</div>
                  </div>
                </div>`
              )
              .join('')}
            <form id="pl-add-bloodline-form" style="margin-top:12px; padding-top:10px; border-top:1px solid rgba(255,255,255,0.08);">
              <strong class="field-label">Bổ sung nhánh gia phả</strong>
              <div class="creator-grid-2" style="margin-top:6px;">
                <input id="pl-bld-name" class="creator-input" type="text" placeholder="Họ tên thành viên" required />
                <select id="pl-bld-kind" class="creator-select">
                  <option value="BLOODLINE">Quan hệ huyết thống</option>
                  <option value="ADOPTIVE">Quan hệ nhận nuôi</option>
                  <option value="MARRIAGE">Quan hệ hôn nhân</option>
                  <option value="HEIRSHIP">Quan hệ kế thừa danh vị</option>
                </select>
              </div>
              <input id="pl-bld-note" class="creator-input" style="margin-top:8px;" type="text" placeholder="Ghi chú vai trò / bối cảnh" required />
              <button type="submit" class="btn btn-secondary btn-sm" style="margin-top:8px;" data-bld-id="${escapeHtml(firstBld.bloodlineId)}">Thêm vào gia phả</button>
            </form>
          `
          }
        </div>

        <div style="display:flex; flex-direction:column; gap:12px;">
          <div class="canon-ref-box">
            <h3 class="step-heading">Liên Kết Dòng Thời Gian (${snap.timelineLinks.length})</h3>
            <p class="field-hint" style="margin-bottom:8px;">Cô lập tuyệt đối giữa dòng thời gian gốc và các nhánh lịch sử thay thế.</p>
            ${
              snap.timelineLinks.length === 0
                ? `<p class="field-hint">Chưa có liên kết dòng thời gian tiền kiếp.</p>`
                : snap.timelineLinks
                    .map(
                      (tl) => `
                  <div class="canon-exec-row">
                    <div>
                      <div class="field-hint">${escapeHtml(tl.relationKind)} · ${tl.verifiedOrigin ? 'Nguồn xác thực' : 'Truyền thuyết'}</div>
                      <strong>${escapeHtml(tl.timelineName)}</strong>
                      <div class="field-hint">${escapeHtml(tl.note)}</div>
                    </div>
                  </div>`
                    )
                    .join('')
            }
          </div>

          <div class="canon-ref-box">
            <h3 class="step-heading">Sao Lưu An Toàn &amp; Tóm Tắt AI (Tùy Chọn)</h3>
            <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:8px;">
              <button type="button" id="pl-backup-btn" class="btn btn-secondary btn-sm">Lưu bản sao lưu (${snap.backupsCount})</button>
              <button type="button" id="pl-ai-summary-btn" class="btn btn-ghost btn-sm">Tóm tắt mạch tiền kiếp (AI / Offline)</button>
            </div>
            ${
              this.aiInsight
                ? `<div class="ai-proposal-box" style="margin-top:10px;"><p style="margin:0;">${escapeHtml(this.aiInsight.text)}</p><div class="field-hint" style="margin-top:4px;">Nguồn: ${this.aiInsight.usedAI ? 'Gemini AI (chỉ tóm tắt dữ liệu thật)' : 'Logic quy tắc nội bộ (không tốn quota)'}</div></div>`
                : ''
            }
          </div>
        </div>
      </div>
    `;
  }

  render(): void {
    const activeChar = this.getActiveCharacter();
    const snap = this.snapshot;

    if (!activeChar || !snap) {
      this.root.innerHTML = `
        <section class="grimoire-card">
          <div class="card-inner">
            <h2 class="panel-heading">Tiền Kiếp, Nhật Ký Luân Hồi &amp; Di Sản</h2>
            <p class="panel-subtitle">Hãy tạo hoặc chọn một nhân vật phù thủy trước khi mở Kho Tiền Kiếp &amp; Di Sản.</p>
            <button type="button" id="pl-goto-creator-btn" class="btn btn-primary btn-sm" style="width:auto;">
              Đi tới Trình Tạo Nhân Vật
            </button>
          </div>
        </section>
      `;
      this.root.querySelector('#pl-goto-creator-btn')?.addEventListener('click', () => {
        this.onNavigateToCreator();
      });
      return;
    }

    const verifiedMemCount = snap.memories.filter((m) => m.state === 'VERIFIED').length;

    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="pl-heading">
        <div class="card-inner">
          <div class="step-header-row">
            <div>
              <h2 class="panel-heading" id="pl-heading">Tiền Kiếp, Luân Hồi &amp; Di Sản</h2>
              <p class="panel-subtitle" style="margin-bottom:0;">
                Hồ sơ tiền kiếp, ký ức xuyên kiếp có kiểm chứng và quyền tự chủ di sản cho ${escapeHtml(activeChar.identity.fullName)}.
              </p>
            </div>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <label class="field-label" for="pl-char-select" style="margin:0;">Nhân vật:</label>
              <select id="pl-char-select" class="creator-select" style="min-width:210px;">
                ${this.characters
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.identity.characterId)}"${c.identity.characterId === activeChar.identity.characterId ? ' selected' : ''}>${escapeHtml(c.identity.fullName)} (${c.identity.status})</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>

          <div class="canon-kpi-strip" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px; margin:14px 0;">
            <div class="canon-kpi-item">
              <span class="canon-kpi-label">Hồ sơ tiền kiếp</span>
              <span class="canon-kpi-val" style="font-variant-numeric:tabular-nums;">${snap.pastLives.length}</span>
            </div>
            <div class="canon-kpi-item">
              <span class="canon-kpi-label">Ký ức xác thực</span>
              <span class="canon-kpi-val" style="font-variant-numeric:tabular-nums;">${verifiedMemCount} / ${snap.memories.length}</span>
            </div>
            <div class="canon-kpi-item">
              <span class="canon-kpi-label">Di sản &amp; Việc dang dở</span>
              <span class="canon-kpi-val" style="font-variant-numeric:tabular-nums;">${snap.legacies.length} · ${snap.unfinishedBusiness.length}</span>
            </div>
            <div class="canon-kpi-item">
              <span class="canon-kpi-label">Chu kỳ luân hồi</span>
              <span class="canon-kpi-val" style="font-variant-numeric:tabular-nums;">${snap.reincarnationHistory.length}</span>
            </div>
          </div>

          ${
            this.statusBanner
              ? `<div class="notification-box" data-tone="${this.statusBanner.tone}" style="margin-bottom:12px;">${escapeHtml(this.statusBanner.text)}</div>`
              : ''
          }

          ${
            this.serverOverview
              ? `<p class="field-hint" style="margin-bottom:10px;">Đồng bộ Online: ${this.serverOverview.pastLives.length} hồ sơ hiển thị · ${this.serverOverview.reincarnationHistory.length} lượt luân hồi trên máy chủ.</p>`
              : ''
          }

          <div class="canon-subtab-bar" role="tablist" aria-label="Phân mục Tiền Kiếp" style="margin-bottom:14px;">
            <button type="button" class="tab-btn" data-pl-subtab="archive" aria-selected="${this.activeSubTab === 'archive' ? 'true' : 'false'}">Hồ Sơ Tiền Kiếp</button>
            <button type="button" class="tab-btn" data-pl-subtab="journal" aria-selected="${this.activeSubTab === 'journal' ? 'true' : 'false'}">Nhật Ký (Phân Trang)</button>
            <button type="button" class="tab-btn" data-pl-subtab="memories" aria-selected="${this.activeSubTab === 'memories' ? 'true' : 'false'}">Ký Ức &amp; NPC</button>
            <button type="button" class="tab-btn" data-pl-subtab="reincarnation" aria-selected="${this.activeSubTab === 'reincarnation' ? 'true' : 'false'}">Luân Hồi</button>
            <button type="button" class="tab-btn" data-pl-subtab="legacies" aria-selected="${this.activeSubTab === 'legacies' ? 'true' : 'false'}">Di Sản &amp; Lời Hứa</button>
            <button type="button" class="tab-btn" data-pl-subtab="bloodline" aria-selected="${this.activeSubTab === 'bloodline' ? 'true' : 'false'}">Gia Phả &amp; Timeline</button>
          </div>

          ${this.renderSubTabBody(activeChar, snap)}
        </div>
      </section>
    `;

    this.attachEvents(activeChar);
  }

  private attachEvents(char: WizardCharacter): void {
    const playerId = this.engine.dataManager.getActivePlayerId();

    this.root.querySelector('#pl-char-select')?.addEventListener('change', async (e) => {
      const nextId = (e.target as HTMLSelectElement).value;
      this.aiInsight = null;
      this.statusBanner = null;
      await this.refreshView(nextId);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pl-subtab]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = btn.getAttribute('data-pl-subtab') as PastLivesSubTab | null;
        if (!next) return;
        this.activeSubTab = next;
        if (next === 'journal') {
          await this.loadJournalPage(char);
        }
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-select-pl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedPastLifeId = btn.getAttribute('data-select-pl');
        this.render();
      });
    });

    this.root.querySelector('#pl-discover-lead-btn')?.addEventListener('click', async () => {
      if (this.isBusy) return;
      this.isBusy = true;
      try {
        const res = await this.engine.pastLivesEngine.discoverCanonPastLifeLead({
          actorPlayerId: playerId,
          character: char,
          trigger: 'DREAM',
        });
        this.statusBanner = res.ok
          ? {
              tone: 'success',
              text: res.data?.newlyUnlocked
                ? 'Đã phát hiện dấu vết Lâm Nguyệt Dao & Chuông Bạc Ánh Trăng Đen.'
                : 'Dấu vết lịch sử này đã nằm trong Kho Lưu Trữ của bạn.',
            }
          : { tone: 'error', text: res.error || 'Không thể khám phá dấu vết.' };
        await this.refreshView(char.identity.characterId);
      } finally {
        this.isBusy = false;
      }
    });

    this.root.querySelector('#pl-import-p13-btn')?.addEventListener('click', async () => {
      if (this.isBusy) return;
      this.isBusy = true;
      try {
        const dt = await this.engine.timelineBranchEngine.getDashboardSnapshot(playerId, char);
        if (!dt.ok || !dt.data) {
          this.statusBanner = { tone: 'error', text: dt.error || 'Không đọc được hạt giống Prompt 13.' };
          this.render();
          return;
        }
        const res = await this.engine.pastLivesEngine.importPrompt13SeedReference({
          actorPlayerId: playerId,
          character: char,
          seed: dt.data.prompt14SeedPreview,
        });
        this.statusBanner = res.ok
          ? { tone: 'success', text: 'Đã liên kết hạt giống Dòng Thời Gian từ Prompt 13 vào hồ sơ Tiền Kiếp.' }
          : { tone: 'error', text: res.error || 'Không thể nhập hạt giống.' };
        await this.refreshView(char.identity.characterId);
      } finally {
        this.isBusy = false;
      }
    });

    this.root.querySelector('#pl-save-privacy-btn')?.addEventListener('click', async (e) => {
      const plId = (e.currentTarget as HTMLElement).getAttribute('data-pl-id');
      const scope = (this.root.querySelector('#pl-privacy-select') as HTMLSelectElement | null)
        ?.value as PastLifePrivacyScope | undefined;
      if (!plId || !scope) return;
      const res = await this.engine.pastLivesEngine.updatePastLifePrivacy({
        actorPlayerId: playerId,
        character: char,
        pastLifeId: plId,
        privacyScope: scope,
      });
      this.statusBanner = res.ok
        ? { tone: 'success', text: `Đã cập nhật quyền riêng tư: ${PRIVACY_LABELS[scope]}.` }
        : { tone: 'error', text: res.error || 'Không thể cập nhật quyền riêng tư.' };
      await this.refreshView(char.identity.characterId);
    });

    // Journal filters & pagination
    this.root.querySelector('#pl-jrnl-filter-btn')?.addEventListener('click', async () => {
      const qEl = this.root.querySelector('#pl-jrnl-search') as HTMLInputElement | null;
      const secEl = this.root.querySelector('#pl-jrnl-section') as HTMLSelectElement | null;
      const bmEl = this.root.querySelector('#pl-jrnl-bookmark-only') as HTMLInputElement | null;
      this.journalFilters = {
        ...this.journalFilters,
        searchQuery: qEl?.value ?? '',
        section: (secEl?.value as JournalQueryFilters['section']) || 'all',
        bookmarkedOnly: Boolean(bmEl?.checked),
        page: 1,
      };
      await this.loadJournalPage(char);
      this.render();
    });

    this.root.querySelector('#pl-jrnl-prev')?.addEventListener('click', async () => {
      this.journalFilters.page = Math.max(1, (this.journalFilters.page ?? 1) - 1);
      await this.loadJournalPage(char);
      this.render();
    });

    this.root.querySelector('#pl-jrnl-next')?.addEventListener('click', async () => {
      this.journalFilters.page = (this.journalFilters.page ?? 1) + 1;
      await this.loadJournalPage(char);
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-bookmark-entry]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const entryId = btn.getAttribute('data-bookmark-entry');
        if (!entryId) return;
        await this.engine.pastLivesEngine.toggleJournalBookmark({
          actorPlayerId: playerId,
          character: char,
          entryId,
        });
        await this.loadJournalPage(char);
        this.render();
      });
    });

    // Cross-Life Memories
    this.root.querySelectorAll<HTMLButtonElement>('[data-mem-discover]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const memoryId = btn.getAttribute('data-mem-discover');
        if (!memoryId) return;
        const res = await this.engine.pastLivesEngine.advanceMemoryDiscovery({
          actorPlayerId: playerId,
          character: char,
          memoryId,
          action: 'DISCOVER_FRAGMENT',
        });
        this.statusBanner = res.ok
          ? { tone: 'success', text: `Đã lần ra thêm manh mối cho "${res.data?.title}".` }
          : { tone: 'error', text: res.error || 'Chưa thể mở khóa.' };
        await this.refreshView(char.identity.characterId);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mem-verify]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const memoryId = btn.getAttribute('data-mem-verify');
        if (!memoryId) return;
        const res = await this.engine.pastLivesEngine.advanceMemoryDiscovery({
          actorPlayerId: playerId,
          character: char,
          memoryId,
          action: 'VERIFY_WITH_EVIDENCE',
          evidenceSummary: 'Đối chiếu trực tiếp hồ sơ Thư Viện & Chuông Bạc',
        });
        this.statusBanner = res.ok
          ? { tone: 'success', text: `Đã xác thực hoàn toàn ký ức "${res.data?.title}".` }
          : { tone: 'error', text: res.error || 'Chưa đủ điều kiện xác thực.' };
        await this.refreshView(char.identity.characterId);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mem-reject]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const memoryId = btn.getAttribute('data-mem-reject');
        if (!memoryId) return;
        const res = await this.engine.pastLivesEngine.advanceMemoryDiscovery({
          actorPlayerId: playerId,
          character: char,
          memoryId,
          action: 'PLAYER_RESPONSE',
          playerResponse: 'REJECTED',
        });
        this.statusBanner = res.ok
          ? { tone: 'info', text: 'Bạn đã chọn giữ khoảng cách với ký ức này — quyền tự chủ được giữ nguyên.' }
          : { tone: 'error', text: res.error || 'Thao tác thất bại.' };
        await this.refreshView(char.identity.characterId);
      });
    });

    // Reincarnation form
    this.root.querySelector('#pl-reincarnate-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const newName = (this.root.querySelector('#reinc-new-name') as HTMLInputElement).value;
      const model = (this.root.querySelector('#reinc-model') as HTMLSelectElement)
        .value as ContinuityModel;
      const trigger = (this.root.querySelector('#reinc-trigger') as HTMLSelectElement)
        .value as ReincarnationTriggerType;
      const notes = (this.root.querySelector('#reinc-notes') as HTMLTextAreaElement).value;
      const confirmed = (this.root.querySelector('#reinc-confirm-check') as HTMLInputElement).checked;

      const res = await this.engine.pastLivesEngine.confirmAndPerformReincarnation({
        actorPlayerId: playerId,
        previousCharacter: char,
        playerConfirmed: confirmed,
        triggerType: trigger,
        continuityModel: model,
        newCharacterFullName: newName,
        finalLifeNotes: notes,
      });
      if (!res.ok || !res.data) {
        this.statusBanner = { tone: 'error', text: res.error || 'Luân hồi không thành công.' };
        this.render();
        return;
      }
      this.statusBanner = {
        tone: 'success',
        text: `Đã hoàn tất luân hồi: nhân vật cũ "${res.data.archivedPreviousCharacter.identity.fullName}" được bảo toàn, nhân vật mới "${res.data.newCharacter.identity.fullName}" sẵn sàng bắt đầu!`,
      };
      await this.refreshView(res.data.newCharacter.identity.characterId);
    });

    // Legacies & Unfinished Business
    this.root.querySelectorAll<HTMLButtonElement>('[data-leg-accept]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const legacyId = btn.getAttribute('data-leg-accept');
        if (!legacyId) return;
        const res = await this.engine.pastLivesEngine.respondToLegacy({
          actorPlayerId: playerId,
          character: char,
          legacyId,
          decision: 'ACCEPT_INHERITANCE',
        });
        this.statusBanner = res.ok
          ? { tone: 'success', text: `Đã tiếp nhận di sản "${res.data?.title}".` }
          : { tone: 'error', text: res.error || 'Không thể tiếp nhận di sản.' };
        await this.refreshView(char.identity.characterId);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-leg-decline]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const legacyId = btn.getAttribute('data-leg-decline');
        if (!legacyId) return;
        const res = await this.engine.pastLivesEngine.respondToLegacy({
          actorPlayerId: playerId,
          character: char,
          legacyId,
          decision: 'DECLINE_LEGACY',
        });
        this.statusBanner = res.ok
          ? { tone: 'info', text: `Bạn đã từ chối di sản "${res.data?.title}" — hoàn toàn không bị ràng buộc.` }
          : { tone: 'error', text: res.error || 'Không thể cập nhật.' };
        await this.refreshView(char.identity.characterId);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-ub-resolve]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const itemId = btn.getAttribute('data-ub-resolve');
        if (!itemId) return;
        await this.engine.pastLivesEngine.updateUnfinishedBusiness({
          actorPlayerId: playerId,
          character: char,
          itemId,
          status: 'RESOLVED_BY_PLAYER',
        });
        await this.refreshView(char.identity.characterId);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-ub-decline]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const itemId = btn.getAttribute('data-ub-decline');
        if (!itemId) return;
        await this.engine.pastLivesEngine.updateUnfinishedBusiness({
          actorPlayerId: playerId,
          character: char,
          itemId,
          status: 'DECLINED_BY_PLAYER',
        });
        await this.refreshView(char.identity.characterId);
      });
    });

    // Bloodline add
    this.root.querySelector('#pl-add-bloodline-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const bldBtn = (e.currentTarget as HTMLFormElement).querySelector('[data-bld-id]');
      const bloodlineId = bldBtn?.getAttribute('data-bld-id');
      if (!bloodlineId) return;
      const fullName = (this.root.querySelector('#pl-bld-name') as HTMLInputElement).value;
      const kind = (this.root.querySelector('#pl-bld-kind') as HTMLSelectElement)
        .value as FamilyRelationKind;
      const note = (this.root.querySelector('#pl-bld-note') as HTMLInputElement).value;

      const res = await this.engine.pastLivesEngine.addBloodlineMember({
        actorPlayerId: playerId,
        character: char,
        bloodlineId,
        fullName,
        generationIndex: -2,
        eraId: 'era_modern_shadows',
        relationKind: kind,
        note,
      });
      this.statusBanner = res.ok
        ? { tone: 'success', text: `Đã bổ sung "${fullName}" vào gia phả.` }
        : { tone: 'error', text: res.error || 'Không thể thêm thành viên gia phả.' };
      await this.refreshView(char.identity.characterId);
    });

    // Backup & AI Insight
    this.root.querySelector('#pl-backup-btn')?.addEventListener('click', async () => {
      const res = await this.engine.pastLivesEngine.createBackupSnapshot({
        actorPlayerId: playerId,
        character: char,
        label: `Sao lưu thủ công (${new Date().toLocaleTimeString('vi-VN')})`,
      });
      this.statusBanner = res.ok
        ? { tone: 'success', text: `Đã tạo bản sao lưu (${res.data?.checksum}).` }
        : { tone: 'error', text: res.error || 'Sao lưu thất bại.' };
      await this.refreshView(char.identity.characterId);
    });

    this.root.querySelector('#pl-ai-summary-btn')?.addEventListener('click', async () => {
      const hasKey = this.engine.getSnapshot().hasSavedKey;
      const res = await this.engine.pastLivesEngine.generateOptionalPastLifeNarrativeInsight({
        actorPlayerId: playerId,
        character: char,
        allowAICall: hasKey,
      });
      if (res.ok && res.data) {
        this.aiInsight = res.data;
        this.render();
      }
    });
  }
}
