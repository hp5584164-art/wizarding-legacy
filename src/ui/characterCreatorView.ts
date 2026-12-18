import {
  BUILD_OPTIONS,
  EYE_COLOR_OPTIONS,
  FACE_SHAPE_OPTIONS,
  findOptionLabel,
  GENDER_OPTIONS,
  HAIR_COLOR_OPTIONS,
  HAIR_STYLE_OPTIONS,
  HEIGHT_OPTIONS,
  MAGIC_LINEAGE_OPTIONS,
  MARK_OPTIONS,
  OUTFIT_OPTIONS,
  PRIVACY_LEVEL_OPTIONS,
  PRONOUN_OPTIONS,
  REGION_OPTIONS,
  SKIN_TONE_OPTIONS,
  SOCIAL_STANDING_OPTIONS,
  VIBE_OPTIONS,
} from '../character/characterCatalog';
import {
  createEmptyDraft,
  validateCompleteCharacter,
} from '../character/characterManager';
import {
  applyRandomizationToDraft,
  createNewSeedString,
} from '../character/characterRandomizer';
import type { WorldEngine } from '../engine/worldEngine';
import type {
  AIWriterTaskType,
  CharacterDraft,
  SecretPrivacyLevel,
  WizardCharacter,
  WizardStepIndex,
} from '../types/character';
import { renderCharacterPortraitHtml } from './characterPortrait';

const STEP_LABELS = [
  '1. Danh tính',
  '2. Ngoại hình',
  '3. Xuất thân',
  '4. Quá khứ',
  '5. Tính cách',
  '6. Bí mật & Xác nhận',
];

export interface CharacterCreatorCallbacks {
  onCharacterCreated: (character: WizardCharacter) => void;
  onExitToRoster: () => void;
}

