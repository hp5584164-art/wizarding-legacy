import {
  findOptionLabel,
  HAIR_COLOR_OPTIONS,
  HAIR_STYLE_OPTIONS,
  EYE_COLOR_OPTIONS,
  MAGIC_LINEAGE_OPTIONS,
  OUTFIT_OPTIONS,
  PRIVACY_LEVEL_OPTIONS,
  SOCIAL_STANDING_OPTIONS,
  VIBE_OPTIONS,
} from '../character/characterCatalog';
import { buildPublicProfile } from '../character/characterManager';
import type { WorldEngine } from '../engine/worldEngine';
import {
  buildHallRecordFromWizardCharacter,
  HallOfPastLivesStore,
} from '../pastLives/hallOfPastLivesStore';
import type { CharacterSecretEntry, WizardCharacter } from '../types/character';
import type { CharacterProgression } from '../types/progression';
import { renderCharacterPortraitHtml } from './characterPortrait';
import { CharacterProgressionRenderer } from './characterProgressionView';
import { HallOfPastLivesModal } from './hallOfPastLivesModal';

export interface CharacterProfileCallbacks {
  onStartNewCharacter: () => void;
  onOpenPastLives?: (characterId: string) => void;
}

export class CharacterProfileView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly callbacks: CharacterProfileCallbacks;
  private readonly progressionRenderer: CharacterProgressionRenderer;
  private readonly hallStore = new HallOfPastLivesStore();
  private readonly hallModal = new HallOfPastLivesModal();

  private characters: WizardCharacter[] = [];
  private progressionMap = new Map<string, CharacterProgression>();
  private selectedCharacterId: string | null = null;
  private viewMode: 'owner' | 'public' = 'owner';
  private ownerSection: 'identity' | 'progression' = 'identity';
  private isEditing = false;
  private showConcludePanel = false;
  private pendingDeleteId: string | null = null;
  private statusMsg: { tone: 'info' | 'success' | 'error'; text: string } | null = null;

  constructor(
    root: HTMLElement,
    engine: WorldEngine,
    callbacks: CharacterProfileCallbacks
  ) {
    this.root = root;
    this.engine = engine;
    this.callbacks = callbacks;
    this.progressionRenderer = new CharacterProgressionRenderer(engine);
  }

  async refreshList(selectId?: string): Promise<void> {
    const playerId = this.engine.dataManager.getActivePlayerId();
    const res = await this.engine.characterManager.listCharacters(playerId, playerId);
    if (res.ok && res.data) {
      this.characters = res.data;
      if (selectId) {
        this.selectedCharacterId = selectId;
      } else if (
        !this.selectedCharacterId ||
        !this.characters.some((c) => c.identity.characterId === this.selectedCharacterId)
      ) {
        this.selectedCharacterId = this.characters[0]?.identity.characterId ?? null;
      }
      const activeChar = this.getSelectedCharacter();
      if (activeChar) {
        this.engine.characterManager.syncCharacterToMemory(activeChar);
        await this.ensureActiveProgressionLoaded(activeChar);
      }
    } else {
      this.characters = [];
      this.statusMsg = {
        tone: 'error',
        text: res.error || 'Không thể tải danh sách nhân vật.',
      };
    }
    this.render();
  }

  private async ensureActiveProgressionLoaded(char: WizardCharacter): Promise<void> {
    const res = await this.engine.ensureCharacterProgression(char);
    if (res.ok && res.data) {
      this.progressionMap.set(char.identity.characterId, res.data);
    }
  }

  private getSelectedCharacter(): WizardCharacter | null {
    if (!this.selectedCharacterId) {
      return null;
    }
    return (
      this.characters.find((c) => c.identity.characterId === this.selectedCharacterId) ?? null
    );
  }

  private escapeHtml(str: string): string {
    return (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private renderSecretRow(label: string, entry: CharacterSecretEntry): string {
    if (!entry.text.trim()) {
      return '';
    }
    const privacyLabel = findOptionLabel(PRIVACY_LEVEL_OPTIONS, entry.privacyLevel);
    return `
      <div class="profile-secret-item">
        <div class="profile-secret-meta">
          <strong>${this.escapeHtml(label)}</strong>
          <span>${this.escapeHtml(privacyLabel)}</span>
        </div>
        <p>${this.escapeHtml(entry.text)}</p>
      </div>
    `;
  }

  private renderProfileDetail(char: WizardCharacter): string {
    if (this.viewMode === 'public') {
      const pub = buildPublicProfile(char);
      return `
        <div class="profile-detail-card">
          <div class="profile-hero">
            <div class="portrait-frame">
              ${renderCharacterPortraitHtml(pub.appearance, pub.fullName)}
            </div>
            <div class="profile-hero-info">
              <h3 class="profile-name">${this.escapeHtml(pub.fullName)}</h3>
              <p class="field-hint">
                Biệt danh: ${this.escapeHtml(pub.nickname || 'Không có')} ·
                Tuổi: ${pub.startingAge} · ${this.escapeHtml(pub.pronouns)}
              </p>
              <p class="field-hint">Quê quán: ${this.escapeHtml(pub.originRegion)}</p>
              <p class="field-hint">
                Xuất thân: ${this.escapeHtml(findOptionLabel(MAGIC_LINEAGE_OPTIONS, pub.backgroundPublicSummary.magicLineage))} ·
                ${this.escapeHtml(findOptionLabel(SOCIAL_STANDING_OPTIONS, pub.backgroundPublicSummary.socialStanding))}
              </p>
              <p class="field-hint">Trạng thái: Đang hoạt động · Ngày tạo: ${new Date(pub.createdAt).toLocaleDateString('vi-VN')}</p>
            </div>
          </div>

          <div class="profile-sections">
            <div class="profile-section-box">
              <h4>Ngoại hình &amp; Phong cách</h4>
              <p>
                Tóc ${this.escapeHtml(findOptionLabel(HAIR_STYLE_OPTIONS, pub.appearance.hairStyle))} (${this.escapeHtml(findOptionLabel(HAIR_COLOR_OPTIONS, pub.appearance.hairColor))}),
                mắt ${this.escapeHtml(findOptionLabel(EYE_COLOR_OPTIONS, pub.appearance.eyeColor))},
                trang phục ${this.escapeHtml(findOptionLabel(OUTFIT_OPTIONS, pub.appearance.outfitStyle))},
                phong thái ${this.escapeHtml(findOptionLabel(VIBE_OPTIONS, pub.appearance.overallVibe))}.
              </p>
            </div>
            <div class="profile-section-box">
              <h4>Tiểu sử công khai</h4>
              <p>${this.escapeHtml(pub.compiledBiography || 'Chưa công bố tiểu sử chi tiết.')}</p>
            </div>
            <div class="profile-section-box">
              <h4>Tính cách &amp; Sở thích</h4>
              <p><strong>Nét nổi bật:</strong> ${this.escapeHtml(pub.personalityPublicSummary.prominentTraits || '—')}</p>
              <p><strong>Sở thích:</strong> ${this.escapeHtml(pub.personalityPublicSummary.likes || '—')}</p>
              <p>${this.escapeHtml(pub.personalityPublicSummary.naturalDescription || '')}</p>
            </div>
            <div class="profile-section-box">
              <h4>Thông tin riêng tư &amp; Bí mật</h4>
              ${
                pub.publicHints.length > 0
                  ? pub.publicHints.map((h) => `<p>• Gợi ý mơ hồ: ${this.escapeHtml(h)}</p>`).join('')
                  : '<p class="field-hint">Mọi bí mật riêng tư đã được ẩn hoàn toàn trong chế độ xem công khai.</p>'
              }
            </div>
          </div>
        </div>
      `;
    }

    if (this.isEditing) {
      return `
        <form id="edit-profile-form" class="profile-detail-card">
          <h3 class="step-heading">Chỉnh Sửa Hồ Sơ Được Phép</h3>
          <p class="field-hint" style="margin-bottom: 12px;">
            Mọi chỉnh sửa đều được lưu cục bộ (không tốn quota AI) và ghi vào lịch sử thay đổi nhân vật.
          </p>
          <div class="creator-grid-2">
            <div class="creator-field">
              <label class="field-label" for="edit-fullname">Tên đầy đủ *</label>
              <input id="edit-fullname" class="creator-input" type="text" value="${this.escapeHtml(char.identity.fullName)}" />
            </div>
            <div class="creator-field">
              <label class="field-label" for="edit-nickname">Tên thường gọi</label>
              <input id="edit-nickname" class="creator-input" type="text" value="${this.escapeHtml(char.identity.nickname)}" />
            </div>
          </div>
          <div class="creator-field">
            <label class="field-label" for="edit-family">Hoàn cảnh gia đình *</label>
            <textarea id="edit-family" class="creator-textarea" rows="3">${this.escapeHtml(char.background.familyNote)}</textarea>
          </div>
          <div class="creator-field">
            <label class="field-label" for="edit-bio">Tiểu sử</label>
            <textarea id="edit-bio" class="creator-textarea" rows="4">${this.escapeHtml(char.past.compiledBiography)}</textarea>
          </div>
          <div class="creator-field">
            <label class="field-label" for="edit-likes">Sở thích</label>
            <input id="edit-likes" class="creator-input" type="text" value="${this.escapeHtml(char.personality.likes)}" />
          </div>
          <div class="creator-field">
            <label class="field-label" for="edit-personality">Mô tả tính cách tự nhiên</label>
            <textarea id="edit-personality" class="creator-textarea" rows="3">${this.escapeHtml(char.personality.naturalDescription)}</textarea>
          </div>
          <div class="creator-field">
            <label class="field-label" for="edit-secret">Bí mật cá nhân (Chỉ chủ nhân biết)</label>
            <textarea id="edit-secret" class="creator-textarea" rows="2">${this.escapeHtml(char.secrets.personalSecret.text)}</textarea>
          </div>
          <div class="modal-actions horizontal">
            <button type="button" id="cancel-edit-profile" class="btn btn-ghost btn-sm">Hủy chỉnh sửa</button>
            <button type="submit" class="btn btn-primary btn-sm">Lưu thay đổi hồ sơ</button>
          </div>
        </form>
      `;
    }

    const activeProgression = this.progressionMap.get(char.identity.characterId) ?? null;

    if (this.ownerSection === 'progression' && activeProgression) {
      return `
        <div class="profile-detail-card">
          ${this.progressionRenderer.renderHtml(char, activeProgression)}
        </div>
      `;
    }

    const secretsHtml = [
      this.renderSecretRow('Bí mật cá nhân', char.secrets.personalSecret),
      this.renderSecretRow('Bí mật gia đình', char.secrets.familySecret),
      this.renderSecretRow('Điều giấu kín', char.secrets.hiddenFromOthers),
      this.renderSecretRow('Sự thật chưa khám phá', char.secrets.undiscoveredTruth),
      this.renderSecretRow('Mục tiêu thầm kín', char.secrets.secretGoal),
    ]
      .filter(Boolean)
      .join('');

    return `
      <div class="profile-detail-card">
        <div class="profile-hero">
          <div class="portrait-frame">
            ${renderCharacterPortraitHtml(char.appearance, char.identity.fullName)}
          </div>
          <div class="profile-hero-info">
            <h3 class="profile-name">${this.escapeHtml(char.identity.fullName)}</h3>
            <p class="field-hint">
              ID: <span style="font-family:var(--font-mono)">${this.escapeHtml(char.identity.characterId)}</span>
            </p>
            <p class="field-hint">
              Biệt danh: ${this.escapeHtml(char.identity.nickname || 'Không có')} ·
              Tuổi: ${char.identity.startingAge} ·
              Ngày sinh: ${this.escapeHtml(char.identity.birthDate)}
            </p>
            <p class="field-hint">
              Giới tính: ${this.escapeHtml(char.identity.gender)} (${this.escapeHtml(char.identity.pronouns)}) ·
              Quê quán: ${this.escapeHtml(char.identity.originRegion)}
            </p>
            <p class="field-hint">
              Ngày tạo: ${new Date(char.identity.createdAt).toLocaleString('vi-VN')} ·
              Trạng thái: ${char.identity.status === 'active' ? 'Đang hoạt động' : char.identity.status}
            </p>
          </div>
        </div>

        <div class="profile-sections">
          <div class="profile-section-box">
            <h4>Xuất thân &amp; Gia đình</h4>
            <p>
              <strong>${this.escapeHtml(findOptionLabel(MAGIC_LINEAGE_OPTIONS, char.background.magicLineage))}</strong> —
              ${this.escapeHtml(findOptionLabel(SOCIAL_STANDING_OPTIONS, char.background.socialStanding))}
            </p>
            <p>${this.escapeHtml(char.background.familyNote)}</p>
          </div>

          <div class="profile-section-box">
            <h4>Tiểu sử &amp; Quá khứ</h4>
            <p>${this.escapeHtml(char.past.compiledBiography || char.past.memorableMemory || 'Chưa có tiểu sử tổng hợp.')}</p>
            ${char.past.turningEvent ? `<p class="field-hint" style="margin-top:6px;">Biến cố: ${this.escapeHtml(char.past.turningEvent)}</p>` : ''}
          </div>

          <div class="profile-section-box">
            <h4>Ngoại hình</h4>
            <p>
              Tóc ${this.escapeHtml(findOptionLabel(HAIR_STYLE_OPTIONS, char.appearance.hairStyle))} (${this.escapeHtml(findOptionLabel(HAIR_COLOR_OPTIONS, char.appearance.hairColor))}),
              mắt ${this.escapeHtml(findOptionLabel(EYE_COLOR_OPTIONS, char.appearance.eyeColor))},
              trang phục ${this.escapeHtml(findOptionLabel(OUTFIT_OPTIONS, char.appearance.outfitStyle))},
              phong thái ${this.escapeHtml(findOptionLabel(VIBE_OPTIONS, char.appearance.overallVibe))}.
            </p>
            ${char.appearance.customDescription ? `<p class="field-hint">${this.escapeHtml(char.appearance.customDescription)}</p>` : ''}
          </div>

          <div class="profile-section-box">
            <h4>Tính cách &amp; Sở thích</h4>
            <p><strong>Nét nổi bật:</strong> ${this.escapeHtml(char.personality.prominentTraits || '—')}</p>
            <p><strong>Điểm mạnh / Điểm yếu:</strong> ${this.escapeHtml(char.personality.strengths || '—')} / ${this.escapeHtml(char.personality.weaknesses || '—')}</p>
            <p><strong>Sở thích:</strong> ${this.escapeHtml(char.personality.likes || '—')}</p>
            <p><strong>Tham vọng &amp; Nỗi sợ:</strong> ${this.escapeHtml(char.personality.ambitions || '—')} · ${this.escapeHtml(char.personality.fears || '—')}</p>
            ${char.personality.naturalDescription ? `<p style="margin-top:6px;">${this.escapeHtml(char.personality.naturalDescription)}</p>` : ''}
          </div>

          <div class="profile-section-box">
            <h4>Bí mật riêng tư (Chế độ Chủ sở hữu)</h4>
            ${secretsHtml || '<p class="field-hint">Chưa có bí mật nào được ghi nhận.</p>'}
          </div>

          <div class="profile-section-box">
            <h4>Lịch sử thay đổi nhân vật (${char.history.length})</h4>
            <ul class="history-list">
              ${char.history
                .slice()
                .reverse()
                .map(
                  (h) =>
                    `<li><span>${new Date(h.timestamp).toLocaleString('vi-VN')}</span> — ${this.escapeHtml(h.summary)}</li>`
                )
                .join('')}
            </ul>
          </div>
        </div>
      </div>
    `;
  }

  render(): void {
    const selected = this.getSelectedCharacter();

    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="roster-heading">
        <div class="card-inner">
          <div class="creator-top-bar">
            <div>
              <h2 class="panel-heading" id="roster-heading">Hồ Sơ Phù Thủy Đã Tạo (${this.characters.length})</h2>
              <p class="panel-subtitle" style="margin-bottom: 0;">
                Quản lý nhiều nhân vật thuộc chủ sở hữu hiện tại, kiểm tra hiển thị công khai và lịch sử chỉnh sửa.
              </p>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center;">
              <button type="button" id="roster-hall-past-lives-btn" class="btn btn-ghost btn-sm" style="width: auto;">
                Sổ Tiền Kiếp (${this.hallStore.count()})
              </button>
              <button type="button" id="roster-new-char-btn" class="btn btn-primary btn-sm" style="width: auto;">
                + Tạo nhân vật mới
              </button>
            </div>
          </div>

          ${
            this.statusMsg
              ? `<div class="notification-box" data-tone="${this.statusMsg.tone}" style="margin-bottom: 14px;">${this.escapeHtml(this.statusMsg.text)}</div>`
              : ''
          }

          ${
            this.characters.length === 0
              ? `
            <div class="saved-panel" style="text-align: center; padding: 28px 16px;">
              <p style="color: var(--text-secondary); margin-bottom: 14px;">
                Bạn chưa hoàn tất nhân vật phù thủy nào. Hãy bắt đầu tạo nhân vật đầu tiên hoặc tiếp tục từ bản nháp.
              </p>
              <button type="button" id="empty-create-btn" class="btn btn-primary btn-sm" style="max-width: 260px;">
                Đi tới Trình Tạo Nhân Vật
              </button>
            </div>
          `
              : `
            <div class="roster-layout">
              <aside class="roster-sidebar" aria-label="Danh sách nhân vật">
                ${this.characters
                  .map(
                    (c) => `
                  <button
                    type="button"
                    class="roster-item-btn${c.identity.characterId === selected?.identity.characterId ? ' is-selected' : ''}"
                    data-select-char="${this.escapeHtml(c.identity.characterId)}"
                  >
                    <span class="roster-item-name">${this.escapeHtml(c.identity.fullName)}</span>
                    <span class="roster-item-meta">${c.identity.startingAge} tuổi · ${this.escapeHtml(c.identity.originRegion)}</span>
                  </button>`
                  )
                  .join('')}
              </aside>

              <div class="roster-main">
                ${
                  selected
                    ? `
                  <div class="profile-toolbar">
                    <div class="tab-bar">
                      <button type="button" id="mode-owner-btn" class="tab-btn" aria-selected="${this.viewMode === 'owner' ? 'true' : 'false'}">
                        Xem đầy đủ (Chủ sở hữu)
                      </button>
                      <button type="button" id="mode-public-btn" class="tab-btn" aria-selected="${this.viewMode === 'public' ? 'true' : 'false'}">
                        Xem chế độ Công khai (Ẩn bí mật)
                      </button>
                    </div>
                    <div class="profile-action-btns">
                      <button type="button" id="conclude-char-life-btn" class="btn btn-ghost btn-sm">
                        Khép lại kiếp này
                      </button>
                      <button type="button" id="edit-char-btn" class="btn btn-secondary btn-sm"${this.isEditing ? ' disabled' : ''}>
                        Chỉnh sửa
                      </button>
                      <button type="button" id="delete-char-btn" class="btn btn-danger btn-sm">
                        Xóa nhân vật
                      </button>
                    </div>
                  </div>

                  ${
                    this.viewMode === 'owner' && !this.isEditing
                      ? `
                    <div class="tab-bar profile-subtabs" role="tablist" aria-label="Phân mục hồ sơ nhân vật">
                      <button type="button" id="subtab-identity" class="tab-btn" role="tab" aria-selected="${this.ownerSection === 'identity' ? 'true' : 'false'}">
                        Danh tính &amp; Xuất thân
                      </button>
                      <button type="button" id="subtab-progression" class="tab-btn" role="tab" aria-selected="${this.ownerSection === 'progression' ? 'true' : 'false'}">
                        Chỉ số, Thiên phú &amp; Kỹ năng
                      </button>
                      <button type="button" id="subtab-past-lives" class="tab-btn" role="tab" aria-selected="false">
                        Tiền Kiếp &amp; Di Sản
                      </button>
                    </div>
                  `
                      : ''
                  }

                  ${
                    this.showConcludePanel
                      ? `
                    <form id="conclude-char-life-form" class="hall-conclude-box" style="margin-bottom: 14px;">
                      <h4 style="margin-bottom: 6px; color: var(--gold-bright);">Khép Lại Kiếp Sống Của "${this.escapeHtml(selected.identity.fullName)}"</h4>
                      <p class="field-hint" style="margin-bottom: 8px;">
                        Tự động ghi bản tóm tắt gọn nhẹ vào Sổ Tiền Kiếp (<code>wl_past_lives</code>) mà không tốn AI quota.
                      </p>
                      <div class="creator-grid-2" style="margin-bottom: 8px;">
                        <select id="conclude-char-kind" class="creator-input">
                          <option value="completed">Hoàn thành hành trình</option>
                          <option value="death">Tử vong / Biến cố nghiêm trọng</option>
                        </select>
                        <input id="conclude-char-house" class="creator-input" type="text" placeholder="Nhà / Học viện (ví dụ: Ravenclaw)" />
                      </div>
                      <input
                        id="conclude-char-cause"
                        class="creator-input"
                        type="text"
                        maxlength="160"
                        placeholder="Nguyên nhân hoặc dấu mốc kết thúc (tùy chọn)..."
                        style="margin-bottom: 10px;"
                      />
                      <div class="modal-actions horizontal">
                        <button type="button" id="cancel-conclude-char" class="btn btn-ghost btn-sm">Hủy</button>
                        <button type="submit" class="btn btn-primary btn-sm">Ghi Sổ &amp; Khép Lại Kiếp</button>
                      </div>
                    </form>
                  `
                      : ''
                  }

                  ${
                    this.pendingDeleteId === selected.identity.characterId
                      ? `
                    <div class="notification-box" data-tone="error" style="margin-bottom: 14px;">
                      <div style="margin-bottom: 8px;">
                        <strong>Xác nhận xóa vĩnh viễn "${this.escapeHtml(selected.identity.fullName)}"?</strong> Thao tác này không thể hoàn tác.
                      </div>
                      <div class="modal-actions horizontal">
                        <button type="button" id="cancel-del-char" class="btn btn-ghost btn-sm">Hủy</button>
                        <button type="button" id="confirm-del-char" class="btn btn-danger btn-sm">Xác nhận xóa</button>
                      </div>
                    </div>
                  `
                      : ''
                  }

                  ${this.renderProfileDetail(selected)}
                `
                    : ''
                }
              </div>
            </div>
          `
          }
        </div>
      </section>
    `;

    this.attachEvents();
  }

  private attachEvents(): void {
    this.root.querySelector('#roster-hall-past-lives-btn')?.addEventListener('click', () => {
      this.hallModal.openHall({
        store: this.hallStore,
        onChanged: () => this.render(),
      });
    });
    this.root.querySelector('#roster-new-char-btn')?.addEventListener('click', () => {
      this.callbacks.onStartNewCharacter();
    });
    this.root.querySelector('#empty-create-btn')?.addEventListener('click', () => {
      this.callbacks.onStartNewCharacter();
    });

    this.root.querySelector('#conclude-char-life-btn')?.addEventListener('click', () => {
      this.showConcludePanel = !this.showConcludePanel;
      this.pendingDeleteId = null;
      this.render();
    });
    this.root.querySelector('#cancel-conclude-char')?.addEventListener('click', () => {
      this.showConcludePanel = false;
      this.render();
    });
    this.root.querySelector('#conclude-char-life-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const selected = this.getSelectedCharacter();
      if (!selected) return;
      const kind = (this.root.querySelector('#conclude-char-kind') as HTMLSelectElement)?.value === 'death'
        ? 'death'
        : 'completed';
      const house = (this.root.querySelector('#conclude-char-house') as HTMLInputElement)?.value;
      const cause = (this.root.querySelector('#conclude-char-cause') as HTMLInputElement)?.value;
      const prog = this.progressionMap.get(selected.identity.characterId) ?? null;
      const summary = buildHallRecordFromWizardCharacter(selected, prog, {
        reasonKind: kind,
        house,
        causeOfEnd: cause,
      });
      const rec = this.hallStore.recordLifeEnd({
        id: `life_${selected.identity.characterId}`,
        ...summary,
      });
      this.showConcludePanel = false;
      this.statusMsg = {
        tone: 'success',
        text: `Đã ghi nhận "${rec.name}" vào Sổ Lưu Niệm Tiền Kiếp.`,
      };
      this.render();
      this.hallModal.openLifeEnded(rec, {
        store: this.hallStore,
        onChanged: () => this.render(),
        onStartNewLife: async () => {
          const playerId = this.engine.dataManager.getActivePlayerId();
          await this.engine.characterManager.deleteCharacter(
            playerId,
            selected.identity.ownerPlayerId,
            selected.identity.characterId
          );
          await this.refreshList();
          this.callbacks.onStartNewCharacter();
        },
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-select-char]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-select-char');
        if (id) {
          this.selectedCharacterId = id;
          this.isEditing = false;
          this.pendingDeleteId = null;
          const nextChar = this.getSelectedCharacter();
          if (nextChar) {
            this.engine.characterManager.syncCharacterToMemory(nextChar);
            await this.ensureActiveProgressionLoaded(nextChar);
          }
          this.render();
        }
      });
    });

    this.root.querySelector('#mode-owner-btn')?.addEventListener('click', () => {
      this.viewMode = 'owner';
      this.render();
    });
    this.root.querySelector('#mode-public-btn')?.addEventListener('click', () => {
      this.viewMode = 'public';
      this.isEditing = false;
      this.render();
    });

    this.root.querySelector('#subtab-identity')?.addEventListener('click', () => {
      this.ownerSection = 'identity';
      this.render();
    });
    this.root.querySelector('#subtab-progression')?.addEventListener('click', async () => {
      this.ownerSection = 'progression';
      const selected = this.getSelectedCharacter();
      if (selected && !this.progressionMap.has(selected.identity.characterId)) {
        await this.ensureActiveProgressionLoaded(selected);
      }
      this.render();
    });
    this.root.querySelector('#subtab-past-lives')?.addEventListener('click', () => {
      const selected = this.getSelectedCharacter();
      if (selected) {
        this.callbacks.onOpenPastLives?.(selected.identity.characterId);
      }
    });

    const selectedForProg = this.getSelectedCharacter();
    if (selectedForProg && this.viewMode === 'owner' && this.ownerSection === 'progression' && !this.isEditing) {
      const prog = this.progressionMap.get(selectedForProg.identity.characterId);
      if (prog) {
        this.progressionRenderer.attachEvents(this.root, selectedForProg, prog, () => {
          this.render();
        });
      }
    }

    this.root.querySelector('#edit-char-btn')?.addEventListener('click', () => {
      this.viewMode = 'owner';
      this.ownerSection = 'identity';
      this.isEditing = true;
      this.render();
    });

    this.root.querySelector('#cancel-edit-profile')?.addEventListener('click', () => {
      this.isEditing = false;
      this.render();
    });

    this.root.querySelector('#delete-char-btn')?.addEventListener('click', () => {
      const selected = this.getSelectedCharacter();
      if (selected) {
        this.pendingDeleteId = selected.identity.characterId;
        this.render();
      }
    });

    this.root.querySelector('#cancel-del-char')?.addEventListener('click', () => {
      this.pendingDeleteId = null;
      this.render();
    });

    this.root.querySelector('#confirm-del-char')?.addEventListener('click', async () => {
      const selected = this.getSelectedCharacter();
      if (!selected) return;
      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.characterManager.deleteCharacter(
        playerId,
        selected.identity.ownerPlayerId,
        selected.identity.characterId
      );
      this.pendingDeleteId = null;
      if (res.ok) {
        this.statusMsg = {
          tone: 'info',
          text: `Đã xóa nhân vật "${selected.identity.fullName}".`,
        };
        await this.refreshList();
      } else {
        this.statusMsg = {
          tone: 'error',
          text: res.error || 'Không thể xóa nhân vật.',
        };
        this.render();
      }
    });

    const editForm = this.root.querySelector('#edit-profile-form') as HTMLFormElement | null;
    editForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const selected = this.getSelectedCharacter();
      if (!selected) return;

      const fullName = (this.root.querySelector('#edit-fullname') as HTMLInputElement).value;
      const nickname = (this.root.querySelector('#edit-nickname') as HTMLInputElement).value;
      const familyNote = (this.root.querySelector('#edit-family') as HTMLTextAreaElement).value;
      const bio = (this.root.querySelector('#edit-bio') as HTMLTextAreaElement).value;
      const likes = (this.root.querySelector('#edit-likes') as HTMLInputElement).value;
      const personalityDesc = (
        this.root.querySelector('#edit-personality') as HTMLTextAreaElement
      ).value;
      const personalSecret = (
        this.root.querySelector('#edit-secret') as HTMLTextAreaElement
      ).value;

      const updated: WizardCharacter = {
        ...JSON.parse(JSON.stringify(selected)),
      };
      updated.identity.fullName = fullName.trim();
      updated.identity.nickname = nickname.trim();
      updated.background.familyNote = familyNote;
      updated.past.compiledBiography = bio;
      updated.personality.likes = likes;
      updated.personality.naturalDescription = personalityDesc;
      updated.secrets.personalSecret.text = personalSecret;

      const playerId = this.engine.dataManager.getActivePlayerId();
      const res = await this.engine.characterManager.updateCharacter(
        playerId,
        updated,
        'updated_identity',
        'Cập nhật thông tin hồ sơ phù thủy.'
      );

      if (!res.ok || !res.data) {
        this.statusMsg = {
          tone: 'error',
          text: res.error || 'Không thể lưu chỉnh sửa hồ sơ.',
        };
        this.render();
        return;
      }

      this.isEditing = false;
      this.statusMsg = {
        tone: 'success',
        text: 'Đã cập nhật hồ sơ và ghi vào lịch sử thay đổi.',
      };
      await this.refreshList(res.data.identity.characterId);
    });
  }
}
