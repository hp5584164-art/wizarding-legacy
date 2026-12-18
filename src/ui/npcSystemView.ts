import type { WorldEngine } from '../engine/worldEngine';
import { NPC_ACTIVITY_LABELS, NPC_GROUP_LABELS } from '../npc/npcCatalog';
import type { WizardCharacter } from '../types/character';
import type {
  NPCDynamicState,
  NPCEventHook,
  NPCMemoryContainer,
  NPCStaticProfile,
  PlayerDialogueAction,
  PublicNPCView,
} from '../types/npc';
import type { WorldTimeSnapshot } from '../types/worldMap';
import { getLocationById } from '../world/worldCatalog';
import { renderCharacterPortraitHtml } from './characterPortrait';

type NPCFilterMode =
  | 'all'
  | 'canon_hp'
  | 'original_wl'
  | 'students'
  | 'teachers_staff'
  | 'town_field'
  | 'same_location';

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface DialogueMessageItem {
  sender: 'player' | 'npc' | 'system';
  author: string;
  text: string;
  meta?: string;
}

export class NPCSystemView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly onNavigateToCreator: () => void;

  private characters: WizardCharacter[] = [];
  private activeCharacterId: string | null = null;
  private playerLocationId: string | null = null;
  private worldTime: WorldTimeSnapshot | null = null;
  private npcViews: PublicNPCView[] = [];

  private selectedNpcId: string | null = null;
  private filterMode: NPCFilterMode = 'all';
  private searchQuery = '';
  private useAIForDialogue = false;
  private showDebugInspector = false;
  private debugSnapshot: {
    profile: NPCStaticProfile | null;
    state: NPCDynamicState | null;
    memory: NPCMemoryContainer | null;
    eventHooks: NPCEventHook[];
  } | null = null;

  private dialogueHistoryByNpc: Record<string, DialogueMessageItem[]> = {};
  private statusBanner: { tone: 'info' | 'success' | 'error'; text: string } | null = null;
  private isBusy = false;

  constructor(
    root: HTMLElement,
    engine: WorldEngine,
    options: { onNavigateToCreator: () => void }
  ) {
    this.root = root;
    this.engine = engine;
    this.onNavigateToCreator = options.onNavigateToCreator;
  }

  async refreshView(selectCharId?: string, focusNpcId?: string): Promise<void> {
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
    this.worldTime = await this.engine.worldManager.getWorldTime();

    if (activeChar) {
      const worldStateRes = await this.engine.worldManager.ensureCharacterWorldState(
        playerId,
        activeChar
      );
      this.playerLocationId = worldStateRes.ok && worldStateRes.data
        ? worldStateRes.data.currentLocationId
        : null;

      await this.engine.npcManager.simulateWorldTick({
        playerLocationId: this.playerLocationId,
      });

      const listRes = await this.engine.npcManager.getPublicNPCViewsForCharacter(
        playerId,
        activeChar.identity.ownerPlayerId,
        activeChar.identity.characterId,
        this.playerLocationId
      );
      this.npcViews = listRes.ok && listRes.data ? listRes.data : [];

      if (focusNpcId && this.npcViews.some((n) => n.npcId === focusNpcId)) {
        this.selectedNpcId = focusNpcId;
      } else if (
        !this.selectedNpcId ||
        !this.npcViews.some((n) => n.npcId === this.selectedNpcId)
      ) {
        this.selectedNpcId = this.npcViews[0]?.npcId ?? null;
      }
    } else {
      this.playerLocationId = null;
      this.npcViews = [];
      this.selectedNpcId = null;
    }

    if (this.showDebugInspector && this.selectedNpcId) {
      this.debugSnapshot = await this.engine.npcManager.getDebugInspectorSnapshot(
        this.selectedNpcId
      );
    }

    this.render();
  }

  private getActiveCharacter(): WizardCharacter | null {
    if (!this.activeCharacterId) return null;
    return (
      this.characters.find((c) => c.identity.characterId === this.activeCharacterId) ?? null
    );
  }

  private getFilteredNpcs(): PublicNPCView[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.npcViews.filter((npc) => {
      if (this.filterMode === 'canon_hp' && npc.loreOrigin !== 'canon_hp') return false;
      if (this.filterMode === 'original_wl' && npc.loreOrigin === 'canon_hp') return false;
      if (this.filterMode === 'students' && npc.group !== 'student') return false;
      if (
        this.filterMode === 'teachers_staff' &&
        npc.group !== 'teacher' &&
        npc.group !== 'academy_staff'
      ) {
        return false;
      }
      if (
        this.filterMode === 'town_field' &&
        npc.group !== 'townsfolk' &&
        npc.group !== 'merchant' &&
        npc.group !== 'researcher' &&
        npc.group !== 'independent_wizard' &&
        npc.group !== 'organization_member'
      ) {
        return false;
      }
      if (
        this.filterMode === 'same_location' &&
        this.playerLocationId &&
        npc.currentLocationId !== this.playerLocationId
      ) {
        return false;
      }

      if (q) {
        const hay = `${npc.fullName} ${npc.nickname} ${npc.houseOrAffiliation} ${npc.roleTitle} ${npc.currentLocationName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  private renderDebugPanel(): string {
    if (!this.showDebugInspector || !this.debugSnapshot?.profile || !this.debugSnapshot.state) {
      return '';
    }
    const { profile, state, memory, eventHooks } = this.debugSnapshot;
    const scores = profile.personality.scores;
    const scoreEntries: Array<[string, number]> = [
      ['Hòa đồng', scores.sociability],
      ['Tự tin', scores.confidence],
      ['Tò mò', scores.curiosity],
      ['Đồng cảm', scores.empathy],
      ['Tham vọng', scores.ambition],
      ['Kiên nhẫn', scores.patience],
      ['Trung thực', scores.honesty],
      ['Cảnh giác', scores.cautiousness],
      ['Trung thành', scores.loyalty],
    ];

    return `
      <div class="ai-proposal-box" style="margin-top:14px;" aria-label="Bảng kiểm tra trí nhớ và quyết định NPC">
        <div class="ai-proposal-header">
          <strong>Kiểm Tra Trí Nhớ &amp; Bộ Não NPC [Chế độ Quản trị / Debug]</strong>
          <span class="field-hint">Tách biệt khỏi dữ liệu hiển thị công khai của người chơi</span>
        </div>
        <p class="field-hint" style="margin-bottom:8px;">
          <strong>Hiệu năng LOD:</strong> ${escapeHtml(state.performanceTier)} ·
          <strong>Thể lực:</strong> ${state.energy}/100 ·
          <strong>Cảm xúc:</strong> ${escapeHtml(state.emotion.currentEmotion)} (${state.emotion.emotionIntensity}/100, valence ${state.emotion.moodValence})
        </p>
        <p class="field-hint" style="margin-bottom:8px;">
          <strong>Lý do cảm xúc:</strong> ${escapeHtml(state.emotion.emotionCause)}
        </p>
        <p class="field-hint" style="margin-bottom:8px;">
          <strong>Bí mật gốc (ẩn với người chơi chưa tin cậy):</strong> ${escapeHtml(profile.secretText)}
        </p>

        <div class="npc-debug-grid">
          <div class="profile-section-box">
            <h4>Chỉ số Tính cách [1–100]</h4>
            <p class="field-hint">
              ${scoreEntries.map(([k, v]) => `${k}: <strong>${v}</strong>`).join(' · ')}
            </p>
            ${
              state.lastDecisionTrace
                ? `
              <h4 style="margin-top:10px;">Utility AI gần nhất</h4>
              <p class="field-hint">
                Chọn: <strong>${escapeHtml(NPC_ACTIVITY_LABELS[state.lastDecisionTrace.chosenAction])}</strong> tại ${escapeHtml(getLocationById(state.lastDecisionTrace.chosenLocationId)?.name || state.lastDecisionTrace.chosenLocationId)} (${escapeHtml(state.lastDecisionTrace.reason)})
              </p>
            `
                : ''
            }
            ${
              eventHooks.length > 0
                ? `<p class="field-hint" style="margin-top:6px; color:var(--gold-bright);">Event Hooks (Prompt 08): ${escapeHtml(eventHooks[eventHooks.length - 1].summary)}</p>`
                : ''
            }
          </div>

          <div class="profile-section-box">
            <h4>Ký ức Episodic (${memory?.episodic.length ?? 0}) &amp; Tóm tắt (${memory?.archivedSummaryCount ?? 0})</h4>
            <ul class="history-list">
              ${(memory?.episodic.slice(-5).reverse() ?? [])
                .map(
                  (m) =>
                    `<li><span>[${escapeHtml(m.tier)}]</span> ${escapeHtml(m.summary)} (nhớ lại ${m.recallCount} lần)</li>`
                )
                .join('')}
            </ul>
            <h4 style="margin-top:8px;">Tri thức Semantic (${memory?.semantic.length ?? 0})</h4>
            <ul class="history-list">
              ${(memory?.semantic.slice(0, 4) ?? [])
                .map((s) => `<li><span>${escapeHtml(s.topic)}:</span> ${escapeHtml(s.fact)}</li>`)
                .join('')}
            </ul>
          </div>
        </div>
      </div>
    `;
  }

  private renderSelectedNpcDetail(npc: PublicNPCView, activeChar: WizardCharacter): string {
    const portraitHtml = renderCharacterPortraitHtml(npc.appearance, npc.fullName);
    const chatItems = this.dialogueHistoryByNpc[npc.npcId] ?? [];
    const rel = npc.discovery.relationshipHook;
    const isSameLocation =
      this.playerLocationId !== null && npc.currentLocationId === this.playerLocationId;
    const originBadge =
      npc.loreOrigin === 'canon_hp'
        ? 'Nhân vật Harry Potter'
        : npc.loreOrigin === 'original_wl'
          ? 'Cư dân Wizarding Legacy'
          : 'NPC tạo từ Seed';

    return `
      <div class="profile-detail-card">
        <div class="profile-hero">
          <div class="portrait-frame small">${portraitHtml}</div>
          <div style="flex:1; min-width:0;">
            <div class="stat-row-head">
              <h3 class="profile-name" style="margin-bottom:0;">${escapeHtml(npc.fullName)}</h3>
              <span class="field-hint">${escapeHtml(originBadge)}</span>
            </div>
            <p class="field-hint" style="margin-top:4px;">
              ${escapeHtml(npc.roleTitle)} · ${escapeHtml(npc.houseOrAffiliation)} · ${npc.age} tuổi (${escapeHtml(npc.gender)})
            </p>
            <p style="font-size:0.88rem; color:var(--text-secondary); margin-top:6px;">
              ${escapeHtml(npc.publicBio)}
            </p>
            <div class="npc-live-status-row">
              <span><strong>Vị trí:</strong> ${escapeHtml(npc.currentLocationName)}${isSameLocation ? ' (Đang ở cùng bạn)' : ''}</span>
              <span><strong>Trạng thái:</strong> ${escapeHtml(NPC_ACTIVITY_LABELS[npc.currentActivity])}</span>
              <span><strong>Cảm xúc:</strong> ${escapeHtml(npc.currentEmotion)} · ${escapeHtml(npc.moodLabel)}</span>
            </div>
          </div>
        </div>

        <div class="profile-sections">
          <div class="profile-section-box">
            <div class="stat-row-head">
              <h4 style="margin-bottom:0;">Thông tin khám phá &amp; Quan hệ (Chuẩn bị Prompt 07)</h4>
              <span class="field-hint">${npc.discovery.met ? 'Đã gặp gỡ' : 'Chưa từng trò chuyện'}</span>
            </div>
            <p class="field-hint" style="margin-top:6px;">
              Quen biết: <strong>${rel.familiarity}/100</strong> ·
              Tin cậy: <strong>${rel.trust}/100</strong> ·
              Tình bạn nền tảng: <strong>${rel.friendshipLevel}/100</strong>
            </p>
            <div class="npc-privacy-grid">
              <div>
                <strong>Tính cách nổi bật:</strong>
                <span class="field-hint">
                  ${npc.visibleTraits ? escapeHtml(npc.visibleTraits.join(', ')) : 'Chưa khám phá — hãy trò chuyện để hiểu rõ hơn.'}
                </span>
              </div>
              <div>
                <strong>Sở thích:</strong>
                <span class="field-hint">
                  ${npc.visibleLikes ? escapeHtml(npc.visibleLikes.join(', ')) : 'Chưa khám phá.'}
                </span>
              </div>
              <div>
                <strong>Xuất thân &amp; Gia đình:</strong>
                <span class="field-hint">
                  ${npc.visibleBackground ? escapeHtml(npc.visibleBackground) : 'Chưa tiết lộ (cần thêm sự tin cậy).'}
                </span>
              </div>
              <div>
                <strong>Bí mật cá nhân:</strong>
                <span class="field-hint">
                  ${npc.visibleSecret ? escapeHtml(npc.visibleSecret) : 'Đang giữ kín (yêu cầu mức tin cậy cao).'}
                </span>
              </div>
            </div>
            ${
              npc.discovery.discoveredPersonalFacts.length > 0
                ? `<ul class="history-list" style="margin-top:8px;">${npc.discovery.discoveredPersonalFacts
                    .map((f) => `<li><span>Đã biết:</span> ${escapeHtml(f)}</li>`)
                    .join('')}</ul>`
                : ''
            }
          </div>

          <div class="profile-section-box" aria-label="Hội thoại tương tác với NPC">
            <div class="stat-row-head">
              <h4 style="margin-bottom:0;">Trò chuyện cùng ${escapeHtml(npc.nickname)} (vai ${escapeHtml(activeChar.identity.fullName)})</h4>
              <label class="lock-toggle" style="min-height:32px;">
                <input type="checkbox" id="npc-dialogue-use-ai"${this.useAIForDialogue ? ' checked' : ''} />
                <span>Dùng Gemini AI nếu sẵn sàng</span>
              </label>
            </div>
            <p class="field-hint" style="margin:4px 0 8px;">
              ${escapeHtml(npc.activityDetail)}${npc.isInterruptible ? '' : ' — Hiện nhân vật đang bận hoặc nghỉ ngơi.'}
            </p>

            <div class="npc-chat-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-npc-action="greet"${this.isBusy ? ' disabled' : ''}>
                Chào hỏi
              </button>
              <button type="button" class="btn btn-secondary btn-sm" data-npc-action="ask_lore"${this.isBusy ? ' disabled' : ''}>
                Hỏi chuyện khu vực
              </button>
              <button type="button" class="btn btn-primary btn-sm" data-npc-action="offer_help"${this.isBusy ? ' disabled' : ''}>
                Ngỏ ý giúp đỡ
              </button>
            </div>

            <form id="npc-custom-chat-form" class="npc-chat-form">
              <input
                type="text"
                id="npc-custom-chat-input"
                class="creator-input"
                placeholder="Nhập lời thoại hoặc câu hỏi dành cho ${escapeHtml(npc.nickname)}..."
                maxlength="220"
              />
              <button type="submit" class="btn btn-primary btn-sm" style="width:auto; min-width:96px;"${this.isBusy ? ' disabled' : ''}>
                Nói chuyện
              </button>
            </form>

            ${
              chatItems.length > 0
                ? `
              <div class="npc-chat-log">
                ${chatItems
                  .slice(-6)
                  .map(
                    (msg) => `
                  <div class="npc-chat-bubble is-${msg.sender}">
                    <div class="npc-chat-author">${escapeHtml(msg.author)}${msg.meta ? ` · <span>${escapeHtml(msg.meta)}</span>` : ''}</div>
                    <div>${escapeHtml(msg.text)}</div>
                  </div>
                `
                  )
                  .join('')}
              </div>
            `
                : `<p class="field-hint" style="margin-top:8px;">Chưa có hội thoại nào trong phiên này. Hãy chọn một hành động bên trên để bắt đầu làm quen.</p>`
            }
          </div>

          <div class="npc-two-col-meta">
            <div class="profile-section-box">
              <h4>Mục tiêu cá nhân (${npc.visibleGoals.length})</h4>
              <ul class="history-list">
                ${npc.visibleGoals
                  .map(
                    (g) =>
                      `<li><span>${escapeHtml(g.title)}</span> — ${g.progress}% (${g.status === 'completed' ? 'Hoàn thành' : 'Đang theo đuổi'})</li>`
                  )
                  .join('')}
              </ul>
            </div>

            <div class="profile-section-box">
              <h4>Lịch sinh hoạt trong ngày</h4>
              <ul class="history-list">
                ${npc.scheduleSummary
                  .slice(0, 6)
                  .map(
                    (s) =>
                      `<li><span>${escapeHtml(s.timeRange)} (${s.dayType === 'weekend' ? 'Cuối tuần' : s.dayType === 'weekday' ? 'Ngày học' : 'Hằng ngày'}):</span> ${escapeHtml(s.locationName)} — ${escapeHtml(s.description)}</li>`
                  )
                  .join('')}
              </ul>
            </div>
          </div>

          <div style="display:flex; justify-content:flex-end;">
            <button type="button" id="toggle-npc-debug-btn" class="btn btn-ghost btn-sm" style="width:auto;">
              ${this.showDebugInspector ? 'Ẩn Bảng Kiểm Tra Trí Nhớ [Debug]' : 'Mở Bảng Kiểm Tra Trí Nhớ &amp; Bộ Não [Debug]'}
            </button>
          </div>
          ${this.renderDebugPanel()}
        </div>
      </div>
    `;
  }

  render(): void {
    const activeChar = this.getActiveCharacter();
    const recoveryNotice = this.engine.npcManager.getRecoveryNotice();

    if (!activeChar || !this.worldTime) {
      this.root.innerHTML = `
        <section class="grimoire-card">
          <div class="card-inner" style="text-align:center; padding:28px 16px;">
            <h2 class="panel-heading">Hệ Thống NPC Sống &amp; Xã Hội Phù Thủy</h2>
            <p class="panel-subtitle">
              Hãy tạo ít nhất một nhân vật phù thủy trước khi gặp gỡ các nhân vật Harry Potter, giảng viên và cư dân trong thế giới.
            </p>
            <button type="button" id="npc-go-create-btn" class="btn btn-primary btn-sm" style="max-width:260px;">
              Tạo Nhân Vật Đầu Tiên
            </button>
          </div>
        </section>
      `;
      this.root.querySelector('#npc-go-create-btn')?.addEventListener('click', () => {
        this.onNavigateToCreator();
      });
      return;
    }

    const filtered = this.getFilteredNpcs();
    const selectedNpc =
      this.npcViews.find((n) => n.npcId === this.selectedNpcId) ??
      filtered[0] ??
      this.npcViews[0] ??
      null;
    if (selectedNpc) {
      this.selectedNpcId = selectedNpc.npcId;
    }

    const sameLocCount = this.playerLocationId
      ? this.npcViews.filter((n) => n.currentLocationId === this.playerLocationId).length
      : 0;

    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="npc-system-heading">
        <div class="card-inner">
          <div class="world-hud-bar">
            <div>
              <h2 class="panel-heading" id="npc-system-heading">Xã Hội Phù Thủy &amp; NPC Tự Chủ (${this.npcViews.length})</h2>
              <p class="field-hint">
                Đồng hồ thế giới: <strong>${escapeHtml(this.worldTime.formattedTime)}</strong> (${escapeHtml(this.worldTime.dayPhase)}) · ${escapeHtml(this.worldTime.formattedDate)}
              </p>
              <p class="field-hint">
                Vị trí của ${escapeHtml(activeChar.identity.nickname)}: <strong style="color:var(--gold-bright);">${escapeHtml(getLocationById(this.playerLocationId || '')?.name || 'Cổng Đá Khắc Cổ')}</strong> · Đang có <strong>${sameLocCount}</strong> NPC ở cùng địa điểm
              </p>
            </div>

            <div class="world-hud-controls">
              <select id="npc-char-select" class="creator-select" aria-label="Chọn nhân vật người chơi" style="min-width:165px;">
                ${this.characters
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.identity.characterId)}"${c.identity.characterId === activeChar.identity.characterId ? ' selected' : ''}>${escapeHtml(c.identity.fullName)}</option>`
                  )
                  .join('')}
              </select>
              <button type="button" id="npc-advance-time-btn" class="btn btn-secondary btn-sm" style="width:auto;"${this.isBusy ? ' disabled' : ''}>
                +2 Giờ Mô Phỏng NPC
              </button>
              <button type="button" id="npc-generate-seed-btn" class="btn btn-ghost btn-sm" style="width:auto;"${this.isBusy ? ' disabled' : ''}>
                + Tạo NPC Mới (Seed)
              </button>
            </div>
          </div>

          ${
            recoveryNotice
              ? `<div class="notification-box" data-tone="info" style="margin-bottom:10px;">${escapeHtml(recoveryNotice)}</div>`
              : ''
          }
          ${
            this.statusBanner
              ? `<div class="notification-box" data-tone="${this.statusBanner.tone}" style="margin-bottom:10px;">${escapeHtml(this.statusBanner.text)}</div>`
              : ''
          }

          <div class="npc-filter-toolbar">
            <input
              type="search"
              id="npc-search-input"
              class="creator-input"
              value="${escapeHtml(this.searchQuery)}"
              placeholder="Tìm tên NPC, nhà, vai trò hoặc vị trí..."
              aria-label="Tìm kiếm NPC"
            />
            <div class="branch-filter-bar" role="group" aria-label="Lọc nhóm NPC" style="margin-bottom:0;">
              ${(
                [
                  ['all', `Tất cả (${this.npcViews.length})`],
                  ['same_location', `Cùng nơi (${sameLocCount})`],
                  ['canon_hp', 'Harry Potter'],
                  ['original_wl', 'Nhân vật WL'],
                  ['students', 'Học sinh'],
                  ['teachers_staff', 'Giáo viên'],
                  ['town_field', 'Thị trấn & Lữ hành'],
                ] as Array<[NPCFilterMode, string]>
              )
                .map(
                  ([key, label]) => `
                <button type="button" class="step-pill${this.filterMode === key ? ' is-active' : ''}" data-npc-filter="${key}">
                  ${escapeHtml(label)}
                </button>
              `
                )
                .join('')}
            </div>
          </div>

          <div class="roster-layout" style="margin-top:14px;">
            <aside class="roster-sidebar npc-list-scroll" aria-label="Danh sách NPC">
              ${
                filtered.length > 0
                  ? filtered
                      .map((npc) => {
                        const selected = selectedNpc && npc.npcId === selectedNpc.npcId;
                        const hereTag =
                          this.playerLocationId && npc.currentLocationId === this.playerLocationId
                            ? ' · Gần bạn'
                            : '';
                        return `
                          <button type="button" class="roster-item-btn${selected ? ' is-selected' : ''}" data-select-npc="${escapeHtml(npc.npcId)}">
                            <span class="roster-item-name">${escapeHtml(npc.fullName)}</span>
                            <span class="roster-item-meta">${escapeHtml(NPC_GROUP_LABELS[npc.group])} · ${escapeHtml(npc.currentEmotion)}${hereTag}</span>
                            <span class="roster-item-meta">${escapeHtml(npc.currentLocationName)}</span>
                          </button>
                        `;
                      })
                      .join('')
                  : '<p class="field-hint">Không có NPC nào khớp bộ lọc hiện tại.</p>'
              }
            </aside>

            <div>
              ${selectedNpc ? this.renderSelectedNpcDetail(selectedNpc, activeChar) : '<p class="field-hint">Chọn một NPC ở danh sách bên cạnh để xem hồ sơ và trò chuyện.</p>'}
            </div>
          </div>
        </div>
      </section>
    `;

    this.attachEvents(activeChar, selectedNpc);
  }

  private async runInteraction(
    activeChar: WizardCharacter,
    npc: PublicNPCView,
    action: PlayerDialogueAction,
    playerMessage: string
  ): Promise<void> {
    if (this.isBusy) return;
    this.isBusy = true;
    this.render();

    const playerId = this.engine.dataManager.getActivePlayerId();
    const res = await this.engine.npcManager.interactWithNPC({
      npcId: npc.npcId,
      playerId,
      characterId: activeChar.identity.characterId,
      characterName: activeChar.identity.fullName,
      playerLocationId: this.playerLocationId || npc.currentLocationId,
      action,
      playerMessage,
      useAI: this.useAIForDialogue,
    });

    const list = this.dialogueHistoryByNpc[npc.npcId] ?? [];
    if (playerMessage.trim()) {
      list.push({
        sender: 'player',
        author: activeChar.identity.fullName,
        text: playerMessage.trim(),
      });
    } else {
      const labelMap: Record<PlayerDialogueAction, string> = {
        greet: 'Chào hỏi thân thiện',
        ask_lore: 'Hỏi thăm tin tức quanh đây',
        offer_help: 'Ngỏ ý sẵn sàng giúp đỡ',
        casual_chat: 'Trò chuyện',
        custom: 'Nói chuyện',
      };
      list.push({
        sender: 'player',
        author: activeChar.identity.fullName,
        text: `[${labelMap[action]}]`,
      });
    }

    list.push({
      sender: 'npc',
      author: npc.fullName,
      text: res.replyText,
      meta: res.usedAI ? 'Gemini AI' : 'Hội thoại cục bộ',
    });

    if (res.newlyDiscoveredFacts.length > 0) {
      list.push({
        sender: 'system',
        author: 'Ghi chú khám phá mới',
        text: res.newlyDiscoveredFacts.join(' '),
      });
    } else if (res.fallbackReason) {
      list.push({
        sender: 'system',
        author: 'Thông báo AI',
        text: res.fallbackReason,
      });
    }

    this.dialogueHistoryByNpc[npc.npcId] = list.slice(-12);
    this.isBusy = false;
    await this.refreshView(activeChar.identity.characterId, npc.npcId);
  }

  private attachEvents(
    activeChar: WizardCharacter,
    selectedNpc: PublicNPCView | null
  ): void {
    this.root.querySelector('#npc-char-select')?.addEventListener('change', async (e) => {
      const id = (e.target as HTMLSelectElement).value;
      this.statusBanner = null;
      await this.refreshView(id);
    });

    this.root.querySelector('#npc-advance-time-btn')?.addEventListener('click', async () => {
      if (this.isBusy) return;
      this.isBusy = true;
      this.render();
      await this.engine.worldManager.advanceWorldTimeMinutes(120);
      const tickRes = await this.engine.npcManager.simulateWorldTick({
        playerLocationId: this.playerLocationId,
      });
      this.statusBanner = {
        tone: 'success',
        text: `Đã mô phỏng ${tickRes.elapsedGameMinutes} phút thế giới cho ${tickRes.simulatedNpcs} lượt cập nhật NPC (${tickRes.npcInteractionsTriggered} cuộc trò chuyện NPC-với-NPC mới).`,
      };
      this.isBusy = false;
      await this.refreshView(activeChar.identity.characterId, this.selectedNpcId ?? undefined);
    });

    this.root.querySelector('#npc-generate-seed-btn')?.addEventListener('click', async () => {
      if (this.isBusy) return;
      this.isBusy = true;
      this.render();
      const created = await this.engine.npcManager.createSeededNPC();
      this.isBusy = false;
      if (created.ok && created.data) {
        this.statusBanner = {
          tone: 'success',
          text: `Đã tạo NPC mới bền vững: ${created.data.fullName} (${created.data.roleTitle}, seed ${created.data.seedUsed}).`,
        };
        await this.refreshView(activeChar.identity.characterId, created.data.npcId);
      } else {
        this.statusBanner = {
          tone: 'error',
          text: created.error || 'Không thể tạo NPC mới.',
        };
        this.render();
      }
    });

    this.root.querySelector('#npc-search-input')?.addEventListener('input', (e) => {
      this.searchQuery = (e.target as HTMLInputElement).value;
      this.render();
      const inp = this.root.querySelector('#npc-search-input') as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-npc-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-npc-filter') as NPCFilterMode | null;
        if (mode) {
          this.filterMode = mode;
          this.render();
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-select-npc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-select-npc');
        if (!id) return;
        this.selectedNpcId = id;
        if (this.showDebugInspector) {
          this.debugSnapshot = await this.engine.npcManager.getDebugInspectorSnapshot(id);
        }
        this.render();
      });
    });

    this.root.querySelector('#npc-dialogue-use-ai')?.addEventListener('change', (e) => {
      this.useAIForDialogue = (e.target as HTMLInputElement).checked;
    });

    this.root.querySelector('#toggle-npc-debug-btn')?.addEventListener('click', async () => {
      this.showDebugInspector = !this.showDebugInspector;
      if (this.showDebugInspector && selectedNpc) {
        this.debugSnapshot = await this.engine.npcManager.getDebugInspectorSnapshot(
          selectedNpc.npcId
        );
      }
      this.render();
    });

    if (selectedNpc) {
      this.root.querySelectorAll<HTMLButtonElement>('[data-npc-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const action = btn.getAttribute('data-npc-action') as PlayerDialogueAction;
          void this.runInteraction(activeChar, selectedNpc, action, '');
        });
      });

      this.root.querySelector('#npc-custom-chat-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = this.root.querySelector('#npc-custom-chat-input') as HTMLInputElement | null;
        const msg = input?.value.trim() ?? '';
        if (!msg) return;
        void this.runInteraction(activeChar, selectedNpc, 'custom', msg);
      });
    }
  }
}
