import { ChroniclesAssetManager } from '../chronicles1991/assetManager';
import {
  CANON_1991_LOCATIONS,
  CANON_1991_NPCS,
  CHRONICLES_1991_SPELLS,
  SORTING_QUESTIONS_1991,
} from '../chronicles1991/canon1991Catalog';
import type { NewStudent1991Input } from '../chronicles1991/chronicles1991Engine';
import type { WorldEngine } from '../engine/worldEngine';
import {
  MpChroniclesClient,
  type ServerChroniclesOverview,
} from '../multiplayer/mpChroniclesClient';
import {
  getHouseAccentColor,
  HallOfPastLivesStore,
  type HallPastLifeRecord,
} from '../pastLives/hallOfPastLivesStore';
import {
  HOUSE_LABELS_VI,
  type BloodStatusType,
  type ChroniclesSaveSlotSummary,
  type ChroniclesSaveState,
  type HogwartsHouseId,
  type HogwartsSubjectId,
} from '../types/chronicles1991';
import { HallOfPastLivesModal } from './hallOfPastLivesModal';

type SubTabId =
  | 'scene'
  | 'student'
  | 'relationships'
  | 'school'
  | 'map_quests'
  | 'canon_save';

const EXPRESSION_LABELS_VI: Record<string, string> = {
  Neutral: 'Bình thản',
  Happy: 'Vui vẻ',
  Sad: 'Trầm buồn',
  Angry: 'Tức giận',
  Surprised: 'Ngạc nhiên',
  Embarrassed: 'Lúng túng',
  Worried: 'Lo lắng',
  Suspicious: 'Cảnh giác',
  Confident: 'Tự tin',
};

const PHASE_LABELS_VI: Record<string, string> = {
  MAIN_MENU: 'Màn Hình Chính',
  CHARACTER_CREATION: 'Tạo Học Sinh 1991',
  HOGWARTS_LETTER: 'Nhận Thư Hogwarts',
  DIAGON_ALLEY: 'Chuẩn Bị Ở Hẻm Xéo',
  KINGS_CROSS: 'Nhà Ga King’s Cross 9¾',
  HOGWARTS_EXPRESS: 'Chuyến Tàu Hogwarts Express',
  SORTING_CEREMONY: 'Lễ Phân Loại Đại Sảnh',
  FIRST_YEAR_GAMEPLAY: 'Năm Học Thứ Nhất 1991–1992',
};