export class CharacterCreatorView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly callbacks: CharacterCreatorCallbacks;

  private draft: CharacterDraft;
  private statusBanner: { tone: 'info' | 'success' | 'error' | 'loading'; text: string } | null = null;
  private aiProposal: {
    task: AIWriterTaskType;
    targetField: string;
    label: string;
    text: string;
  } | null = null;
  private isAiBusy = false;
  private showPreviewSheet = false;
  private pendingResetConfirm = false;

  constructor(
    root: HTMLElement,
    engine: WorldEngine,
    callbacks: CharacterCreatorCallbacks
  ) {
    this.root = root;
    this.engine = engine;
    this.callbacks = callbacks;
    this.draft = createEmptyDraft(this.engine.dataManager.getActivePlayerId());
  }

  async loadInitialDraft(): Promise<void> {
    const playerId = this.engine.dataManager.getActivePlayerId();
    const res = await this.engine.characterManager.loadDraft(playerId, playerId);
    if (res.ok && res.data) {
      this.draft = res.data;
      this.statusBanner = {
        tone: 'info',
        text: `Đã khôi phục bản nháp gần nhất (cập nhật lúc ${new Date(res.data.updatedAt).toLocaleTimeString('vi-VN')}).`,
      };
    } else {
      this.draft = createEmptyDraft(playerId);
      this.statusBanner = null;
    }
    this.render();
  }

  private async saveDraftNow(): Promise<void> {
    const playerId = this.engine.dataManager.getActivePlayerId();
    this.draft.ownerPlayerId = playerId;
    this.draft.data.identity.ownerPlayerId = playerId;
    const res = await this.engine.characterManager.saveDraft(playerId, this.draft);
    if (res.ok && res.data) {
      this.draft = res.data;
      this.statusBanner = {
        tone: 'success',
        text: 'Đã lưu bản nháp cục bộ (không tiêu tốn quota AI). Bạn có thể thoát và quay lại tiếp tục sau.',
      };
    } else {
      this.statusBanner = {
        tone: 'error',
        text: res.error || 'Không thể lưu bản nháp vào bộ nhớ thiết bị.',
      };
    }
    this.render();
  }

  private async handleFinalize(): Promise<void> {
    const validation = validateCompleteCharacter(this.draft.data);
    if (!validation.valid) {
      this.statusBanner = {
        tone: 'error',
        text: `Thiếu hoặc sai thông tin bắt buộc: ${validation.errors.join(' ')}`,
      };
      this.render();
      return;
    }

    const playerId = this.engine.dataManager.getActivePlayerId();
    const res = await this.engine.characterManager.finalizeCharacter(playerId, this.draft);
    if (!res.ok || !res.data) {
      this.statusBanner = {
        tone: 'error',
        text: res.error || 'Không thể hoàn tất tạo nhân vật.',
      };
      this.render();
      return;
    }

    this.draft = createEmptyDraft(playerId);
    this.aiProposal = null;
    this.showPreviewSheet = false;
    this.statusBanner = {
      tone: 'success',
      text: `Đã khai sinh phù thủy "${res.data.identity.fullName}" (ID: ${res.data.identity.characterId}).`,
    };
    this.callbacks.onCharacterCreated(res.data);
    this.render();
  }

  private async triggerAIWriter(
    task: AIWriterTaskType,
    targetField: string,
    label: string
  ): Promise<void> {
    if (this.isAiBusy) {
      return;
    }

    this.isAiBusy = true;
    this.statusBanner = {
      tone: 'loading',
      text: `Đang nhờ trí tuệ Gemini hỗ trợ "${label}" (chỉ gửi dữ liệu tối thiểu, không sửa nội dung gốc của bạn)...`,
    };
    this.render();

    const playerId = this.engine.dataManager.getActivePlayerId();
    const res = await this.engine.aiCharacterWriter.generateSuggestion(
      playerId,
      task,
      this.draft.data
    );

    this.isAiBusy = false;

    if (!res.ok) {
      this.statusBanner = {
        tone: 'error',
        text: `${res.error?.userTitle || 'AI tạm thời không phản hồi'}: ${res.error?.userMessage || ''} Toàn bộ nội dung bạn đã nhập vẫn được giữ nguyên.`,
      };
      this.render();
      return;
    }

    this.aiProposal = {
      task,
      targetField,
      label,
      text: res.text,
    };
    this.statusBanner = {
      tone: 'success',
      text: res.fromCache
        ? `Đã nhận đề xuất cho "${label}" từ bộ nhớ đệm (tiết kiệm quota). Hãy xem và chỉnh sửa trước khi áp dụng.`
        : `Đã nhận đề xuất cho "${label}". Bạn có thể chỉnh sửa bên dưới rồi chọn Áp dụng hoặc Bỏ qua.`,
    };
    this.render();
  }

  private applyProposal(mode: 'replace' | 'append'): void {
    if (!this.aiProposal) {
      return;
    }
    const text = this.aiProposal.text.trim();
    if (!text) {
      return;
    }

    const field = this.aiProposal.targetField;
    const d = this.draft.data;
    const merge = (cur: string): string =>
      mode === 'append' && cur.trim().length > 0 ? `${cur.trim()}\n\n${text}` : text;

    if (field === 'background.familyNote') {
      d.background.familyNote = merge(d.background.familyNote);
    } else if (field === 'past.compiledBiography') {
      d.past.compiledBiography = merge(d.past.compiledBiography);
    } else if (field === 'past.memorableMemory') {
      d.past.memorableMemory = merge(d.past.memorableMemory);
    } else if (field === 'personality.naturalDescription') {
      d.personality.naturalDescription = merge(d.personality.naturalDescription);
    } else if (field === 'secrets.personalSecret') {
      d.secrets.personalSecret.text = merge(d.secrets.personalSecret.text);
    }

    this.aiProposal = null;
    this.statusBanner = {
      tone: 'info',
      text: 'Đã đưa nội dung vào biểu mẫu. Nhớ bấm "Lưu bản nháp" hoặc hoàn tất để lưu lại.',
    };
    this.render();
  }

  private runRandomizer(mode: 'fill_empty_only' | 'full_unlocked'): void {
    const seedInput = this.root.querySelector('#wizard-seed-input') as HTMLInputElement | null;
    const seed = seedInput?.value.trim() || createNewSeedString();
    this.draft = applyRandomizationToDraft(this.draft, mode, seed);
    this.statusBanner = {
      tone: 'info',
      text:
        mode === 'fill_empty_only'
          ? `Đã gợi ý ngẫu nhiên vào các mục còn trống (Seed: ${this.draft.data.seedUsed}). Các mục đã nhập và đã khóa được giữ nguyên.`
          : `Đã tạo bộ nhân vật ngẫu nhiên theo Seed: ${this.draft.data.seedUsed} (các phần bạn đã khóa không bị ghi đè).`,
    };
    this.render();
  }

  private escapeHtml(str: string): string {
    return (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private renderSelectOptions(
    options: Array<{ value: string; label: string }>,
    selected: string
  ): string {
    return options
      .map(
        (opt) =>
          `<option value="${this.escapeHtml(opt.value)}"${opt.value === selected ? ' selected' : ''}>${this.escapeHtml(opt.label)}</option>`
      )
      .join('');
  }

  private renderSwatchSelector(
    fieldAttr: string,
    label: string,
    options: Array<{ value: string; label: string; swatchHex?: string }>,
    selected: string
  ): string {
    return `
      <div class="creator-field">
        <span class="field-label">${this.escapeHtml(label)}</span>
        <div class="swatch-grid">
          ${options
            .map(
              (opt) => `
              <button
                type="button"
                class="swatch-chip${opt.value === selected ? ' is-selected' : ''}"
                data-swatch-field="${fieldAttr}"
                data-swatch-value="${this.escapeHtml(opt.value)}"
                aria-pressed="${opt.value === selected ? 'true' : 'false'}"
              >
                ${opt.swatchHex ? `<span class="swatch-dot" style="background:${opt.swatchHex};"></span>` : ''}
                <span>${this.escapeHtml(opt.label)}</span>
              </button>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  private renderLockCheckbox(
    sectionKey: keyof CharacterDraft['lockedSections'],
    label: string
  ): string {
    const checked = this.draft.lockedSections[sectionKey];
    return `
      <label class="lock-toggle">
        <input type="checkbox" data-lock-section="${sectionKey}"${checked ? ' checked' : ''} />
        <span>Khóa "${this.escapeHtml(label)}" (không bị ghi đè khi tạo ngẫu nhiên)</span>
      </label>
    `;
  }

  private renderStepContent(): string {
    const d = this.draft.data;
    const step = this.draft.currentStep;

    if (step === 0) {
      return `
        <div class="step-header-row">
          <h3 class="step-heading">Bước 1: Danh Tính Phù Thủy</h3>
          ${this.renderLockCheckbox('identity', 'Danh tính')}
        </div>
        <div class="creator-grid-2">
          <div class="creator-field">
            <label class="field-label" for="id-fullname">Tên đầy đủ *</label>
            <input id="id-fullname" class="creator-input" type="text" maxlength="60" data-bind="identity.fullName" value="${this.escapeHtml(d.identity.fullName)}" placeholder="Ví dụ: Thiên Ân Vũ" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="id-nickname">Tên thường gọi / Biệt danh</label>
            <input id="id-nickname" class="creator-input" type="text" maxlength="40" data-bind="identity.nickname" value="${this.escapeHtml(d.identity.nickname)}" placeholder="Ví dụ: Ánh Trăng" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="id-birthdate">Ngày sinh *</label>
            <input id="id-birthdate" class="creator-input" type="date" data-bind="identity.birthDate" value="${this.escapeHtml(d.identity.birthDate)}" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="id-age">Tuổi khi bắt đầu *</label>
            <input id="id-age" class="creator-input" type="number" min="10" max="80" data-bind="identity.startingAge" value="${d.identity.startingAge}" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="id-gender">Giới tính</label>
            <select id="id-gender" class="creator-select" data-bind="identity.gender">
              ${this.renderSelectOptions(GENDER_OPTIONS, d.identity.gender)}
            </select>
          </div>
          <div class="creator-field">
            <label class="field-label" for="id-pronouns">Đại từ xưng hô</label>
            <select id="id-pronouns" class="creator-select" data-bind="identity.pronouns">
              ${this.renderSelectOptions(PRONOUN_OPTIONS, d.identity.pronouns)}
            </select>
          </div>
        </div>
        <div class="creator-field">
          <label class="field-label" for="id-region">Quốc tịch / Quê quán trong thế giới *</label>
          <select id="id-region" class="creator-select" data-bind="identity.originRegion">
            ${this.renderSelectOptions(REGION_OPTIONS, d.identity.originRegion)}
          </select>
        </div>
        <p class="field-hint">Mã định danh nhân vật (ID duy nhất): <span style="font-family:var(--font-mono)">${this.escapeHtml(d.identity.characterId)}</span></p>
      `;
    }

    if (step === 1) {
      return `
        <div class="step-header-row">
          <h3 class="step-heading">Bước 2: Ngoại Hình &amp; Chân Dung Trực Tiếp</h3>
          ${this.renderLockCheckbox('appearance', 'Ngoại hình')}
        </div>
        <p class="field-hint" style="margin-bottom: 12px;">
          Toàn bộ ngoại hình được dựng từ dữ liệu có sẵn theo phong cách anime-realistic fantasy — <strong>0 tốn quota AI</strong>.
        </p>
        <div class="appearance-split">
          <div class="portrait-preview-card">
            <div class="portrait-frame">
              ${renderCharacterPortraitHtml(d.appearance, d.identity.fullName || 'Chân dung xem trước')}
            </div>
            <div class="portrait-meta">
              <div><strong>${this.escapeHtml(d.identity.fullName || 'Phù thủy mới')}</strong></div>
              <div class="field-hint">
                ${this.escapeHtml(findOptionLabel(VIBE_OPTIONS, d.appearance.overallVibe))} ·
                ${this.escapeHtml(findOptionLabel(HEIGHT_OPTIONS, d.appearance.heightCategory))}
              </div>
            </div>
          </div>

          <div class="appearance-controls">
            <div class="creator-grid-2">
              <div class="creator-field">
                <label class="field-label" for="app-hair-style">Kiểu tóc</label>
                <select id="app-hair-style" class="creator-select" data-bind="appearance.hairStyle">
                  ${this.renderSelectOptions(HAIR_STYLE_OPTIONS, d.appearance.hairStyle)}
                </select>
              </div>
              <div class="creator-field">
                <label class="field-label" for="app-face">Hình dáng khuôn mặt</label>
                <select id="app-face" class="creator-select" data-bind="appearance.faceShape">
                  ${this.renderSelectOptions(FACE_SHAPE_OPTIONS, d.appearance.faceShape)}
                </select>
              </div>
              <div class="creator-field">
                <label class="field-label" for="app-height">Chiều cao</label>
                <select id="app-height" class="creator-select" data-bind="appearance.heightCategory">
                  ${this.renderSelectOptions(HEIGHT_OPTIONS, d.appearance.heightCategory)}
                </select>
              </div>
              <div class="creator-field">
                <label class="field-label" for="app-build">Vóc dáng</label>
                <select id="app-build" class="creator-select" data-bind="appearance.bodyBuild">
                  ${this.renderSelectOptions(BUILD_OPTIONS, d.appearance.bodyBuild)}
                </select>
              </div>
              <div class="creator-field">
                <label class="field-label" for="app-mark">Đặc điểm nhận dạng</label>
                <select id="app-mark" class="creator-select" data-bind="appearance.distinguishingMark">
                  ${this.renderSelectOptions(MARK_OPTIONS, d.appearance.distinguishingMark)}
                </select>
              </div>
              <div class="creator-field">
                <label class="field-label" for="app-outfit">Trang phục</label>
                <select id="app-outfit" class="creator-select" data-bind="appearance.outfitStyle">
                  ${this.renderSelectOptions(OUTFIT_OPTIONS, d.appearance.outfitStyle)}
                </select>
              </div>
            </div>

            <div class="creator-field">
              <label class="field-label" for="app-vibe">Phong cách tổng thể</label>
              <select id="app-vibe" class="creator-select" data-bind="appearance.overallVibe">
                ${this.renderSelectOptions(VIBE_OPTIONS, d.appearance.overallVibe)}
              </select>
            </div>

            ${this.renderSwatchSelector('appearance.hairColor', 'Màu tóc', HAIR_COLOR_OPTIONS, d.appearance.hairColor)}
            ${this.renderSwatchSelector('appearance.eyeColor', 'Màu mắt', EYE_COLOR_OPTIONS, d.appearance.eyeColor)}
            ${this.renderSwatchSelector('appearance.skinTone', 'Màu da', SKIN_TONE_OPTIONS, d.appearance.skinTone)}

            <div class="creator-field">
              <label class="field-label" for="app-desc">Ghi chú ngoại hình bổ sung (tùy chọn)</label>
              <textarea id="app-desc" class="creator-textarea" rows="2" data-bind="appearance.customDescription" placeholder="Ví dụ: Luôn đeo chiếc nhẫn bạc nhỏ ở ngón út...">${this.escapeHtml(d.appearance.customDescription)}</textarea>
            </div>
          </div>
        </div>
      `;
    }

    if (step === 2) {
      return `
        <div class="step-header-row">
          <h3 class="step-heading">Bước 3: Xuất Thân &amp; Gia Đình</h3>
          ${this.renderLockCheckbox('background', 'Xuất thân')}
        </div>
        <p class="field-hint" style="margin-bottom: 12px;">
          Xuất thân giúp định hình bối cảnh sống và liên hệ tương lai, không khóa cứng tính cách hay con đường phát triển của bạn.
        </p>
        <div class="creator-grid-2">
          <div class="creator-field">
            <label class="field-label" for="bg-lineage">Nguồn gốc gia đình *</label>
            <select id="bg-lineage" class="creator-select" data-bind="background.magicLineage">
              ${this.renderSelectOptions(MAGIC_LINEAGE_OPTIONS, d.background.magicLineage)}
            </select>
          </div>
          <div class="creator-field">
            <label class="field-label" for="bg-standing">Hoàn cảnh xã hội *</label>
            <select id="bg-standing" class="creator-select" data-bind="background.socialStanding">
              ${this.renderSelectOptions(SOCIAL_STANDING_OPTIONS, d.background.socialStanding)}
            </select>
          </div>
        </div>
        <div class="creator-field">
          <label class="field-label" for="bg-homeland">Mô tả nơi ở gia đình</label>
          <input id="bg-homeland" class="creator-input" type="text" data-bind="background.homelandDetail" value="${this.escapeHtml(d.background.homelandDetail)}" placeholder="Ví dụ: Ngôi nhà gỗ gần cảng biển sương mù..." />
        </div>
        <div class="creator-field">
          <label class="field-label" for="bg-family-note">Hoàn cảnh gia đình (tự viết hoặc dùng AI gợi ý) *</label>
          <textarea id="bg-family-note" class="creator-textarea" rows="4" data-bind="background.familyNote" placeholder="Kể về cha mẹ, người giám hộ, truyền thống gia đình hoặc biến cố của nhà bạn...">${this.escapeHtml(d.background.familyNote)}</textarea>
        </div>
        <div class="ai-helper-bar">
          <button type="button" class="btn btn-secondary btn-sm" data-ai-task="family_context" data-ai-field="background.familyNote" data-ai-label="Xây dựng hoàn cảnh gia đình"${this.isAiBusy ? ' disabled' : ''}>
            Nhờ Gemini gợi ý hoàn cảnh gia đình
          </button>
        </div>
      `;
    }

    if (step === 3) {
      return `
        <div class="step-header-row">
          <h3 class="step-heading">Bước 4: Quá Khứ &amp; Ký Ức</h3>
          ${this.renderLockCheckbox('past', 'Quá khứ')}
        </div>
        <div class="creator-grid-2">
          <div class="creator-field">
            <label class="field-label" for="past-place">Nơi lớn lên</label>
            <input id="past-place" class="creator-input" type="text" data-bind="past.upbringingPlace" value="${this.escapeHtml(d.past.upbringingPlace)}" placeholder="Ví dụ: Thị trấn ven sông..." />
          </div>
          <div class="creator-field">
            <label class="field-label" for="past-rel">Người thân quan trọng</label>
            <input id="past-rel" class="creator-input" type="text" data-bind="past.importantRelative" value="${this.escapeHtml(d.past.importantRelative)}" placeholder="Ví dụ: Bà ngoại, anh trai..." />
          </div>
          <div class="creator-field">
            <label class="field-label" for="past-inf">Người từng ảnh hưởng đến cuộc sống</label>
            <input id="past-inf" class="creator-input" type="text" data-bind="past.influentialPerson" value="${this.escapeHtml(d.past.influentialPerson)}" placeholder="Ví dụ: Ông chủ tiệm sách cũ..." />
          </div>
          <div class="creator-field">
            <label class="field-label" for="past-ach">Thành tựu trước đây</label>
            <input id="past-ach" class="creator-input" type="text" data-bind="past.pastAchievement" value="${this.escapeHtml(d.past.pastAchievement)}" placeholder="Ví dụ: Từng cứu một chú cú bị thương..." />
          </div>
          <div class="creator-field">
            <label class="field-label" for="past-pride">Điều tự hào</label>
            <input id="past-pride" class="creator-input" type="text" data-bind="past.pride" value="${this.escapeHtml(d.past.pride)}" placeholder="Ví dụ: Luôn giữ lời hứa..." />
          </div>
          <div class="creator-field">
            <label class="field-label" for="past-regret">Điều hối tiếc</label>
            <input id="past-regret" class="creator-input" type="text" data-bind="past.regret" value="${this.escapeHtml(d.past.regret)}" placeholder="Ví dụ: Từng nóng giận vô cớ..." />
          </div>
        </div>
        <div class="creator-field">
          <label class="field-label" for="past-memory">Kỷ niệm đáng nhớ</label>
          <textarea id="past-memory" class="creator-textarea" rows="3" data-bind="past.memorableMemory" placeholder="Kể lại khoảnh khắc phép thuật hoặc ký ức khó quên...">${this.escapeHtml(d.past.memorableMemory)}</textarea>
        </div>
        <div class="creator-field">
          <label class="field-label" for="past-event">Biến cố từng trải qua</label>
          <textarea id="past-event" class="creator-textarea" rows="2" data-bind="past.turningEvent" placeholder="Sự kiện đã thay đổi hướng đi cuộc đời bạn...">${this.escapeHtml(d.past.turningEvent)}</textarea>
        </div>
        <div class="creator-field">
          <label class="field-label" for="past-bio">Bản lý lịch / Tiểu sử tổng hợp</label>
          <textarea id="past-bio" class="creator-textarea" rows="4" data-bind="past.compiledBiography" placeholder="Bạn có thể tự viết hoặc bấm nút bên dưới để Gemini ghép các dữ kiện bạn đã chọn thành bản lý lịch hoàn chỉnh...">${this.escapeHtml(d.past.compiledBiography)}</textarea>
        </div>
        <div class="ai-helper-bar">
          <button type="button" class="btn btn-secondary btn-sm" data-ai-task="biography" data-ai-field="past.compiledBiography" data-ai-label="Viết tiểu sử nhân vật"${this.isAiBusy ? ' disabled' : ''}>
            Nhờ Gemini viết tiểu sử từ dữ kiện đã chọn
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-ai-task="expand_memory" data-ai-field="past.memorableMemory" data-ai-label="Mở rộng ký niệm quá khứ"${this.isAiBusy ? ' disabled' : ''}>
            Nhờ Gemini mở rộng ký ức
          </button>
        </div>
      `;
    }

    if (step === 4) {
      return `
        <div class="step-header-row">
          <h3 class="step-heading">Bước 5: Tính Cách &amp; Lý Tưởng</h3>
          ${this.renderLockCheckbox('personality', 'Tính cách')}
        </div>
        <div class="creator-grid-2">
          <div class="creator-field">
            <label class="field-label" for="per-traits">Tính cách nổi bật *</label>
            <input id="per-traits" class="creator-input" type="text" data-bind="personality.prominentTraits" value="${this.escapeHtml(d.personality.prominentTraits)}" placeholder="Ví dụ: Điềm đạm, tò mò, tinh tế" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="per-values">Giá trị cá nhân</label>
            <input id="per-values" class="creator-input" type="text" data-bind="personality.personalValues" value="${this.escapeHtml(d.personality.personalValues)}" placeholder="Ví dụ: Trung thực và tự do" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="per-str">Điểm mạnh</label>
            <input id="per-str" class="creator-input" type="text" data-bind="personality.strengths" value="${this.escapeHtml(d.personality.strengths)}" placeholder="Ví dụ: Quan sát tinh tế, kiên trì" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="per-weak">Điểm yếu</label>
            <input id="per-weak" class="creator-input" type="text" data-bind="personality.weaknesses" value="${this.escapeHtml(d.personality.weaknesses)}" placeholder="Ví dụ: Hay ôm việc một mình" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="per-likes">Sở thích</label>
            <input id="per-likes" class="creator-input" type="text" data-bind="personality.likes" value="${this.escapeHtml(d.personality.likes)}" placeholder="Ví dụ: Đọc sách cổ, trà ấm" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="per-dislikes">Điều không thích</label>
            <input id="per-dislikes" class="creator-input" type="text" data-bind="personality.dislikes" value="${this.escapeHtml(d.personality.dislikes)}" placeholder="Ví dụ: Sự giả dối" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="per-fears">Nỗi sợ</label>
            <input id="per-fears" class="creator-input" type="text" data-bind="personality.fears" value="${this.escapeHtml(d.personality.fears)}" placeholder="Ví dụ: Làm phụ lòng người thân" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="per-amb">Tham vọng</label>
            <input id="per-amb" class="creator-input" type="text" data-bind="personality.ambitions" value="${this.escapeHtml(d.personality.ambitions)}" placeholder="Ví dụ: Khám phá cổ ngữ thất truyền" />
          </div>
        </div>
        <div class="creator-field">
          <label class="field-label" for="per-stress">Cách phản ứng trước khó khăn</label>
          <input id="per-stress" class="creator-input" type="text" data-bind="personality.stressResponse" value="${this.escapeHtml(d.personality.stressResponse)}" placeholder="Ví dụ: Giữ im lặng để quan sát trước khi hành động" />
        </div>
        <div class="creator-field">
          <label class="field-label" for="per-nat">Mô tả tính cách bằng ngôn ngữ tự nhiên</label>
          <textarea id="per-nat" class="creator-textarea" rows="3" data-bind="personality.naturalDescription" placeholder="Viết tự do cách nhân vật của bạn suy nghĩ, nói chuyện và cư xử...">${this.escapeHtml(d.personality.naturalDescription)}</textarea>
        </div>
        <div class="ai-helper-bar">
          <button type="button" class="btn btn-secondary btn-sm" data-ai-task="personality" data-ai-field="personality.naturalDescription" data-ai-label="Diễn đạt tính cách tự nhiên"${this.isAiBusy ? ' disabled' : ''}>
            Nhờ Gemini diễn đạt tính cách
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-ai-task="depth_details" data-ai-field="personality.naturalDescription" data-ai-label="Đề xuất chi tiết chiều sâu"${this.isAiBusy ? ' disabled' : ''}>
            Nhờ Gemini gợi ý chi tiết chiều sâu
          </button>
        </div>
      `;
    }

    // Step 5 (Bước 6): Bí mật & Xác nhận
    const renderSecretField = (
      idPrefix: string,
      title: string,
      textBind: string,
      levelBind: string,
      entry: { text: string; privacyLevel: SecretPrivacyLevel },
      placeholder: string
    ): string => `
      <div class="secret-card">
        <div class="creator-grid-2">
          <div class="creator-field">
            <label class="field-label" for="${idPrefix}-text">${this.escapeHtml(title)}</label>
            <textarea id="${idPrefix}-text" class="creator-textarea" rows="2" data-bind="${textBind}" placeholder="${this.escapeHtml(placeholder)}">${this.escapeHtml(entry.text)}</textarea>
          </div>
          <div class="creator-field">
            <label class="field-label" for="${idPrefix}-level">Cấp độ riêng tư</label>
            <select id="${idPrefix}-level" class="creator-select" data-bind="${levelBind}">
              ${this.renderSelectOptions(PRIVACY_LEVEL_OPTIONS, entry.privacyLevel)}
            </select>
          </div>
        </div>
      </div>
    `;

    return `
      <div class="step-header-row">
        <h3 class="step-heading">Bước 6: Bí Mật &amp; Hoàn Tất Nhân Vật</h3>
        ${this.renderLockCheckbox('secrets', 'Bí mật')}
      </div>
      <p class="field-hint" style="margin-bottom: 12px;">
        Các mục ở cấp <strong>Chỉ chủ nhân biết</strong> hoặc <strong>Có thể tiết lộ trong tương lai</strong> sẽ bị ẩn hoàn toàn khỏi hồ sơ công khai và người chơi khác.
      </p>
      ${renderSecretField('sec-personal', 'Bí mật cá nhân', 'secrets.personalSecret.text', 'secrets.personalSecret.privacyLevel', d.secrets.personalSecret, 'Điều bạn giữ kín cho riêng mình...')}
      ${renderSecretField('sec-family', 'Bí mật gia đình', 'secrets.familySecret.text', 'secrets.familySecret.privacyLevel', d.secrets.familySecret, 'Bí mật truyền đời hoặc góc khuất gia tộc...')}
      ${renderSecretField('sec-hidden', 'Điều không muốn người khác biết', 'secrets.hiddenFromOthers.text', 'secrets.hiddenFromOthers.privacyLevel', d.secrets.hiddenFromOthers, 'Điểm yếu hoặc câu chuyện nhạy cảm...')}
      ${renderSecretField('sec-truth', 'Sự thật chưa được khám phá', 'secrets.undiscoveredTruth.text', 'secrets.undiscoveredTruth.privacyLevel', d.secrets.undiscoveredTruth, 'Sự thật ngay cả nhân vật cũng chưa biết hết...')}
      ${renderSecretField('sec-goal', 'Mục tiêu thầm kín', 'secrets.secretGoal.text', 'secrets.secretGoal.privacyLevel', d.secrets.secretGoal, 'Điều bạn âm thầm theo đuổi tại học viện...')}

      <div class="ai-helper-bar" style="margin-top: 10px;">
        <button type="button" class="btn btn-secondary btn-sm" data-ai-task="secret_suggestion" data-ai-field="secrets.personalSecret" data-ai-label="Tạo một bí mật phù hợp"${this.isAiBusy ? ' disabled' : ''}>
          Nhờ Gemini gợi ý 1 bí mật phù hợp
        </button>
      </div>
    `;
  }

  private renderPreviewModalHtml(): string {
    if (!this.showPreviewSheet) {
      return '';
    }
    const d = this.draft.data;
    const validation = validateCompleteCharacter(d);
    return `
      <div class="modal-backdrop" id="preview-sheet-modal" role="dialog" aria-modal="true" aria-label="Xem trước hồ sơ nhân vật">
        <div class="modal-dialog" style="max-width: 580px;">
          <div class="modal-header">
            <h3 class="modal-title">Xem Trước Hồ Sơ Nhân Vật</h3>
            <button type="button" id="close-preview-btn" class="modal-close-btn" aria-label="Đóng xem trước">✕</button>
          </div>
          <div class="profile-preview-body">
            <div class="profile-hero">
              <div class="portrait-frame small">
                ${renderCharacterPortraitHtml(d.appearance, d.identity.fullName || 'Xem trước')}
              </div>
              <div>
                <h4 style="color: var(--gold-bright); font-family: var(--font-display); font-size: 1.2rem;">
                  ${this.escapeHtml(d.identity.fullName || '(Chưa đặt tên)')}
                </h4>
                <p class="field-hint">
                  Biệt danh: ${this.escapeHtml(d.identity.nickname || 'Không có')} ·
                  Tuổi: ${d.identity.startingAge} ·
                  ${this.escapeHtml(d.identity.pronouns)}
                </p>
                <p class="field-hint">Quê quán: ${this.escapeHtml(d.identity.originRegion)}</p>
                <p class="field-hint">
                  Xuất thân: ${this.escapeHtml(findOptionLabel(MAGIC_LINEAGE_OPTIONS, d.background.magicLineage))} —
                  ${this.escapeHtml(findOptionLabel(SOCIAL_STANDING_OPTIONS, d.background.socialStanding))}
                </p>
              </div>
            </div>
            ${!validation.valid ? `<div class="notification-box" data-tone="error" style="margin-top: 12px;"><strong>Cần bổ sung trước khi hoàn tất:</strong> ${this.escapeHtml(validation.errors.join(' '))}</div>` : ''}
            <div class="preview-block">
              <strong>Gia đình:</strong> ${this.escapeHtml(d.background.familyNote || 'Chưa nhập')}
            </div>
            <div class="preview-block">
              <strong>Tiểu sử:</strong> ${this.escapeHtml(d.past.compiledBiography || d.past.memorableMemory || 'Chưa nhập')}
            </div>
            <div class="preview-block">
              <strong>Tính cách:</strong> ${this.escapeHtml(d.personality.naturalDescription || d.personality.prominentTraits || 'Chưa nhập')}
            </div>
          </div>
          <div class="modal-actions horizontal" style="margin-top: 16px;">
            <button type="button" id="close-preview-footer" class="btn btn-ghost btn-sm">Quay lại chỉnh sửa</button>
            <button type="button" id="confirm-from-preview" class="btn btn-primary btn-sm"${validation.valid ? '' : ' disabled'}>Xác nhận tạo nhân vật</button>
          </div>
        </div>
      </div>
    `;
  }

  render(): void {
    const progressPct = Math.round(((this.draft.currentStep + 1) / STEP_LABELS.length) * 100);

    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="creator-heading">
        <div class="card-inner">
          <div class="creator-top-bar">
            <div>
              <h2 class="panel-heading" id="creator-heading">Kiến Tạo Phù Thủy Mới</h2>
              <p class="panel-subtitle" style="margin-bottom: 0;">
                Tự thiết kế toàn bộ, nhận gợi ý ngẫu nhiên theo Seed hoặc nhờ Gemini biên tập tiểu sử.
              </p>
            </div>
            <button type="button" id="exit-to-roster-btn" class="btn btn-ghost btn-sm" style="width: auto;">
              Thoát về Hồ Sơ
            </button>
          </div>

          <!-- Thanh công cụ ngẫu nhiên theo Seed -->
          <div class="randomizer-toolbar">
            <div class="seed-input-wrap">
              <label class="field-label" for="wizard-seed-input" style="margin-bottom: 4px; font-size: 0.78rem;">Seed ngẫu nhiên (tùy chọn tái lập)</label>
              <input id="wizard-seed-input" class="creator-input" type="text" value="${this.escapeHtml(this.draft.data.seedUsed || '')}" placeholder="Để trống để tự sinh Seed..." />
            </div>
            <div class="randomizer-btns">
              <button type="button" id="rand-fill-empty-btn" class="btn btn-secondary btn-sm">Gợi ý phần trống</button>
              <button type="button" id="rand-full-btn" class="btn btn-secondary btn-sm">Tạo ngẫu nhiên toàn bộ</button>
              <button type="button" id="reset-draft-btn" class="btn btn-danger btn-sm">Làm mới bản nháp</button>
            </div>
          </div>

          ${
            this.pendingResetConfirm
              ? `
            <div class="notification-box" data-tone="error" style="margin-bottom: 14px;">
              <div style="margin-bottom: 8px;"><strong>Xác nhận làm mới?</strong> Toàn bộ bản nháp đang nhập sẽ bị xóa.</div>
              <div class="modal-actions horizontal">
                <button type="button" id="cancel-reset-btn" class="btn btn-ghost btn-sm">Giữ lại</button>
                <button type="button" id="confirm-reset-btn" class="btn btn-danger btn-sm">Xác nhận xóa bản nháp</button>
              </div>
            </div>
          `
              : ''
          }

          <!-- Thanh tiến trình -->
          <div class="wizard-progress-wrap" aria-label="Tiến trình tạo nhân vật">
            <div class="wizard-progress-meta">
              <span>${STEP_LABELS[this.draft.currentStep]}</span>
              <span>${progressPct}%</span>
            </div>
            <div class="wizard-progress-track">
              <div class="wizard-progress-fill" style="width: ${progressPct}%;"></div>
            </div>
            <div class="wizard-step-pills" role="tablist">
              ${STEP_LABELS.map(
                (lbl, idx) => `
                <button
                  type="button"
                  class="step-pill${idx === this.draft.currentStep ? ' is-active' : ''}"
                  data-step-goto="${idx}"
                >${lbl}</button>`
              ).join('')}
            </div>
          </div>

          ${
            this.statusBanner
              ? `<div class="notification-box" data-tone="${this.statusBanner.tone}" style="margin-bottom: 14px;">${this.escapeHtml(this.statusBanner.text)}</div>`
              : ''
          }

          ${
            this.aiProposal
              ? `
            <div class="ai-proposal-box">
              <div class="ai-proposal-header">
                <strong>Đề xuất từ Gemini (${this.escapeHtml(this.aiProposal.label)})</strong>
                <span class="field-hint">Bạn có thể sửa trực tiếp trước khi áp dụng</span>
              </div>
              <textarea id="ai-proposal-editor" class="creator-textarea" rows="4">${this.escapeHtml(this.aiProposal.text)}</textarea>
              <div class="ai-proposal-actions">
                <button type="button" id="ai-apply-replace" class="btn btn-primary btn-sm">Thay thế vào mục</button>
                <button type="button" id="ai-apply-append" class="btn btn-secondary btn-sm">Ghép thêm vào cuối</button>
                <button type="button" id="ai-discard" class="btn btn-ghost btn-sm">Bỏ qua</button>
              </div>
            </div>
          `
              : ''
          }

          <!-- Nội dung từng bước -->
          <div class="wizard-step-body">
            ${this.renderStepContent()}
          </div>

          <!-- Điều hướng cuối bước -->
          <div class="wizard-footer-nav">
            <button type="button" id="step-prev-btn" class="btn btn-ghost btn-sm"${this.draft.currentStep === 0 ? ' disabled' : ''}>
              Quay lại
            </button>
            <button type="button" id="save-draft-btn" class="btn btn-secondary btn-sm">
              Lưu bản nháp
            </button>
            <button type="button" id="preview-char-btn" class="btn btn-secondary btn-sm">
              Xem trước hồ sơ
            </button>
            ${
              this.draft.currentStep < 5
                ? `<button type="button" id="step-next-btn" class="btn btn-primary btn-sm">Tiếp tục</button>`
                : `<button type="button" id="finalize-char-btn" class="btn btn-primary btn-sm">Xác nhận tạo nhân vật</button>`
            }
          </div>
        </div>
      </section>
      ${this.renderPreviewModalHtml()}
    `;

    this.attachEvents();
  }

  private setNestedValue(path: string, value: string | number): void {
    const parts = path.split('.');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let cursor: any = this.draft.data;
    for (let i = 0; i < parts.length - 1; i += 1) {
      cursor = cursor[parts[i]];
      if (!cursor) {
        return;
      }
    }
    const lastKey = parts[parts.length - 1];
    cursor[lastKey] = value;
    this.draft.updatedAt = new Date().toISOString();
  }

  private attachEvents(): void {
    // Form bindings (không gọi AI khi nhập)
    this.root.querySelectorAll<HTMLElement>('[data-bind]').forEach((el) => {
      const path = el.getAttribute('data-bind');
      if (!path) return;
      const eventName = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(eventName, () => {
        const val =
          el instanceof HTMLInputElement && el.type === 'number'
            ? Number(el.value)
            : (el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
        this.setNestedValue(path, val);
        if (path.startsWith('appearance.') && el.tagName === 'SELECT') {
          this.render();
        }
      });
    });

    // Swatches ngoại hình (cập nhật chân dung tức thì, 0 quota)
    this.root.querySelectorAll<HTMLButtonElement>('[data-swatch-field]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const field = btn.getAttribute('data-swatch-field');
        const value = btn.getAttribute('data-swatch-value');
        if (field && value) {
          this.setNestedValue(field, value);
          this.render();
        }
      });
    });

    // Lock section checkboxes
    this.root.querySelectorAll<HTMLInputElement>('[data-lock-section]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const key = chk.getAttribute('data-lock-section') as keyof CharacterDraft['lockedSections'];
        if (key) {
          this.draft.lockedSections[key] = chk.checked;
        }
      });
    });

    // Step navigation
    this.root.querySelectorAll<HTMLButtonElement>('[data-step-goto]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-step-goto')) as WizardStepIndex;
        this.draft.currentStep = idx;
        this.render();
      });
    });

    this.root.querySelector('#step-prev-btn')?.addEventListener('click', () => {
      if (this.draft.currentStep > 0) {
        this.draft.currentStep = (this.draft.currentStep - 1) as WizardStepIndex;
        this.render();
      }
    });

    this.root.querySelector('#step-next-btn')?.addEventListener('click', () => {
      if (this.draft.currentStep < 5) {
        this.draft.currentStep = (this.draft.currentStep + 1) as WizardStepIndex;
        this.render();
      }
    });

    this.root.querySelector('#save-draft-btn')?.addEventListener('click', () => {
      void this.saveDraftNow();
    });

    this.root.querySelector('#finalize-char-btn')?.addEventListener('click', () => {
      void this.handleFinalize();
    });

    this.root.querySelector('#exit-to-roster-btn')?.addEventListener('click', () => {
      this.callbacks.onExitToRoster();
    });

    // Randomizer buttons
    this.root.querySelector('#rand-fill-empty-btn')?.addEventListener('click', () => {
      this.runRandomizer('fill_empty_only');
    });
    this.root.querySelector('#rand-full-btn')?.addEventListener('click', () => {
      this.runRandomizer('full_unlocked');
    });
    this.root.querySelector('#reset-draft-btn')?.addEventListener('click', () => {
      this.pendingResetConfirm = true;
      this.render();
    });
    this.root.querySelector('#cancel-reset-btn')?.addEventListener('click', () => {
      this.pendingResetConfirm = false;
      this.render();
    });
    this.root.querySelector('#confirm-reset-btn')?.addEventListener('click', async () => {
      const playerId = this.engine.dataManager.getActivePlayerId();
      await this.engine.characterManager.clearDraft(playerId);
      this.draft = createEmptyDraft(playerId);
      this.aiProposal = null;
      this.pendingResetConfirm = false;
      this.statusBanner = {
        tone: 'info',
        text: 'Đã làm mới toàn bộ bản nháp nhân vật.',
      };
      this.render();
    });

    // AI Character Writer buttons
    this.root.querySelectorAll<HTMLButtonElement>('[data-ai-task]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const task = btn.getAttribute('data-ai-task') as AIWriterTaskType;
        const field = btn.getAttribute('data-ai-field') || '';
        const label = btn.getAttribute('data-ai-label') || 'Hỗ trợ AI';
        void this.triggerAIWriter(task, field, label);
      });
    });

    // AI Proposal editor & actions
    const proposalEditor = this.root.querySelector('#ai-proposal-editor') as HTMLTextAreaElement | null;
    proposalEditor?.addEventListener('input', () => {
      if (this.aiProposal) {
        this.aiProposal.text = proposalEditor.value;
      }
    });
    this.root.querySelector('#ai-apply-replace')?.addEventListener('click', () => {
      this.applyProposal('replace');
    });
    this.root.querySelector('#ai-apply-append')?.addEventListener('click', () => {
      this.applyProposal('append');
    });
    this.root.querySelector('#ai-discard')?.addEventListener('click', () => {
      this.aiProposal = null;
      this.render();
    });

    // Preview Modal
    this.root.querySelector('#preview-char-btn')?.addEventListener('click', () => {
      this.showPreviewSheet = true;
      this.render();
    });
    this.root.querySelector('#close-preview-btn')?.addEventListener('click', () => {
      this.showPreviewSheet = false;
      this.render();
    });
    this.root.querySelector('#close-preview-footer')?.addEventListener('click', () => {
      this.showPreviewSheet = false;
      this.render();
    });
    this.root.querySelector('#confirm-from-preview')?.addEventListener('click', () => {
      void this.handleFinalize();
    });
  }
}