function esc(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class Chronicles1991View {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly assetManager = new ChroniclesAssetManager();
  private readonly mpChronicles: MpChroniclesClient;
  private readonly hallStore = new HallOfPastLivesStore();
  private readonly hallModal = new HallOfPastLivesModal();

  private screenMode: 'menu' | 'creator' | 'play' = 'menu';
  private activeSubTab: SubTabId = 'scene';
  private activeSave: ChroniclesSaveState | null = null;
  private saveSlots: ChroniclesSaveSlotSummary[] = [];
  private serverOverview: ServerChroniclesOverview | null = null;
  private allowAINarrative = false;
  private isBusy = false;
  private feedbackBanner: { tone: 'info' | 'success' | 'error'; text: string } | null = null;

  // Trạng thái câu hỏi & diễn biến Lễ Phân Loại (Prompt 17: không cho người chơi tự bấm chọn Nhà)
  private sortingDraftAnswers: Record<string, string> = {};
  private sortingAllowAI = false;
  private sortingRevealBeat: 1 | 2 | 3 = 1;
  private justSortedSave: ChroniclesSaveState | null = null;

  constructor(root: HTMLElement, engine: WorldEngine) {
    this.root = root;
    this.engine = engine;
    this.mpChronicles = new MpChroniclesClient(engine.multiplayerClient);
  }

  async refreshView(): Promise<void> {
    const playerId = this.engine.dataManager.getActivePlayerId();
    this.saveSlots = await this.engine.chronicles1991Engine.listSaveSlots(playerId);
    if (!this.activeSave && this.saveSlots.length > 0) {
      const validSlot = this.saveSlots.find((s) => s.checksumValid);
      if (validSlot && this.screenMode === 'play') {
        const res = await this.engine.chronicles1991Engine.loadGame(playerId, validSlot.saveId);
        if (res.ok && res.data) {
          this.activeSave = res.data;
        }
      }
    }
    this.render();
  }

  private setFeedback(tone: 'info' | 'success' | 'error', text: string): void {
    this.feedbackBanner = { tone, text };
  }

  render(): void {
    if (this.screenMode === 'creator') {
      this.renderCreatorScreen();
      return;
    }
    if (this.screenMode === 'play' && this.activeSave) {
      this.renderGameplayShell(this.activeSave);
      return;
    }
    this.renderMainMenu();
  }

  private renderBannerHtml(): string {
    if (!this.feedbackBanner) return '';
    return `
      <div class="lore-banner is-${this.feedbackBanner.tone}" role="status" aria-live="polite" style="margin-bottom: 12px;">
        ${esc(this.feedbackBanner.text)}
      </div>
    `;
  }

  private renderMainMenu(): void {
    const latestValid = this.saveSlots.find((s) => s.checksumValid) ?? null;
    const menuBg = this.assetManager.resolveLocationScene('loc_acad_great_hall');

    this.root.innerHTML = `
      <section class="c1991-shell" aria-labelledby="c1991-menu-title">
        <div class="grimoire-card">
          <div class="card-inner">
            ${this.renderBannerHtml()}
            <div class="c1991-hero-stage" style="background: ${esc(menuBg.fallbackGradient)};">
              <img
                src="${esc(menuBg.url)}"
                alt="${esc(menuBg.title)}"
                class="c1991-hero-img"
                onerror="this.style.display='none'"
              />
              <div class="c1991-hero-scrim"></div>
              <div class="c1991-hero-content">
                <div class="c1991-meta-line">
                  <span>Niên Khóa 1991–1992</span>
                  <span>·</span>
                  <span>Dynamic Canon Engine</span>
                  <span>·</span>
                  <span>Phiên Bản Chơi Hoàn Chỉnh</span>
                </div>
                <h1 class="panel-heading" id="c1991-menu-title" style="margin: 6px 0 4px;">
                  WIZARDING LEGACY — HOGWARTS CHRONICLES 1991
                </h1>
                <p style="color: var(--text-secondary); font-size: 0.9rem; max-width: 720px; margin-bottom: 14px;">
                  Bước vào năm học 1991 với tư cách một học sinh Năm Nhất độc lập bên cạnh dàn nhân vật nguyên tác đúng độ tuổi. Tự tạo hồ sơ, trải qua Lễ Phân Loại, theo học 8 môn phép thuật, tự do hành động bằng văn bản và quyết định giữ nguyên hay làm chệch dòng lịch sử Canon.
                </p>
                <div class="c1991-action-strip">
                  ${
                    latestValid
                      ? `<button type="button" id="c1991-btn-continue" class="btn btn-primary btn-sm">
                           Tiếp Tục: ${esc(latestValid.characterName)} (${esc(PHASE_LABELS_VI[latestValid.phase] ?? latestValid.phase)})
                         </button>`
                      : ''
                  }
                  <button type="button" id="c1991-btn-new-student" class="btn ${latestValid ? 'btn-ghost' : 'btn-primary'} btn-sm">
                    Khởi Tạo Học Sinh 1991 Mới
                  </button>
                  <button type="button" id="c1991-btn-hall-past-lives" class="btn btn-ghost btn-sm">
                    Sổ Tiền Kiếp (${this.hallStore.count()})
                  </button>
                  <button type="button" id="c1991-btn-sync-overview" class="btn btn-ghost btn-sm">
                    Kiểm Tra Dòng Lịch Sử Server
                  </button>
                </div>
              </div>
            </div>

            <div class="c1991-slots-section">
              <h2 class="panel-heading" style="font-size: 1.05rem; margin-bottom: 8px;">
                Danh Sách Bản Lưu Cục Bộ (${this.saveSlots.length})
              </h2>
              ${
                this.saveSlots.length === 0
                  ? `<p class="field-hint">Chưa có bản lưu Hogwarts 1991 nào. Hãy chọn “Khởi Tạo Học Sinh 1991 Mới” để bắt đầu hành trình ngày 31/08/1991.</p>`
                  : `<div class="c1991-slots-grid">
                      ${this.saveSlots
                        .map((slot) => {
                          const houseName = slot.houseId
                            ? HOUSE_LABELS_VI[slot.houseId]?.name ?? slot.houseId
                            : 'Chưa Phân Loại';
                          return `
                            <article class="c1991-slot-card">
                              <div class="lore-record-head">
                                <strong>${esc(slot.slotName)}</strong>
                                <span class="c1991-checksum ${slot.checksumValid ? 'is-ok' : 'is-bad'}">
                                  ${slot.checksumValid ? 'Checksum Hợp Lệ' : 'Hỏng Checksum'}
                                </span>
                              </div>
                              <div class="c1991-meta-line" style="margin: 6px 0 10px;">
                                <span>${esc(slot.characterName)}</span>
                                <span>·</span>
                                <span>${esc(houseName)}</span>
                                <span>·</span>
                                <span>${esc(PHASE_LABELS_VI[slot.phase] ?? slot.phase)}</span>
                                <span>·</span>
                                <span>Divergence Cấp ${slot.divergenceLevel}</span>
                                <span>·</span>
                                <span>${slot.isAutoSave ? 'Auto-Save' : 'Manual Save'}</span>
                              </div>
                              <div class="c1991-meta-line" style="margin-bottom: 10px;">
                                <span>${esc(slot.worldDateLabel)}</span>
                              </div>
                              <div class="c1991-action-strip">
                                <button
                                  type="button"
                                  class="btn btn-primary btn-sm c1991-load-slot-btn"
                                  data-save-id="${esc(slot.saveId)}"
                                  ${slot.checksumValid ? '' : 'disabled'}
                                >
                                  Nạp Hành Trình
                                </button>
                                <button
                                  type="button"
                                  class="btn btn-ghost btn-sm c1991-delete-slot-btn"
                                  data-save-id="${esc(slot.saveId)}"
                                >
                                  Xóa
                                </button>
                              </div>
                            </article>
                          `;
                        })
                        .join('')}
                    </div>`
              }
            </div>
          </div>
        </div>
      </section>
    `;

    this.root.querySelector('#c1991-btn-continue')?.addEventListener('click', () => {
      if (latestValid) void this.handleLoadSave(latestValid.saveId);
    });
    this.root.querySelector('#c1991-btn-new-student')?.addEventListener('click', () => {
      this.feedbackBanner = null;
      this.screenMode = 'creator';
      this.render();
    });
    this.root.querySelector('#c1991-btn-hall-past-lives')?.addEventListener('click', () => {
      this.hallModal.openHall({
        store: this.hallStore,
        onChanged: () => this.render(),
      });
    });
    this.root.querySelector('#c1991-btn-sync-overview')?.addEventListener('click', () => {
      void this.handleFetchServerOverview(true);
    });
    this.root.querySelectorAll<HTMLButtonElement>('.c1991-load-slot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.saveId;
        if (sid) void this.handleLoadSave(sid);
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('.c1991-delete-slot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.saveId;
        if (sid) void this.handleDeleteSave(sid);
      });
    });
  }

  private renderCreatorScreen(): void {
    const previewSvg = this.assetManager.resolveStudentPortrait({
      skinTone: 'warm_ivory',
      hairColor: 'obsidian',
      hairStyle: 'short_layered',
      eyeColor: 'deep_espresso',
      houseId: null,
      expression: 'Confident',
    });

    this.root.innerHTML = `
      <section class="c1991-shell" aria-labelledby="c1991-creator-title">
        <div class="grimoire-card">
          <div class="card-inner">
            ${this.renderBannerHtml()}
            <div class="lore-topbar" style="margin-bottom: 14px;">
              <div>
                <h1 class="panel-heading" id="c1991-creator-title" style="margin-bottom: 2px;">
                  Hồ Sơ Tân Sinh Viên Hogwarts 1991
                </h1>
                <p class="panel-subtitle" style="margin-bottom: 0;">
                  Nhân vật hoàn toàn độc lập, không thay thế Harry/Ron/Hermione. Tính cách là khuynh hướng tham chiếu — bạn luôn tự do hành động trái với chỉ số bất cứ lúc nào.
                </p>
              </div>
              <button type="button" id="c1991-creator-back" class="btn btn-ghost btn-sm">
                Quay Lại Màn Hình Chính
              </button>
            </div>

            <form id="c1991-create-form" class="c1991-creator-grid">
              <div class="c1991-form-col">
                <h2 class="c1991-section-title">1. Danh Tính &amp; Ngoại Hình</h2>
                <div class="c1991-preview-row">
                  <div class="c1991-portrait-frame">${previewSvg}</div>
                  <div class="c1991-two-col-inputs">
                    <label class="c1991-field">
                      <span>Tên (First Name) *</span>
                      <input type="text" name="firstName" class="creator-input" required value="Minh" placeholder="Ví dụ: Minh" />
                    </label>
                    <label class="c1991-field">
                      <span>Họ (Last Name) *</span>
                      <input type="text" name="lastName" class="creator-input" required value="Nhật" placeholder="Ví dụ: Nhật" />
                    </label>
                    <label class="c1991-field">
                      <span>Giới tính</span>
                      <select name="gender" class="creator-input">
                        <option value="Nam">Nam</option>
                        <option value="Nữ">Nữ</option>
                        <option value="Khác">Phi nhị nguyên / Khác</option>
                      </select>
                    </label>
                    <label class="c1991-field">
                      <span>Đại từ xưng hô</span>
                      <input type="text" name="pronouns" class="creator-input" value="Tôi / Cậu" />
                    </label>
                  </div>
                </div>

                <div class="c1991-two-col-inputs">
                  <label class="c1991-field">
                    <span>Ngày sinh (1979–1980)</span>
                    <input type="date" name="birthDate" class="creator-input" value="1980-05-14" />
                  </label>
                  <label class="c1991-field">
                    <span>Tông da</span>
                    <select name="skinTone" class="creator-input">
                      <option value="warm_ivory">Ngà ấm</option>
                      <option value="fair_porcelain">Sứ sáng</option>
                      <option value="golden_amber">Mật ong</option>
                      <option value="rich_umber">Nâu trầm</option>
                    </select>
                  </label>
                  <label class="c1991-field">
                    <span>Màu tóc</span>
                    <select name="hairColor" class="creator-input">
                      <option value="obsidian">Đen huyền</option>
                      <option value="chestnut">Nâu hạt dẻ</option>
                      <option value="auburn">Đỏ đồng</option>
                      <option value="silver_ash">Bạc tro</option>
                      <option value="platinum">Vàng bạch kim</option>
                    </select>
                  </label>
                  <label class="c1991-field">
                    <span>Kiểu tóc</span>
                    <select name="hairStyle" class="creator-input">
                      <option value="short_layered">Tỉa lớp gọn</option>
                      <option value="long_wavy">Dài gợn sóng</option>
                      <option value="twin_braids">Tết gọn gàng</option>
                    </select>
                  </label>
                  <label class="c1991-field">
                    <span>Màu mắt</span>
                    <select name="eyeColor" class="creator-input">
                      <option value="deep_espresso">Nâu cà phê</option>
                      <option value="emerald">Xanh lục bảo</option>
                      <option value="storm_grey">Xám bão</option>
                      <option value="amber_gold">Hổ phách</option>
                    </select>
                  </label>
                  <label class="c1991-field">
                    <span>Dấu hiệu đặc biệt</span>
                    <select name="distinguishingMark" class="creator-input">
                      <option value="none">Không có dấu hiệu nổi bật</option>
                      <option value="glasses">Đeo kính gọng mảnh</option>
                      <option value="freckles">Tàn nhang nhẹ</option>
                    </select>
                  </label>
                </div>

                <h2 class="c1991-section-title" style="margin-top: 14px;">2. Xuất Thân &amp; Bí Mật Cá Nhân</h2>
                <div class="c1991-two-col-inputs">
                  <label class="c1991-field">
                    <span>Dòng máu &amp; Môi trường lớn lên</span>
                    <select name="bloodStatus" class="creator-input">
                      <option value="half_blood">Bán Huyết (Half-blood)</option>
                      <option value="muggle_born">Gốc Muggle (Muggle-born)</option>
                      <option value="pure_blood">Thuần Huyết (Pure-blood)</option>
                    </select>
                  </label>
                  <label class="c1991-field">
                    <span>Hoàn cảnh kinh tế</span>
                    <select name="economicBackground" class="creator-input">
                      <option value="comfortable">Khá giả ổn định</option>
                      <option value="modest">Bình dị giản đơn</option>
                      <option value="wealthy">Sung túc gia thế</option>
                      <option value="struggling">Chật vật tự lập</option>
                    </select>
                  </label>
                </div>

                <label class="c1991-field">
                  <span>Người giám hộ / Quan hệ gia đình</span>
                  <input type="text" name="guardianName" class="creator-input" value="Bà ngoại Evelyn" />
                </label>
                <label class="c1991-field">
                  <span>Bí mật riêng của bản thân (NPC không tự biết)</span>
                  <input type="text" name="personalSecret" class="creator-input" value="Luôn nghe tiếng ngân khẽ mỗi khi lại gần cổ vật khắc cổ ngữ." />
                </label>
                <label class="c1991-field">
                  <span>Bí mật gia đình</span>
                  <input type="text" name="familySecret" class="creator-input" value="Trong rương cũ ở nhà có một bức thư sáp không đề tên từ năm 1978." />
                </label>
                <label class="c1991-field">
                  <span>Quá khứ trước mùa hè 1991</span>
                  <textarea name="pastBackground" rows="2" class="creator-input">Lớn lên tại một thị trấn ven Luân Đôn, quen tự đọc sách và quan sát thế giới xung quanh.</textarea>
                </label>
              </div>

              <div class="c1991-form-col">
                <h2 class="c1991-section-title">3. 10 Trục Tính Cách Khởi Đầu (0–100)</h2>
                <p class="field-hint" style="margin-bottom: 10px;">
                  Định hướng cho phản ứng tự nhiên và phân tích của Chiếc Mũ Phân Loại; người chơi luôn giữ toàn quyền hành động ngược lại bất kỳ lúc nào.
                </p>
                <div class="c1991-axes-list">
                  ${[
                    ['courage', 'Can đảm', 58],
                    ['ambition', 'Tham vọng', 52],
                    ['curiosity', 'Tò mò', 72],
                    ['loyalty', 'Trung thành', 64],
                    ['empathy', 'Đồng cảm', 62],
                    ['caution', 'Thận trọng', 56],
                    ['confidence', 'Tự tin', 54],
                    ['patience', 'Kiên nhẫn', 60],
                    ['selfishness', 'Ích kỷ', 22],
                    ['emotionalControl', 'Kiểm soát cảm xúc', 58],
                  ]
                    .map(
                      ([key, label, def]) => `
                      <label class="c1991-axis-row">
                        <span class="c1991-axis-label">${esc(label)}</span>
                        <input
                          type="range"
                          name="axis_${esc(key)}"
                          min="0"
                          max="100"
                          value="${def}"
                          class="c1991-range"
                        />
                        <strong class="c1991-axis-val tabular-nums">${def}</strong>
                      </label>
                    `
                    )
                    .join('')}
                </div>

                <div class="c1991-two-col-inputs" style="margin-top: 12px;">
                  <label class="c1991-field">
                    <span>Sở thích</span>
                    <input type="text" name="hobbies" class="creator-input" value="Nghiên cứu sao đêm, giải đố cổ ngữ" />
                  </label>
                  <label class="c1991-field">
                    <span>Tên ô lưu (Save Slot)</span>
                    <input type="text" name="slotName" class="creator-input" value="Niên khóa 1991 — Lượt chơi 1" />
                  </label>
                </div>

                <div class="c1991-action-strip" style="margin-top: 16px;">
                  <button type="submit" class="btn btn-primary" ${this.isBusy ? 'disabled' : ''}>
                    Xác Nhận Hồ Sơ &amp; Nhận Thư Hogwarts 1991
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </section>
    `;

    this.root.querySelectorAll<HTMLInputElement>('.c1991-range').forEach((input) => {
      input.addEventListener('input', () => {
        const valEl = input.parentElement?.querySelector('.c1991-axis-val');
        if (valEl) valEl.textContent = input.value;
      });
    });

    this.root.querySelector('#c1991-creator-back')?.addEventListener('click', () => {
      this.screenMode = 'menu';
      this.render();
    });

    this.root.querySelector('#c1991-create-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      const fd = new FormData(form);
      const input: NewStudent1991Input = {
        firstName: String(fd.get('firstName') || ''),
        lastName: String(fd.get('lastName') || ''),
        gender: String(fd.get('gender') || 'Khác'),
        pronouns: String(fd.get('pronouns') || 'Tôi / Cậu'),
        birthDate: String(fd.get('birthDate') || '1980-05-14'),
        skinTone: String(fd.get('skinTone') || 'warm_ivory'),
        hairColor: String(fd.get('hairColor') || 'obsidian'),
        hairStyle: String(fd.get('hairStyle') || 'short_layered'),
        eyeColor: String(fd.get('eyeColor') || 'deep_espresso'),
        heightCategory: 'average',
        distinguishingMark: String(fd.get('distinguishingMark') || 'none'),
        outfitStyle: 'academy_robe',
        hobbies: String(fd.get('hobbies') || ''),
        strengths: 'Quan sát tinh tế và giữ bình tĩnh',
        weaknesses: 'Thận trọng trước người lạ',
        bloodStatus: (String(fd.get('bloodStatus') || 'half_blood') as BloodStatusType),
        wizardingTraditionNote: '',
        familySecret: String(fd.get('familySecret') || ''),
        economicBackground: (String(fd.get('economicBackground') || 'comfortable') as NewStudent1991Input['economicBackground']),
        familyRelationsNote: 'Tôn trọng lựa chọn độc lập của con.',
        guardianName: String(fd.get('guardianName') || 'Người giám hộ'),
        pastBackground: String(fd.get('pastBackground') || ''),
        personalSecret: String(fd.get('personalSecret') || ''),
        slotName: String(fd.get('slotName') || ''),
        personalityAxes: {
          courage: Number(fd.get('axis_courage') ?? 55),
          ambition: Number(fd.get('axis_ambition') ?? 50),
          curiosity: Number(fd.get('axis_curiosity') ?? 65),
          loyalty: Number(fd.get('axis_loyalty') ?? 60),
          empathy: Number(fd.get('axis_empathy') ?? 60),
          caution: Number(fd.get('axis_caution') ?? 55),
          confidence: Number(fd.get('axis_confidence') ?? 52),
          patience: Number(fd.get('axis_patience') ?? 58),
          selfishness: Number(fd.get('axis_selfishness') ?? 25),
          emotionalControl: Number(fd.get('axis_emotionalControl') ?? 55),
        },
      };
      void this.handleCreateStudent(input);
    });
  }

  private renderGameplayShell(save: ChroniclesSaveState): void {
    const loc = this.engine.chronicles1991Engine.getLocationDef(save.currentLocationId);
    const houseMeta = save.student.houseId ? HOUSE_LABELS_VI[save.student.houseId] : null;
    const timelineLabel =
      save.activeTimelineId === 'tl_root_canon_1991'
        ? 'Dòng Lịch Sử Gốc 1991'
        : `Nhánh Lịch Sử Thay Thế (${save.activeTimelineId})`;

    const lifeEnded =
      save.lifeStatus === 'ENDED_DEATH' ||
      save.lifeStatus === 'ENDED_COMPLETED' ||
      (typeof save.hp === 'number' && save.hp <= 0);
    const currentHp = typeof save.hp === 'number' ? save.hp : 100;
    const maxHp = typeof save.maxHp === 'number' ? save.maxHp : 100;

    this.root.innerHTML = `
      <section class="c1991-shell" aria-label="Hogwarts 1991 Chronicles">
        <div class="grimoire-card">
          <div class="card-inner">
            <header class="c1991-hud-topbar">
              <div>
                <div class="c1991-hud-title">
                  ${esc(save.student.fullName)}
                  <span class="c1991-house-tag">
                    ${houseMeta ? `Nhà ${esc(houseMeta.name)}` : 'Chưa Phân Loại'}
                  </span>
                </div>
                <div class="c1991-meta-line">
                  <span class="tabular-nums" style="color: ${currentHp <= 25 ? 'var(--err-accent)' : 'var(--gold-bright)'}; font-weight: 600;">
                    Sinh lực: ${currentHp}/${maxHp} HP
                  </span>
                  <span>·</span>
                  <span>${esc(this.engine.chronicles1991Engine.formatWorldClock(save.worldClock))}</span>
                  <span>·</span>
                  <span>${esc(loc?.name ?? save.currentLocationId)}</span>
                  <span>·</span>
                  <span>${esc(PHASE_LABELS_VI[save.phase] ?? save.phase)}</span>
                  <span>·</span>
                  <span>${esc(timelineLabel)} (Divergence Cấp ${save.highestDivergenceLevel})</span>
                </div>
              </div>
              <div class="c1991-action-strip">
                <button type="button" id="c1991-hud-hall-btn" class="btn btn-ghost btn-sm">
                  Sổ Tiền Kiếp (${this.hallStore.count()})
                </button>
                <button type="button" id="c1991-quick-save" class="btn btn-primary btn-sm" ${this.isBusy ? 'disabled' : ''}>
                  Lưu Thủ Công
                </button>
                <button type="button" id="c1991-back-menu" class="btn btn-ghost btn-sm">
                  Menu / Đổi Slot
                </button>
              </div>
            </header>

            <nav class="c1991-subtabs" role="tablist" aria-label="Bảng điều khiển Hogwarts 1991">
              ${(
                [
                  ['scene', 'Bối Cảnh & Hội Thoại'],
                  ['student', 'Học Sinh & Đũa Phép'],
                  ['relationships', 'Quan Hệ 1991'],
                  ['school', 'Học Tập & Phép Thuật'],
                  ['map_quests', 'Bản Đồ & Nhiệm Vụ'],
                  ['canon_save', 'Dynamic Canon & Lưu Trữ'],
                ] as Array<[SubTabId, string]>
              )
                .map(
                  ([id, label]) => `
                <button
                  type="button"
                  class="btn btn-sm ${this.activeSubTab === id ? 'btn-primary' : 'btn-ghost'} c1991-subtab-btn"
                  data-subtab="${id}"
                  role="tab"
                  aria-selected="${this.activeSubTab === id ? 'true' : 'false'}"
                >
                  ${esc(label)}
                </button>
              `
                )
                .join('')}
            </nav>

            ${
              lifeEnded
                ? `<div class="hall-ended-banner" role="alert">
                     <div>
                       <strong>Khép Lại Một Kiếp Phù Thủy</strong>
                       <p class="field-hint" style="margin: 4px 0 0;">
                         ${esc(save.lifeEndReason || 'Kiếp sống này đã kết thúc và được ghi danh vào Sổ Lưu Niệm Tiền Kiếp.')}
                       </p>
                     </div>
                     <div class="c1991-action-strip">
                       <button type="button" id="c1991-open-ended-summary-btn" class="btn btn-ghost btn-sm">
                         Xem Tóm Tắt Kiếp Vừa Qua
                       </button>
                       <button type="button" id="c1991-start-new-life-btn" class="btn btn-primary btn-sm">
                         Khởi Đầu Kiếp Mới
                       </button>
                     </div>
                   </div>`
                : ''
            }

            ${this.renderBannerHtml()}

            <div class="c1991-stage-body">
              ${this.renderSubTabBody(save)}
            </div>
          </div>
        </div>
      </section>
    `;

    this.bindGameplayEvents(save);
  }

  private renderSubTabBody(save: ChroniclesSaveState): string {
    if (this.activeSubTab === 'scene') {
      if (this.justSortedSave && this.justSortedSave.sortingResult) {
        return this.renderSortingRevealPanel(this.justSortedSave);
      }
      if (save.phase === 'SORTING_CEREMONY' && !save.student.houseConfirmedBySorting) {
        return this.renderSortingCeremonyPanel(save);
      }
      return this.renderVisualNovelScenePanel(save);
    }
    if (this.activeSubTab === 'student') return this.renderStudentPanel(save);
    if (this.activeSubTab === 'relationships') return this.renderRelationshipsPanel(save);
    if (this.activeSubTab === 'school') return this.renderSchoolPanel(save);
    if (this.activeSubTab === 'map_quests') return this.renderMapQuestsPanel(save);
    return this.renderCanonAndSavePanel(save);
  }

  private renderVisualNovelScenePanel(save: ChroniclesSaveState): string {
    const loc = this.engine.chronicles1991Engine.getLocationDef(save.currentLocationId);
    const sceneAsset = this.assetManager.resolveLocationScene(save.currentLocationId, save.worldClock);
    const presentNpcs = this.engine.chronicles1991Engine.getNpcsAtLocation(save, save.currentLocationId);
    const activeNpc =
      (save.activeNpcId ? presentNpcs.find((n) => n.npcId === save.activeNpcId) : null) ??
      presentNpcs[0] ??
      null;

    const studentPortrait = this.assetManager.resolveStudentPortrait({
      skinTone: save.student.skinTone,
      hairColor: save.student.hairColor,
      hairStyle: save.student.hairStyle,
      eyeColor: save.student.eyeColor,
      houseId: save.student.houseId,
      expression: 'Neutral',
    });

    const npcPortrait = activeNpc
      ? this.assetManager.resolveNpcPortrait(activeNpc.npcId, activeNpc.runtime.emotionalState)
      : null;

    const choices = this.engine.chronicles1991Engine.getContextualChoices(save);
    const recentLog = save.dialogueLog.slice(-14).reverse();

    return `
      <div class="c1991-vn-layout">
        <div class="c1991-vn-main">
          <div class="c1991-scene-viewport" style="background: ${esc(sceneAsset.fallbackGradient)};">
            <img
              src="${esc(sceneAsset.url)}"
              alt="${esc(sceneAsset.title)}"
              class="c1991-scene-img"
              onerror="this.style.display='none'"
            />
            <div class="c1991-scene-tint" data-time="${esc(sceneAsset.timeLighting)}"></div>
            <div class="c1991-scene-scrim"></div>

            <div class="c1991-scene-hud-overlay">
              <div class="c1991-scene-badge">
                <strong>${esc(loc?.name ?? save.currentLocationId)}</strong>
                <span> · ${esc(sceneAsset.timeLighting)} · ${esc(save.worldClock.weather)}</span>
              </div>
              <div class="c1991-scene-portraits">
                ${
                  activeNpc && npcPortrait
                    ? `<div class="c1991-stage-npc">
                         <div class="c1991-portrait-box">${npcPortrait}</div>
                         <div class="c1991-portrait-caption">
                           <strong>${esc(activeNpc.fullName)}</strong>
                           <span>${esc(EXPRESSION_LABELS_VI[activeNpc.runtime.emotionalState] ?? activeNpc.runtime.emotionalState)}</span>
                         </div>
                       </div>`
                    : ''
                }
                <div class="c1991-stage-player">
                  <div class="c1991-portrait-box is-mini">${studentPortrait}</div>
                  <div class="c1991-portrait-caption">${esc(save.student.firstName)}</div>
                </div>
              </div>
            </div>
          </div>

          <div class="c1991-dialogue-box">
            <div class="c1991-dialogue-log">
              ${recentLog
                .map(
                  (turn) => `
                <article class="npc-chat-bubble is-${turn.speakerKind === 'PLAYER' ? 'player' : turn.speakerKind === 'NPC' ? 'npc' : 'system'}">
                  <div class="npc-chat-author">
                    ${esc(turn.speakerName)}
                    <span> · ${esc(turn.worldTimeLabel)}${turn.usedAI ? ' · AI Narrator' : ''}</span>
                  </div>
                  <div>${esc(turn.text)}</div>
                </article>
              `
                )
                .join('')}
            </div>

            <form id="c1991-free-action-form" class="c1991-free-form">
              <div class="c1991-free-head">
                <label for="c1991-free-input" style="font-weight: 600; color: var(--gold-bright);">
                  Hành Động &amp; Lời Nói Tự Do
                </label>
                <label class="c1991-ai-toggle">
                  <input type="checkbox" id="c1991-ai-checkbox" ${this.allowAINarrative ? 'checked' : ''} />
                  <span>Dùng AI Narrator tùy chọn (tự động fallback nếu chưa có key)</span>
                </label>
              </div>
              <div class="npc-chat-form">
                <input
                  id="c1991-free-input"
                  type="text"
                  maxlength="300"
                  class="creator-input"
                  placeholder="Ví dụ: Tôi bước tới hỏi Hermione về bùa Wingardium Leviosa, hoặc lặng lẽ quan sát phòng..."
                  ${this.isBusy ? 'disabled' : ''}
                />
                <button type="submit" class="btn btn-primary btn-sm" ${this.isBusy ? 'disabled' : ''}>
                  Thực Hiện
                </button>
              </div>
              <p class="field-hint" style="margin-top: 6px;">
                Hệ thống kiểm tra chặt ranh giới vị trí, thời gian, khu vực đang khóa và cấp phép thuật Năm Nhất.
              </p>
            </form>
          </div>
        </div>

        <aside class="c1991-vn-sidebar">
          <div class="c1991-side-card">
            <h2 class="c1991-section-title">Lựa Chọn Tình Huống (${choices.length})</h2>
            <div class="story-choices-list">
              ${choices
                .map(
                  (c) => `
                <button
                  type="button"
                  class="story-choice-btn c1991-choice-btn"
                  data-choice-id="${esc(c.choiceId)}"
                  ${this.isBusy ? 'disabled' : ''}
                >
                  <div class="story-choice-top">
                    <strong>${esc(c.label)}</strong>
                  </div>
                  <div class="field-hint" style="margin-top: 4px;">${esc(c.hint)}</div>
                </button>
              `
                )
                .join('')}
            </div>
          </div>

          <div class="c1991-side-card">
            <h2 class="c1991-section-title">Nhân Vật Có Mặt Tại Đây (${presentNpcs.length})</h2>
            ${
              presentNpcs.length === 0
                ? `<p class="field-hint">Hiện không có nhân vật chủ chốt nào ở khu vực này vào giờ này.</p>`
                : `<div class="c1991-npc-mini-list">
                    ${presentNpcs
                      .map(
                        (npc) => `
                      <div class="c1991-npc-mini-item">
                        <div>
                          <strong>${esc(npc.fullName)}</strong>
                          <span class="field-hint"> (${npc.ageInSept1991} tuổi · ${esc(npc.roleTitle)})</span>
                          <div class="field-hint">Đang: ${esc(npc.runtime.currentActivity)}</div>
                        </div>
                      </div>
                    `
                      )
                      .join('')}
                  </div>`
            }
          </div>
        </aside>
      </div>
    `;
  }

  private renderSortingCeremonyPanel(_save: ChroniclesSaveState): string {
    const hatBanner = this.assetManager.resolveLocationScene('sorting_ceremony');
    const answeredCount = Object.keys(this.sortingDraftAnswers).length;
    const allAnswered = answeredCount === SORTING_QUESTIONS_1991.length;
    const pastLivesCount = this.hallStore.count();

    return `
      <div class="c1991-sorting-wrap">
        <div class="c1991-hero-stage" style="min-height: 220px; background: ${esc(hatBanner.fallbackGradient)}; margin-bottom: 14px;">
          <img src="${esc(hatBanner.url)}" alt="${esc(hatBanner.title)}" class="c1991-hero-img" onerror="this.style.display='none'" />
          <div class="c1991-hero-scrim"></div>
          <div class="c1991-hero-content">
            <div class="c1991-meta-line">
              <span>Tối 01/09/1991 · Đại Sảnh Đường Hogwarts</span>
              <span>·</span>
              <span>Phân tích tâm lý đa tầng (${answeredCount}/${SORTING_QUESTIONS_1991.length})</span>
            </div>
            <h2 class="panel-heading" style="margin: 6px 0;">
              Nghi Lễ Chiếc Mũ Phân Loại Chuyên Sâu
            </h2>
            <p style="color: var(--text-secondary); font-size: 0.9rem;">
              Chiếc Mũ Phân Loại sẽ dò xét động cơ thật, cách bạn đánh đổi trước áp lực và lựa chọn bản lề cuối chuỗi. Người chơi không tự chọn Nhà; sau khi xác nhận, kết quả Nhà sẽ khóa bất biến.
            </p>
            ${
              pastLivesCount > 0
                ? `<p class="field-hint" style="margin-top: 6px; color: var(--gold-bright);">
                     Dư âm Sổ Tiền Kiếp ghi nhận ${pastLivesCount} dấu ấn quá khứ — Chiếc Mũ chỉ cảm nhận bối cảnh tinh tế, tuyệt đối không áp đặt Nhà cũ lên kiếp mới.
                   </p>`
                : ''
            }
          </div>
        </div>

        <div class="c1991-sorting-questions">
          ${SORTING_QUESTIONS_1991.map(
            (q, idx) => `
            <article class="c1991-slot-card ${q.isPivotal ? 'is-pivotal-dilemma' : ''}">
              <div class="c1991-meta-line" style="margin-bottom: 4px;">
                <strong>Tình huống ${idx + 1}/${SORTING_QUESTIONS_1991.length}</strong>
                <span>·</span>
                <span>${esc(q.dimension)}${q.isPivotal ? ' · Bản lề trọng số cao' : ''}</span>
              </div>
              <p style="font-weight: 600; margin-bottom: 10px;">${esc(q.prompt)}</p>
              <div class="story-choices-list">
                ${q.options
                  .map((opt) => {
                    const checked = this.sortingDraftAnswers[q.questionId] === opt.optionId;
                    return `
                    <button
                      type="button"
                      class="story-choice-btn c1991-sort-opt ${checked ? 'is-selected' : ''}"
                      data-q-id="${esc(q.questionId)}"
                      data-opt-id="${esc(opt.optionId)}"
                    >
                      ${checked ? '[Đã chọn] ' : ''}${esc(opt.label)}
                    </button>
                  `;
                  })
                  .join('')}
              </div>
            </article>
          `
          ).join('')}
        </div>

        <div class="c1991-slot-card" style="margin-top: 14px;">
          <label class="c1991-ai-toggle" style="margin-bottom: 10px;">
            <input type="checkbox" id="c1991-sorting-ai-cb" ${this.sortingAllowAI ? 'checked' : ''} />
            <span>Trau chuốt văn phong 3 nhịp độc thoại Chiếc Mũ bằng Gemini AI (tùy chọn — chấm điểm &amp; chốt Nhà vẫn chạy 100% cục bộ, tự động fallback nếu tắt/lỗi AI)</span>
          </label>
          <div class="c1991-action-strip">
            <button
              type="button"
              id="c1991-confirm-sorting-btn"
              class="btn btn-primary"
              ${allAnswered && !this.isBusy ? '' : 'disabled'}
            >
              ${
                this.isBusy
                  ? 'Chiếc Mũ Đang Lắng Nghe...'
                  : `Đội Chiếc Mũ Phân Loại (${answeredCount}/${SORTING_QUESTIONS_1991.length})`
              }
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private renderSortingRevealPanel(save: ChroniclesSaveState): string {
    const sr = save.sortingResult;
    if (!sr) return '';
    const assignedMeta = HOUSE_LABELS_VI[sr.assignedHouse];
    const assignedColor = getHouseAccentColor(assignedMeta.name);
    const secondaryMeta = sr.secondaryHouse ? HOUSE_LABELS_VI[sr.secondaryHouse] : null;
    const beats = sr.monologueBeats;

    return `
      <div class="c1991-sorting-wrap">
        <div class="c1991-slot-card">
          <div class="c1991-meta-line" style="margin-bottom: 8px;">
            <strong>Lễ Phân Loại Đại Sảnh Đường</strong>
            <span>·</span>
            <span>Nhịp ${this.sortingRevealBeat}/3</span>
            <span>·</span>
            <span>${beats.polishedByAI ? 'Độc thoại có trau chuốt AI (Nhà khóa cục bộ)' : 'Độc thoại bản địa hoàn chỉnh'}</span>
          </div>

          <div class="sorting-beats-stack">
            <article class="sorting-beat-card">
              <div class="sorting-beat-label">Nhịp 1 — Lắng Nghe &amp; Dò Tìm</div>
              <p>${esc(beats.beat1Listen)}</p>
            </article>

            ${
              this.sortingRevealBeat >= 2
                ? `<article class="sorting-beat-card">
                     <div class="sorting-beat-label">Nhịp 2 — Cân Nhắc &amp; Vạch Ra Mâu Thuẫn</div>
                     <p>${esc(beats.beat2Conflict)}</p>
                   </article>`
                : ''
            }

            ${
              this.sortingRevealBeat >= 3
                ? `<article class="sorting-beat-card is-verdict" style="border-color: ${esc(assignedColor)};">
                     <div class="sorting-beat-label" style="color: ${esc(assignedColor)};">Nhịp 3 — Chốt Nhà &amp; Lời Phán Quyết</div>
                     <p style="font-size: 1.02rem; font-weight: 600;">${esc(beats.beat3Verdict)}</p>
                   </article>`
                : ''
            }
          </div>

          ${
            this.sortingRevealBeat < 3
              ? `<div class="c1991-action-strip" style="margin-top: 14px;">
                   <button type="button" id="c1991-sorting-next-beat-btn" class="btn btn-primary btn-sm">
                     ${this.sortingRevealBeat === 1 ? 'Tiếp tục: Nghe Chiếc Mũ cân nhắc (Nhịp 2)' : 'Nghe Phán Quyết Cuối Cùng (Nhịp 3)'}
                   </button>
                   <button type="button" id="c1991-sorting-reveal-all-btn" class="btn btn-ghost btn-sm">
                     Xem trọn vẹn phán quyết
                   </button>
                 </div>`
              : `<div class="sorting-verdict-summary" style="margin-top: 14px;">
                   <div class="lore-record-head" style="margin-bottom: 8px;">
                     <div>
                       <span class="field-hint">Nhà Chính Thức (Đã Khóa Bất Biến)</span>
                       <h2 class="panel-heading" style="color: ${esc(assignedColor)}; margin: 2px 0;">
                         ${esc(assignedMeta.name.toUpperCase())} — ${esc(assignedMeta.motto)}
                       </h2>
                     </div>
                     <span class="field-hint tabular-nums">Nhất quán: ${sr.consistencyScore}%</span>
                   </div>

                   <p class="field-hint" style="margin-bottom: 10px;">
                     <strong>Cơ sở phân loại:</strong> ${esc(sr.reasoningSummary)}
                   </p>
                   ${
                     sr.hesitationFlag && secondaryMeta && sr.secondaryHouse !== sr.assignedHouse
                       ? `<p class="field-hint" style="margin-bottom: 10px; color: var(--gold-bright);">
                            <strong>Dấu hiệu giằng co:</strong> Tố chất phụ nổi bật hướng về ${esc(secondaryMeta.name)}${sr.tieBreakerNote ? ` · ${esc(sr.tieBreakerNote)}` : ''}
                          </p>`
                       : ''
                   }

                   <div class="sorting-traits-line" style="margin-bottom: 10px;">
                     <strong>Đặc điểm ghi nhận:</strong> ${esc(sr.dominantTraits.join(' · '))}
                   </div>

                   <div class="sorting-pct-grid">
                     ${(['gryffindor', 'slytherin', 'ravenclaw', 'hufflepuff'] as HogwartsHouseId[])
                       .map((h) => {
                         const hm = HOUSE_LABELS_VI[h];
                         const pct = sr.housePercentages?.[h] ?? 25;
                         const rawScore = sr.houseScores?.[h] ?? sr.scores[h] ?? 0;
                         const color = getHouseAccentColor(hm.name);
                         return `
                           <div class="stat-row-item">
                             <div class="stat-row-head">
                               <span style="color: ${esc(color)}; font-weight: 600;">${esc(hm.name)}</span>
                               <span class="stat-row-numbers tabular-nums"><b>${pct}%</b> (${rawScore} đ)</span>
                             </div>
                             <div class="stat-bar-track">
                               <div class="stat-bar-fill" style="width: ${pct}%; background-color: ${esc(color)};"></div>
                             </div>
                           </div>
                         `;
                       })
                       .join('')}
                   </div>

                   <div class="c1991-action-strip" style="margin-top: 14px;">
                     <button type="button" id="c1991-enter-common-room-btn" class="btn btn-primary btn-sm">
                       Bước Vào Phòng Sinh Hoạt Chung ${esc(assignedMeta.name)}
                     </button>
                   </div>
                 </div>`
          }
        </div>
      </div>
    `;
  }

  private renderStudentPanel(save: ChroniclesSaveState): string {
    const s = save.student;
    const portrait = this.assetManager.resolveStudentPortrait({
      skinTone: s.skinTone,
      hairColor: s.hairColor,
      hairStyle: s.hairStyle,
      eyeColor: s.eyeColor,
      houseId: s.houseId,
      expression: 'Confident',
    });
    const axesEntries: Array<[string, number]> = [
      ['Can đảm', s.personalityAxes.courage],
      ['Tham vọng', s.personalityAxes.ambition],
      ['Tò mò', s.personalityAxes.curiosity],
      ['Trung thành', s.personalityAxes.loyalty],
      ['Đồng cảm', s.personalityAxes.empathy],
      ['Thận trọng', s.personalityAxes.caution],
      ['Tự tin', s.personalityAxes.confidence],
      ['Kiên nhẫn', s.personalityAxes.patience],
      ['Ích kỷ', s.personalityAxes.selfishness],
      ['Kiểm soát cảm xúc', s.personalityAxes.emotionalControl],
    ];

    return `
      <div class="c1991-two-col-panels">
        <div class="c1991-slot-card">
          <div class="c1991-preview-row">
            <div class="c1991-portrait-frame">${portrait}</div>
            <div>
              <h2 class="panel-heading" style="margin-bottom: 4px;">${esc(s.fullName)}</h2>
              <div class="c1991-meta-line">
                <span>${esc(s.gender)}</span>
                <span>·</span>
                <span>Sinh ${esc(s.birthDate)}</span>
                <span>·</span>
                <span>${esc(s.origin.bloodStatus)}</span>
              </div>
              <p class="field-hint" style="margin-top: 8px;">
                <strong>Đũa phép:</strong> ${esc(s.wandSummary || 'Chưa chọn đũa tại tiệm Ollivander')}
              </p>
              <p class="field-hint">
                <strong>Nhà Hogwarts:</strong> ${
                  s.houseId
                    ? `${esc(HOUSE_LABELS_VI[s.houseId].name)} (Đã khóa sau Lễ Phân Loại)`
                    : 'Chưa trải qua Lễ Phân Loại'
                }
              </p>
              <p class="field-hint">
                <strong>Tự do hành động:</strong> ${s.playerCanActAgainstTraits ? 'Được phép hành động ngược chỉ số tính cách bất kỳ lúc nào.' : 'Giới hạn'}
              </p>
            </div>
          </div>

          <h3 class="c1991-section-title" style="margin-top: 14px;">Hành Trang &amp; Bí Mật Đã Khám Phá</h3>
          <p class="field-hint">
            <strong>Vật phẩm (${save.inventoryItemIds.length}):</strong>
            ${save.inventoryItemIds.length > 0 ? esc(save.inventoryItemIds.join(', ')) : 'Chưa có vật phẩm'}
          </p>
          <p class="field-hint" style="margin-top: 6px;">
            <strong>Bí mật cá nhân (riêng tư):</strong> ${esc(s.origin.personalSecret)}
          </p>
          <p class="field-hint" style="margin-top: 6px;">
            <strong>Bí mật gia đình (riêng tư):</strong> ${esc(s.origin.familySecret)}
          </p>
          <p class="field-hint" style="margin-top: 6px;">
            <strong>Sinh lực:</strong> <span class="tabular-nums">${save.hp ?? 100}/${save.maxHp ?? 100} HP</span> ·
            <strong>Trạng thái:</strong> ${save.lifeStatus === 'ENDED_DEATH' ? 'Đã tử vong' : save.lifeStatus === 'ENDED_COMPLETED' ? 'Đã hoàn thành hành trình' : 'Đang sống'}
          </p>
          <p class="field-hint" style="margin-top: 6px;">
            <strong>Manh mối đã tìm thấy:</strong>
            ${save.discoveredSecrets.length > 0 ? esc(save.discoveredSecrets.join(', ')) : 'Chưa khám phá manh mối mật nào.'}
          </p>

          ${
            save.sortingResult
              ? `<div class="sorting-verdict-summary" style="margin-top: 12px;">
                   <h3 class="c1991-section-title" style="margin-bottom: 4px;">
                     Kết Quả Chiếc Mũ Phân Loại (Đã Khóa Bất Biến)
                   </h3>
                   <p class="field-hint" style="margin-bottom: 6px;">
                     <strong>Nhà chính thức:</strong>
                     <span style="color: ${esc(getHouseAccentColor(HOUSE_LABELS_VI[save.sortingResult.assignedHouse].name))}; font-weight: 700;">
                       ${esc(HOUSE_LABELS_VI[save.sortingResult.assignedHouse].name)}
                     </span>
                     ${
                       save.sortingResult.secondaryHouse && save.sortingResult.hesitationFlag
                         ? ` · <span>Giằng co phụ: ${esc(HOUSE_LABELS_VI[save.sortingResult.secondaryHouse].name)}</span>`
                         : ''
                     }
                     ${typeof save.sortingResult.consistencyScore === 'number' ? ` · <span>Nhất quán ${save.sortingResult.consistencyScore}%</span>` : ''}
                   </p>
                   ${
                     save.sortingResult.reasoningSummary
                       ? `<p class="field-hint" style="margin-bottom: 4px;">${esc(save.sortingResult.reasoningSummary)}</p>`
                       : ''
                   }
                   ${
                     Array.isArray(save.sortingResult.dominantTraits) && save.sortingResult.dominantTraits.length > 0
                       ? `<p class="field-hint"><strong>Đặc điểm tâm lý:</strong> ${esc(save.sortingResult.dominantTraits.join(' · '))}</p>`
                       : ''
                   }
                 </div>`
              : ''
          }

          <div class="hall-conclude-box" style="margin-top: 14px;">
            <h3 class="c1991-section-title" style="margin-bottom: 6px;">Khép Lại Một Kiếp Phù Thủy (Sổ Tiền Kiếp)</h3>
            ${
              save.lifeStatus === 'ENDED_DEATH' || save.lifeStatus === 'ENDED_COMPLETED' || (save.hp ?? 100) <= 0
                ? `<p class="field-hint" style="margin-bottom: 8px;">Kiếp phù thủy này đã được lưu vào Sổ Lưu Niệm Tiền Kiếp (<code>wl_past_lives</code>).</p>
                   <button type="button" id="c1991-student-new-life-btn" class="btn btn-primary btn-sm">
                     Khởi Đầu Kiếp Mới
                   </button>`
                : `<p class="field-hint" style="margin-bottom: 8px;">
                     Khi nhân vật hoàn thành hành trình hoặc rơi vào trạng thái tử vong (HP &le; 0), hệ thống sẽ tự động lưu tóm tắt vào Sổ Tiền Kiếp (0 lượt gọi AI).
                   </p>
                   <input
                     id="c1991-conclude-cause"
                     type="text"
                     maxlength="160"
                     class="creator-input"
                     placeholder="Nguyên nhân / dấu mốc kết thúc kiếp sống (tùy chọn)..."
                     style="margin-bottom: 8px;"
                   />
                   <div class="c1991-action-strip">
                     <button type="button" id="c1991-conclude-completed-btn" class="btn btn-primary btn-sm" ${this.isBusy ? 'disabled' : ''}>
                       Hoàn Thành Hành Trình &amp; Ghi Sổ
                     </button>
                     <button type="button" id="c1991-conclude-death-btn" class="btn btn-danger btn-sm" ${this.isBusy ? 'disabled' : ''}>
                       Ghi Nhận Tử Vong (HP = 0)
                     </button>
                   </div>`
            }
          </div>
        </div>

        <div class="c1991-slot-card">
          <h2 class="c1991-section-title">10 Trục Tính Cách (Tham Chiếu Không Ép Buộc)</h2>
          <div class="c1991-axes-bars">
            ${axesEntries
              .map(
                ([label, val]) => `
              <div class="stat-row-item">
                <div class="stat-row-head">
                  <span>${esc(label)}</span>
                  <span class="stat-row-numbers"><b>${val}</b> / 100</span>
                </div>
                <div class="stat-bar-track">
                  <div class="stat-bar-fill is-gold" style="width: ${val}%;"></div>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  private renderRelationshipsPanel(save: ChroniclesSaveState): string {
    return `
      <div class="c1991-slots-grid">
        ${CANON_1991_NPCS.map((bp) => {
          const rt = save.npcStates[bp.npcId];
          const rel = save.relationships[bp.npcId];
          const portrait = this.assetManager.resolveNpcPortrait(bp.npcId, rt.emotionalState);
          const locName = this.engine.chronicles1991Engine.getLocationDef(rt.currentLocationId)?.name ?? rt.currentLocationId;

          return `
            <article class="c1991-slot-card">
              <div class="c1991-preview-row" style="align-items: flex-start;">
                <div class="c1991-portrait-box">${portrait}</div>
                <div style="flex: 1;">
                  <strong>${esc(bp.fullName)}</strong>
                  <div class="c1991-meta-line" style="margin: 3px 0;">
                    <span>${bp.ageInSept1991} tuổi (1991)</span>
                    <span>·</span>
                    <span>${esc(bp.roleTitle)}</span>
                  </div>
                  <div class="field-hint">Vị trí hiện tại: ${esc(locName)}</div>
                  <div class="field-hint">Tâm trạng: ${esc(EXPRESSION_LABELS_VI[rt.emotionalState] ?? rt.emotionalState)} · ${esc(rt.currentActivity)}</div>
                </div>
              </div>

              <div class="rel-metrics-grid" style="margin: 10px 0;">
                <div>Tình bạn: <strong>${rel.friendship}</strong></div>
                <div>Tin cậy: <strong>${rel.trust}</strong></div>
                <div>Tôn trọng: <strong>${rel.respect}</strong></div>
                <div>Cạnh tranh: <strong>${rel.rivalry}</strong></div>
                <div>Thiện cảm: <strong>${rel.affection}</strong></div>
                <div>Ác cảm: <strong>${rel.hostility}</strong></div>
                <div>Ngưỡng mộ: <strong>${rel.admiration}</strong></div>
                <div>Rung động: <strong>${rel.romanticInterest}${rel.romanceConsented ? ' (Đồng thuận)' : ''}</strong></div>
              </div>

              <p class="field-hint" style="margin-bottom: 8px;">
                <strong>Ranh giới tri thức:</strong> ${esc(bp.forbiddenPrivateKnowledge[0] ?? 'Không biết bí mật riêng của người chơi')}
              </p>

              <div class="c1991-action-strip">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm c1991-rel-btn"
                  data-npc-id="${esc(bp.npcId)}"
                  data-action="befriend"
                  ${this.isBusy ? 'disabled' : ''}
                >
                  Kết Bạn Tôn Trọng
                </button>
                ${
                  bp.ageInSept1991 < 18
                    ? `<button
                         type="button"
                         class="btn btn-ghost btn-sm c1991-rel-btn"
                         data-npc-id="${esc(bp.npcId)}"
                         data-action="${rel.romanceConsented ? 'end_crush' : 'propose_crush'}"
                         ${this.isBusy ? 'disabled' : ''}
                       >
                         ${rel.romanceConsented ? 'Giữ Lại Tình Bạn' : 'Ngỏ Lời Quý Mến (An Toàn)'}
                       </button>`
                    : ''
                }
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  private renderSchoolPanel(save: ChroniclesSaveState): string {
    const unlocked = save.phase === 'FIRST_YEAR_GAMEPLAY';
    const subjects = Object.values(save.subjects);

    return `
      <div class="c1991-two-col-panels">
        <div class="c1991-slot-card">
          <h2 class="c1991-section-title">8 Môn Học Năm Nhất (1991–1992)</h2>
          ${
            !unlocked
              ? `<p class="field-hint">Hoàn thành Lễ Phân Loại Đại Sảnh Đường để bắt đầu thời khóa biểu chính thức.</p>`
              : ''
          }
          <div class="c1991-list-stack">
            ${subjects
              .map(
                (subj) => `
              <article class="stat-row-item">
                <div class="stat-row-head">
                  <strong>${esc(subj.nameVi)} · ${esc(subj.professorName)}</strong>
                  <span class="stat-row-numbers">
                    Thành thạo <b>${subj.masteryScore}</b>/100 · Xếp loại: <b>${subj.latestGrade ?? 'Chưa thi'}</b>
                  </span>
                </div>
                <div class="c1991-meta-line" style="margin-bottom: 8px;">
                  <span>Tiết đã học: ${subj.lessonsCompleted}</span>
                  <span>·</span>
                  <span>Bài tập: ${subj.homeworkSubmitted}</span>
                </div>
                <div class="c1991-action-strip">
                  <button
                    type="button"
                    class="btn btn-primary btn-sm c1991-lesson-btn"
                    data-subject-id="${esc(subj.subjectId)}"
                    ${!unlocked || this.isBusy ? 'disabled' : ''}
                  >
                    Vào Lớp (+90p)
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm c1991-hw-btn"
                    data-subject-id="${esc(subj.subjectId)}"
                    ${!unlocked || this.isBusy ? 'disabled' : ''}
                  >
                    Nộp Bài Tập
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm c1991-exam-btn"
                    data-subject-id="${esc(subj.subjectId)}"
                    ${!unlocked || subj.lessonsCompleted < 1 || this.isBusy ? 'disabled' : ''}
                  >
                    Thi Kiểm Tra
                  </button>
                </div>
              </article>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="c1991-list-stack">
          <div class="c1991-slot-card">
            <h2 class="c1991-section-title">Cúp Nhà Hogwarts (Chỉ Ghi Nhận Qua Sự Kiện Hợp Lệ)</h2>
            <div class="canon-kpi-grid" style="margin-top: 8px;">
              ${(['gryffindor', 'slytherin', 'ravenclaw', 'hufflepuff'] as HogwartsHouseId[])
                .map(
                  (h) => `
                <div class="canon-kpi-item">
                  <span class="canon-kpi-label">${esc(HOUSE_LABELS_VI[h].name)}</span>
                  <span class="canon-kpi-val tabular-nums">${save.housePointsTotal[h]}</span>
                </div>
              `
                )
                .join('')}
            </div>
            <div style="margin-top: 10px;">
              ${
                save.housePointLedger.length === 0
                  ? `<p class="field-hint">Chưa có biến động điểm Nhà nào được ghi sổ.</p>`
                  : save.housePointLedger
                      .slice(0, 8)
                      .map(
                        (e) => `
                      <div class="c1991-meta-line" style="padding: 4px 0; border-bottom: 1px solid rgba(255,255,255,0.06);">
                        <strong>${esc(HOUSE_LABELS_VI[e.houseId].name)} ${e.delta > 0 ? `+${e.delta}` : e.delta}</strong>
                        <span>·</span>
                        <span>${esc(e.reason)}</span>
                        <span>·</span>
                        <span>${esc(e.awardedBy)}</span>
                      </div>
                    `
                      )
                      .join('')
              }
            </div>
          </div>

          <div class="c1991-slot-card">
            <h2 class="c1991-section-title">Thực Hành Phép Thuật Năm Nhất (Có Xác Suất Thất Bại)</h2>
            <div class="c1991-list-stack">
              ${CHRONICLES_1991_SPELLS.map((def) => {
                const prog = save.spells[def.spellId];
                return `
                  <article class="stat-row-item">
                    <div class="stat-row-head">
                      <strong>${esc(def.name)} (${esc(def.category)})</strong>
                      <span class="stat-row-numbers">
                        Chuẩn xác <b>${prog.accuracy}%</b> · Thành công ${prog.castsSucceeded}/${prog.castsAttempted} · Thất bại ${prog.failureCount}
                      </span>
                    </div>
                    <p class="field-hint" style="margin-bottom: 6px;">
                      ${esc(def.description)} — <em>${esc(def.unlockRequirementLabel)}</em>
                    </p>
                    <button
                      type="button"
                      class="btn btn-sm ${prog.unlocked ? 'btn-primary' : 'btn-ghost'} c1991-cast-btn"
                      data-spell-id="${esc(def.spellId)}"
                      ${prog.unlocked && !this.isBusy ? '' : 'disabled'}
                    >
                      ${prog.unlocked ? 'Luyện Thi Triển (+25p)' : 'Chưa Mở Khóa'}
                    </button>
                  </article>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderMapQuestsPanel(save: ChroniclesSaveState): string {
    const unlockedSet = new Set(save.unlockedLocationIds);
    const unlockedLocs = CANON_1991_LOCATIONS.filter((l) => unlockedSet.has(l.locationId));
    const lockedLocs = CANON_1991_LOCATIONS.filter((l) => !unlockedSet.has(l.locationId));

    return `
      <div class="c1991-two-col-panels">
        <div class="c1991-slot-card">
          <h2 class="c1991-section-title">Khu Vực Đã Mở Khóa (${unlockedLocs.length})</h2>
          <div class="c1991-list-stack">
            ${unlockedLocs
              .map((l) => {
                const isHere = l.locationId === save.currentLocationId;
                const houseMismatch = Boolean(l.requiredHouseId && save.student.houseId !== l.requiredHouseId);
                return `
                  <article class="stat-row-item">
                    <div class="stat-row-head">
                      <strong>${esc(l.name)}</strong>
                      <span class="field-hint">${esc(l.zoneGroup)}</span>
                    </div>
                    <p class="field-hint" style="margin-bottom: 8px;">${esc(l.description)}</p>
                    <button
                      type="button"
                      class="btn btn-sm ${isHere ? 'btn-ghost' : 'btn-primary'} c1991-travel-btn"
                      data-loc-id="${esc(l.locationId)}"
                      ${isHere || houseMismatch || this.isBusy ? 'disabled' : ''}
                    >
                      ${
                        isHere
                          ? 'Đang Có Mặt Tại Đây'
                          : houseMismatch
                            ? `Riêng cho Nhà ${HOUSE_LABELS_VI[l.requiredHouseId!]?.name}`
                            : `Di Chuyển Tới (+${Math.max(5, l.travelMinutesFromAcademy)}p)`
                      }
                    </button>
                  </article>
                `;
              })
              .join('')}
          </div>

          <h3 class="c1991-section-title" style="margin-top: 14px;">Khu Vực Đang Khóa (${lockedLocs.length})</h3>
          <div class="c1991-list-stack">
            ${lockedLocs
              .map(
                (l) => `
              <div class="stat-row-item" style="opacity: 0.78;">
                <strong>${esc(l.name)}</strong>
                <div class="field-hint">${esc(
                  l.requiredHouseId
                    ? `Riêng cho Nhà ${HOUSE_LABELS_VI[l.requiredHouseId]?.name ?? l.requiredHouseId}`
                    : l.requiredFlag
                      ? `Yêu cầu điều kiện / manh mối: ${l.requiredFlag}`
                      : l.requiredPhaseMinOrder
                        ? 'Mở khóa khi tiến tới giai đoạn tiếp theo'
                        : 'Chưa mở khóa cho Năm Nhất'
                )}</div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="c1991-slot-card">
          <h2 class="c1991-section-title">Nhật Ký Nhiệm Vụ 1991</h2>
          <div class="c1991-list-stack">
            ${Object.values(save.quests)
              .map(
                (q) => `
              <article class="stat-row-item">
                <div class="stat-row-head">
                  <strong>${esc(q.title)}</strong>
                  <span class="field-hint">${esc(q.status)}</span>
                </div>
                <p class="field-hint" style="margin-bottom: 8px;">${esc(q.description)}</p>
                <ul class="c1991-quest-steps">
                  ${q.steps
                    .map(
                      (st) => `
                    <li class="${st.completed ? 'is-done' : ''}">
                      ${st.completed ? '[Hoàn thành]' : '[Đang mở]'} ${esc(st.label)}
                    </li>
                  `
                    )
                    .join('')}
                </ul>
              </article>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  private renderCanonAndSavePanel(save: ChroniclesSaveState): string {
    const comparisons = this.engine.chronicles1991Engine.getCanonVsAlternateComparison(save);
    const isMpAuthed = this.engine.multiplayerClient.isAuthenticated();

    return `
      <div class="c1991-list-stack">
        <div class="c1991-slot-card">
          <div class="lore-record-head">
            <h2 class="c1991-section-title" style="margin-bottom: 0;">
              Ba Trạng Thái Lịch Sử: Original Canon vs Current World State vs Alternate History
            </h2>
            <span class="field-hint">Nhánh hiện tại: <strong>${esc(save.activeTimelineId)}</strong></span>
          </div>
          <p class="field-hint" style="margin: 6px 0 12px;">
            Dữ liệu Original Canon là bất biến và không bao giờ bị AI xóa. Nhánh lịch sử thay thế chỉ mở khi hành động đạt Divergence Level 3 trở lên.
          </p>
          <div class="c1991-list-stack">
            ${comparisons
              .map(
                (row) => `
              <article class="stat-row-item">
                <div class="stat-row-head">
                  <strong>${esc(row.title)}</strong>
                  <span class="field-hint">Trạng thái: ${esc(row.currentStatus)} · Nhánh: ${esc(row.timelineId)}</span>
                </div>
                <div class="c1991-compare-cols">
                  <div>
                    <div class="field-hint"><strong>1. ORIGINAL_CANON (Bất biến):</strong></div>
                    <div style="font-size: 0.86rem;">${esc(row.originalCanonSummary)}</div>
                  </div>
                  <div>
                    <div class="field-hint">
                      <strong>${row.diverged ? '2/3. ALTERNATE_HISTORY (Đã rẽ nhánh):' : '2. CURRENT_WORLD_STATE:'}</strong>
                    </div>
                    <div style="font-size: 0.86rem; color: ${row.diverged ? 'var(--gold-bright)' : 'inherit'};">
                      ${esc(row.currentOrAlternateSummary)}
                    </div>
                  </div>
                </div>
              </article>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="c1991-two-col-panels">
          <div class="c1991-slot-card">
            <h2 class="c1991-section-title">Historical Change Audit Trail (${save.historicalAuditLog.length})</h2>
            ${
              save.historicalAuditLog.length === 0
                ? `<p class="field-hint">Chưa có biến động lịch sử cấp hệ thống nào được ghi lại.</p>`
                : `<div class="c1991-list-stack" style="max-height: 260px; overflow-y: auto;">
                    ${save.historicalAuditLog
                      .map(
                        (a) => `
                      <div class="stat-row-item">
                        <div class="c1991-meta-line">
                          <strong>${esc(a.eventId)}</strong>
                          <span>·</span>
                          <span>${esc(a.previousState)} -> ${esc(a.newState)}</span>
                          <span>·</span>
                          <span>Level ${a.divergenceLevel}</span>
                        </div>
                        <div class="field-hint">${esc(a.cause)} -> ${esc(a.consequence)}</div>
                      </div>
                    `
                      )
                      .join('')}
                  </div>`
            }
          </div>

          <div class="c1991-slot-card">
            <h2 class="c1991-section-title">Lưu Trữ Checksum &amp; Đồng Bộ Máy Chủ SQLite</h2>
            <p class="field-hint" style="margin-bottom: 10px;">
              Checksum hiện tại: <code class="tabular-nums">${esc(save.checksum)}</code> ·
              Trạng thái Online: ${isMpAuthed ? 'Đã đăng nhập Thế Giới Chung' : 'Chế độ chơi đơn ngoại tuyến (Local Storage)'}
            </p>
            <div class="c1991-action-strip">
              <button type="button" id="c1991-manual-save-panel" class="btn btn-primary btn-sm" ${this.isBusy ? 'disabled' : ''}>
                Lưu Bản Thủ Công (Manual Slot)
              </button>
              <button type="button" id="c1991-sync-server-save" class="btn btn-ghost btn-sm" ${!isMpAuthed || this.isBusy ? 'disabled' : ''}>
                Đồng Bộ Lên Máy Chủ SQLite
              </button>
              <button type="button" id="c1991-refresh-server-ov" class="btn btn-ghost btn-sm">
                Tải Tổng Quan Server 1991
              </button>
            </div>
            ${
              this.serverOverview
                ? `<div style="margin-top: 12px; font-size: 0.85rem;">
                    <strong>Trạng thái Server SQLite v7:</strong>
                    ${this.serverOverview.canonEvents.length} sự kiện Canon ·
                    ${this.serverOverview.recentDivergences.length} phân nhánh cộng đồng ·
                    ${this.serverOverview.mySaves.length} Cloud Save cá nhân.
                   </div>`
                : ''
            }
          </div>
        </div>
      </div>
    `;
  }

  private bindGameplayEvents(save: ChroniclesSaveState): void {
    this.root.querySelector('#c1991-back-menu')?.addEventListener('click', () => {
      this.screenMode = 'menu';
      void this.refreshView();
    });

    this.root.querySelector('#c1991-hud-hall-btn')?.addEventListener('click', () => {
      this.hallModal.openHall({
        store: this.hallStore,
        onChanged: () => this.render(),
      });
    });

    this.root.querySelector('#c1991-start-new-life-btn')?.addEventListener('click', () => {
      void this.handleStartNewLife(save.saveId);
    });
    this.root.querySelector('#c1991-student-new-life-btn')?.addEventListener('click', () => {
      void this.handleStartNewLife(save.saveId);
    });
    this.root.querySelector('#c1991-open-ended-summary-btn')?.addEventListener('click', () => {
      const existingRec =
        (save.recordedInHallId
          ? this.hallStore.list().find((r) => r.id === save.recordedInHallId)
          : undefined) ?? null;
      if (existingRec) {
        this.openLifeEndedDialog(save, existingRec);
      } else {
        void this.handleConcludeLife(
          save,
          save.lifeStatus === 'ENDED_COMPLETED' ? 'completed' : 'death',
          save.lifeEndReason || undefined
        );
      }
    });

    this.root.querySelector('#c1991-conclude-completed-btn')?.addEventListener('click', () => {
      const causeEl = this.root.querySelector('#c1991-conclude-cause') as HTMLInputElement | null;
      void this.handleConcludeLife(save, 'completed', causeEl?.value);
    });
    this.root.querySelector('#c1991-conclude-death-btn')?.addEventListener('click', () => {
      const causeEl = this.root.querySelector('#c1991-conclude-cause') as HTMLInputElement | null;
      void this.handleConcludeLife(save, 'death', causeEl?.value);
    });

    this.root.querySelector('#c1991-quick-save')?.addEventListener('click', () => {
      void this.handleManualSave(save);
    });
    this.root.querySelector('#c1991-manual-save-panel')?.addEventListener('click', () => {
      void this.handleManualSave(save);
    });

    this.root.querySelectorAll<HTMLButtonElement>('.c1991-subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const st = btn.dataset.subtab as SubTabId | undefined;
        if (st) {
          this.activeSubTab = st;
          this.render();
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('.c1991-choice-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.choiceId;
        if (cid) void this.handleChoice(save, cid);
      });
    });

    const aiCb = this.root.querySelector('#c1991-ai-checkbox') as HTMLInputElement | null;
    aiCb?.addEventListener('change', () => {
      this.allowAINarrative = aiCb.checked;
    });

    this.root.querySelector('#c1991-free-action-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const inputEl = this.root.querySelector('#c1991-free-input') as HTMLInputElement | null;
      const val = inputEl?.value || '';
      void this.handleFreeAction(save, val);
    });

    // Sorting Ceremony events (Prompt 17: không có nút chọn nhà thủ công)
    this.root.querySelectorAll<HTMLButtonElement>('.c1991-sort-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.dataset.qId;
        const optId = btn.dataset.optId;
        if (qId && optId) {
          this.sortingDraftAnswers[qId] = optId;
          this.render();
        }
      });
    });
    const sortAiCb = this.root.querySelector('#c1991-sorting-ai-cb') as HTMLInputElement | null;
    sortAiCb?.addEventListener('change', () => {
      this.sortingAllowAI = sortAiCb.checked;
    });
    this.root.querySelector('#c1991-confirm-sorting-btn')?.addEventListener('click', () => {
      void this.handleConfirmSorting(save);
    });
    this.root.querySelector('#c1991-sorting-next-beat-btn')?.addEventListener('click', () => {
      this.sortingRevealBeat = this.sortingRevealBeat === 1 ? 2 : 3;
      this.render();
    });
    this.root.querySelector('#c1991-sorting-reveal-all-btn')?.addEventListener('click', () => {
      this.sortingRevealBeat = 3;
      this.render();
    });
    this.root.querySelector('#c1991-enter-common-room-btn')?.addEventListener('click', () => {
      this.justSortedSave = null;
      this.render();
    });

    // School & Relationships & Travel events
    this.root.querySelectorAll<HTMLButtonElement>('.c1991-lesson-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.subjectId as HogwartsSubjectId | undefined;
        if (sid) void this.handleLesson(save, sid);
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('.c1991-hw-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.subjectId as HogwartsSubjectId | undefined;
        if (sid) void this.handleHwOrExam(save, sid, 'homework');
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('.c1991-exam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.subjectId as HogwartsSubjectId | undefined;
        if (sid) void this.handleHwOrExam(save, sid, 'exam');
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('.c1991-cast-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const spId = btn.dataset.spellId;
        if (spId) void this.handlePracticeSpell(save, spId);
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('.c1991-travel-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const locId = btn.dataset.locId;
        if (locId) void this.handleTravel(save, locId);
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('.c1991-rel-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const npcId = btn.dataset.npcId;
        const action = btn.dataset.action as 'befriend' | 'propose_crush' | 'end_crush' | undefined;
        if (npcId && action) void this.handleRelationshipAction(save, npcId, action);
      });
    });

    this.root.querySelector('#c1991-sync-server-save')?.addEventListener('click', () => {
      void this.handleSyncSaveToServer(save);
    });
    this.root.querySelector('#c1991-refresh-server-ov')?.addEventListener('click', () => {
      void this.handleFetchServerOverview(false);
    });
  }

  private async handleCreateStudent(input: NewStudent1991Input): Promise<void> {
    this.isBusy = true;
    this.render();
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.startNew1991Chronicle(playerId, input);
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Không thể khởi tạo học sinh.');
        return;
      }
      this.activeSave = res.data;
      this.sortingDraftAnswers = {};
      this.justSortedSave = null;
      this.sortingRevealBeat = 1;
      this.screenMode = 'play';
      this.activeSubTab = 'scene';
      this.setFeedback('success', `Đã khởi tạo hồ sơ ${res.data.student.fullName}. Hãy mở thư Hogwarts để bắt đầu!`);
      this.saveSlots = await this.engine.chronicles1991Engine.listSaveSlots(playerId);
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private async handleLoadSave(saveId: string): Promise<void> {
    const playerId = this.engine.dataManager.getActivePlayerId();
    const res = await this.engine.chronicles1991Engine.loadGame(playerId, saveId);
    if (!res.ok || !res.data) {
      this.setFeedback('error', res.error || 'Không thể nạp bản lưu.');
      this.render();
      return;
    }
    this.activeSave = res.data;
    this.screenMode = 'play';
    this.activeSubTab = 'scene';
    this.setFeedback('success', `Đã nạp thành công bản lưu "${res.data.slotName}".`);
    this.render();
  }

  private async handleDeleteSave(saveId: string): Promise<void> {
    const playerId = this.engine.dataManager.getActivePlayerId();
    await this.engine.chronicles1991Engine.deleteSaveSlot(playerId, saveId);
    this.saveSlots = await this.engine.chronicles1991Engine.listSaveSlots(playerId);
    this.setFeedback('info', 'Đã xóa ô lưu đã chọn.');
    this.render();
  }

  private async handleManualSave(save: ChroniclesSaveState): Promise<void> {
    this.isBusy = true;
    this.render();
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.saveGame(playerId, save, { asAutoSave: false });
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Lưu thất bại.');
        return;
      }
      this.activeSave = res.data;
      this.saveSlots = await this.engine.chronicles1991Engine.listSaveSlots(playerId);
      this.setFeedback('success', `Đã lưu thủ công (${res.data.checksum}).`);
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private async handleChoice(save: ChroniclesSaveState, choiceId: string): Promise<void> {
    this.isBusy = true;
    this.render();
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.executeChoice(playerId, save, choiceId);
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Không thể thực hiện lựa chọn.');
        return;
      }
      this.activeSave = res.data;
      this.setFeedback('info', `Đã cập nhật diễn biến · ${this.engine.chronicles1991Engine.formatWorldClock(res.data.worldClock)}`);
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private async handleFreeAction(save: ChroniclesSaveState, rawInput: string): Promise<void> {
    this.isBusy = true;
    this.render();
    let endedDeathData: { save: ChroniclesSaveState; record: HallPastLifeRecord } | null = null;
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.submitFreeAction(playerId, save, rawInput, {
        allowAICall: this.allowAINarrative,
        hallStore: this.hallStore,
        serverNarrator: (payload) => this.mpChronicles.requestServerNarrative(payload),
      });
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Hành động bị từ chối.');
        return;
      }
      this.activeSave = res.data.save;
      this.saveSlots = await this.engine.chronicles1991Engine.listSaveSlots(playerId);

      if (res.data.save.lifeStatus === 'ENDED_DEATH' || (res.data.save.hp ?? 100) <= 0) {
        const rec = this.hallStore.list().find((r) => r.id === res.data!.save.recordedInHallId);
        if (rec) {
          endedDeathData = { save: res.data.save, record: rec };
        } else {
          const concluded = await this.engine.chronicles1991Engine.concludeLife(
            playerId,
            res.data.save,
            {
              reasonKind: 'death',
              causeOfEnd: res.data.save.lifeEndReason || undefined,
              hallStore: this.hallStore,
            }
          );
          if (concluded.ok && concluded.data) {
            this.activeSave = concluded.data.save;
            endedDeathData = { save: concluded.data.save, record: concluded.data.hallRecord };
          }
        }
        this.setFeedback('error', 'Sinh lực đã chạm mốc 0 HP. Kiếp phù thủy đã khép lại và lưu vào Sổ Tiền Kiếp.');
      } else {
        this.setFeedback(
          'success',
          res.data.usedAI
            ? 'Đã thực thi hành động với dẫn chuyện AI (có kiểm soát quyền tự quyết).'
            : 'Đã thực thi hành động (chế độ dẫn chuyện cục bộ ổn định).'
        );
      }
    } finally {
      this.isBusy = false;
      this.render();
      if (endedDeathData) {
        this.openLifeEndedDialog(endedDeathData.save, endedDeathData.record);
      }
    }
  }

  private openLifeEndedDialog(save: ChroniclesSaveState, record: HallPastLifeRecord): void {
    this.hallModal.openLifeEnded(record, {
      store: this.hallStore,
      onChanged: () => this.render(),
      onStartNewLife: () => this.handleStartNewLife(save.saveId),
    });
  }

  private async handleConcludeLife(
    save: ChroniclesSaveState,
    reasonKind: 'death' | 'completed',
    causeOfEnd?: string
  ): Promise<void> {
    this.isBusy = true;
    this.render();
    let endedResult: { save: ChroniclesSaveState; hallRecord: HallPastLifeRecord } | null = null;
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.concludeLife(playerId, save, {
        reasonKind,
        causeOfEnd,
        hallStore: this.hallStore,
      });
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Không thể khép lại kiếp sống hiện tại.');
        return;
      }
      this.activeSave = res.data.save;
      this.saveSlots = await this.engine.chronicles1991Engine.listSaveSlots(playerId);
      endedResult = res.data;
      this.setFeedback('info', `Đã ghi nhận "${res.data.hallRecord.name}" vào Sổ Lưu Niệm Tiền Kiếp.`);
    } finally {
      this.isBusy = false;
      this.render();
      if (endedResult) {
        this.openLifeEndedDialog(endedResult.save, endedResult.hallRecord);
      }
    }
  }

  private async handleStartNewLife(endedSaveId?: string | null): Promise<void> {
    const playerId = this.engine.dataManager.getActivePlayerId();
    await this.engine.chronicles1991Engine.resetEnded1991Life(playerId, endedSaveId);
    this.activeSave = null;
    this.sortingDraftAnswers = {};
    this.justSortedSave = null;
    this.sortingRevealBeat = 1;
    this.saveSlots = await this.engine.chronicles1991Engine.listSaveSlots(playerId);
    this.screenMode = 'creator';
    this.activeSubTab = 'scene';
    this.setFeedback(
      'success',
      'Đã đặt lại kiếp sống cũ để khởi đầu mới. Gemini API Key và Sổ Lưu Niệm Tiền Kiếp vẫn được bảo toàn nguyên vẹn.'
    );
    this.render();
  }

  private async handleConfirmSorting(save: ChroniclesSaveState): Promise<void> {
    this.isBusy = true;
    this.render();
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.performSortingCeremony(
        playerId,
        save,
        this.sortingDraftAnswers,
        {
          allowAICall: this.sortingAllowAI,
          hallStore: this.hallStore,
        }
      );
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Không thể hoàn tất Lễ Phân Loại.');
        return;
      }
      this.activeSave = res.data.save;
      this.justSortedSave = res.data.save;
      this.sortingRevealBeat = 1;
      const houseName = HOUSE_LABELS_VI[res.data.sortingResult.assignedHouse].name;
      this.setFeedback('success', `Chiếc Mũ Phân Loại đã xướng tên bạn vào Nhà ${houseName}! (Kết quả đã khóa bất biến)`);
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private async handleLesson(save: ChroniclesSaveState, subjectId: HogwartsSubjectId): Promise<void> {
    this.isBusy = true;
    this.render();
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.attendSubjectLesson(playerId, save, subjectId);
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Không thể tham gia tiết học.');
        return;
      }
      this.activeSave = res.data;
      this.setFeedback('success', `Hoàn tất tiết học ${res.data.subjects[subjectId].nameVi}.`);
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private async handleHwOrExam(
    save: ChroniclesSaveState,
    subjectId: HogwartsSubjectId,
    mode: 'homework' | 'exam'
  ): Promise<void> {
    this.isBusy = true;
    this.render();
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.submitHomeworkOrExam(
        playerId,
        save,
        subjectId,
        mode
      );
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Thao tác thất bại.');
        return;
      }
      this.activeSave = res.data;
      this.setFeedback('success', mode === 'homework' ? 'Đã nộp bài tập.' : 'Đã hoàn thành bài kiểm tra.');
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private async handlePracticeSpell(save: ChroniclesSaveState, spellId: string): Promise<void> {
    this.isBusy = true;
    this.render();
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.practiceSpell(playerId, save, spellId);
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Không thể luyện phép.');
        return;
      }
      this.activeSave = res.data.save;
      this.setFeedback(res.data.succeeded ? 'success' : 'info', res.data.message);
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private async handleTravel(save: ChroniclesSaveState, locationId: string): Promise<void> {
    this.isBusy = true;
    this.render();
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.travelToLocation(playerId, save, locationId);
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Không thể di chuyển.');
        return;
      }
      this.activeSave = res.data;
      this.activeSubTab = 'scene';
      this.setFeedback('info', `Đã di chuyển tới ${this.engine.chronicles1991Engine.getLocationDef(locationId)?.name ?? locationId}.`);
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private async handleRelationshipAction(
    save: ChroniclesSaveState,
    npcId: string,
    action: 'befriend' | 'propose_crush' | 'end_crush'
  ): Promise<void> {
    this.isBusy = true;
    this.render();
    try {
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.chronicles1991Engine.updateRelationshipConsent(
        playerId,
        save,
        npcId,
        action
      );
      if (!res.ok || !res.data) {
        this.setFeedback('error', res.error || 'Không thể cập nhật quan hệ.');
        return;
      }
      this.activeSave = res.data;
      this.setFeedback('success', 'Đã cập nhật tiến trình quan hệ với nhân vật.');
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private async handleSyncSaveToServer(save: ChroniclesSaveState): Promise<void> {
    const res = await this.mpChronicles.syncSaveSlot(save);
    if (!res.ok || !res.data) {
      this.setFeedback('error', res.error || 'Đồng bộ máy chủ thất bại.');
    } else {
      this.setFeedback('success', `Đã đồng bộ bản lưu lên SQLite (v${res.data.version} · ${res.data.checksum}).`);
      this.serverOverview = await this.mpChronicles.fetchOverview();
    }
    this.render();
  }

  private async handleFetchServerOverview(stayOnMenu: boolean): Promise<void> {
    const ov = await this.mpChronicles.fetchOverview();
    if (!ov) {
      this.setFeedback('error', 'Không thể lấy trạng thái máy chủ lúc này.');
    } else {
      this.serverOverview = ov;
      this.setFeedback(
        'info',
        `Máy chủ SQLite v7 sẵn sàng: ${ov.canonEvents.length} sự kiện Canon 1991 · ${ov.recentDivergences.length} phân nhánh cộng đồng.`
      );
    }
    if (stayOnMenu || this.screenMode === 'play') {
      this.render();
    }
  }
}
