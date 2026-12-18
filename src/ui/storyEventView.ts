import type { WorldEngine } from '../engine/worldEngine';
import { MpStoryClient } from '../multiplayer/mpStoryClient';
import type { WizardCharacter } from '../types/character';
import {
  CANON_STATUS_LABELS,
  CHOICE_TYPE_LABELS,
  CONSEQUENCE_DISPLAY_LABELS,
  FLAG_SCOPE_LABELS,
  STORY_CATEGORY_LABELS,
  STORY_STATUS_LABELS,
  type CanonStorySceneView,
  type CanonStoryWorkspaceSnapshot,
  type StoryCategory,
} from '../types/canonStory';
import {
  CHOICE_CATEGORY_LABELS,
  EVENT_CATEGORY_LABELS,
  EVENT_STATE_LABELS,
  QUEST_CATEGORY_LABELS,
  QUEST_STATUS_LABELS,
  type PublicStoryWorkspaceSnapshot,
} from '../types/storyEvent';
import type { WorldTimeSnapshot } from '../types/worldMap';
import { getLocationById } from '../world/worldCatalog';

type StorySubTab = 'storylines' | 'canon_journal' | 'events' | 'quests' | 'arcs' | 'decisions';

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class StoryEventView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly mpStoryClient: MpStoryClient;
  private readonly onNavigateToCreator: () => void;

  private characters: WizardCharacter[] = [];
  private activeCharacterId: string | null = null;
  private workspace: PublicStoryWorkspaceSnapshot | null = null;
  private canonSnapshot: CanonStoryWorkspaceSnapshot | null = null;
  private activeSceneView: CanonStorySceneView | null = null;
  private selectedStorylineId: string | null = null;
  private pendingChoiceConfirmation: {
    storylineId: string;
    sceneId: string;
    choiceId: string;
    label: string;
    warning: string;
  } | null = null;
  private worldTime: WorldTimeSnapshot | null = null;

  private activeSubTab: StorySubTab = 'storylines';
  private categoryFilter: StoryCategory | 'ALL' = 'ALL';
  private questFilter: 'all' | 'active' | 'completed' | 'missed_failed' = 'all';
  private decisionPage = 1;
  private canonJournalPage = 1;
  private statusBanner: { tone: 'info' | 'success' | 'error'; text: string } | null = null;
  private isBusy = false;

  constructor(
    root: HTMLElement,
    engine: WorldEngine,
    options: { onNavigateToCreator: () => void }
  ) {
    this.root = root;
    this.engine = engine;
    this.mpStoryClient = new MpStoryClient(engine.multiplayerClient);
    this.onNavigateToCreator = options.onNavigateToCreator;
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

    this.worldTime = await this.engine.worldManager.getWorldTime();
    const activeChar = this.getActiveCharacter();

    if (activeChar) {
      await this.engine.ensureCharacterProgression(activeChar);
      await this.engine.worldManager.ensureCharacterWorldState(playerId, activeChar);
      const [snapRes, canonRes] = await Promise.all([
        this.engine.eventEngine.getPublicWorkspaceSnapshot({
          actorPlayerId: playerId,
          character: activeChar,
          decisionPage: this.decisionPage,
          decisionPageSize: 6,
        }),
        this.engine.canonStoryEngine.getWorkspaceSnapshot({
          actorPlayerId: playerId,
          character: activeChar,
          journalPage: this.canonJournalPage,
          journalPageSize: 6,
          categoryFilter: this.categoryFilter,
        }),
      ]);
      this.workspace = snapRes.ok && snapRes.data ? snapRes.data : null;
      this.canonSnapshot = canonRes.ok && canonRes.data ? canonRes.data : null;

      if (this.canonSnapshot) {
        if (
          !this.selectedStorylineId ||
          !this.canonSnapshot.storylines.some(
            (s) => s.def.storylineId === this.selectedStorylineId
          )
        ) {
          this.selectedStorylineId =
            this.canonSnapshot.storylines[0]?.def.storylineId ?? null;
        }
        if (this.selectedStorylineId) {
          const scRes = await this.engine.canonStoryEngine.getCurrentSceneView({
            actorPlayerId: playerId,
            character: activeChar,
            storylineId: this.selectedStorylineId,
          });
          this.activeSceneView = scRes.ok && scRes.data ? scRes.data : null;
        } else {
          this.activeSceneView = null;
        }
      }

      const recNotice =
        this.engine.canonStoryEngine.getRecoveryNotice() ||
        this.engine.eventEngine.getRecoveryNotice();
      if (recNotice && !this.statusBanner) {
        this.statusBanner = { tone: 'info', text: recNotice };
      }
    } else {
      this.workspace = null;
      this.canonSnapshot = null;
      this.activeSceneView = null;
    }

    this.render();
  }

  private getActiveCharacter(): WizardCharacter | null {
    if (!this.activeCharacterId) return null;
    return (
      this.characters.find((c) => c.identity.characterId === this.activeCharacterId) ??
      this.characters[0] ??
      null
    );
  }

  private render(): void {
    const activeChar = this.getActiveCharacter();
    if (!activeChar || !this.workspace || !this.canonSnapshot) {
      this.root.innerHTML = `
        <section class="grimoire-card">
          <div class="card-inner">
            <h2 class="panel-heading">Cốt Truyện Nguyên Tác, Phân Nhánh &amp; Hậu Quả</h2>
            <p class="panel-subtitle">
              Bạn cần tạo ít nhất một phù thủy để mở khóa Cốt Truyện Chính, Tuyến Truyện Cá Nhân, Hệ Thống Lựa Chọn và Nhật Ký Hậu Quả.
            </p>
            <button type="button" id="story-go-creator" class="btn btn-primary btn-sm" style="width:auto;">
              Tạo nhân vật ngay
            </button>
          </div>
        </section>
      `;
      this.root
        .querySelector('#story-go-creator')
        ?.addEventListener('click', () => this.onNavigateToCreator());
      return;
    }

    const ws = this.workspace;
    const cs = this.canonSnapshot;
    const activeEventsCount = ws.activeEvents.length;
    const activeQuestsCount = ws.quests.filter(
      (q) => q.status === 'active' || q.status === 'available'
    ).length;
    const unreadNotifs = ws.notifications.slice(0, 4);
    const mpConnected = this.engine.multiplayerClient.isAuthenticated();

    this.root.innerHTML = `
      <div class="story-shell">
        <section class="grimoire-card">
          <div class="card-inner">
            <div class="world-topbar">
              <div>
                <h2 class="panel-heading" style="margin-bottom:4px;">Cốt Truyện, Nhánh Lựa Chọn &amp; Hệ Quả Thế Giới</h2>
                <div class="canon-meta-line">
                  <span>${escapeHtml(this.worldTime?.formattedDate || '')} — ${escapeHtml(this.worldTime?.formattedTime || '')}</span>
                  <span>· Tuổi nhân vật: <strong class="tabular-nums">${cs.characterAge}</strong></span>
                  <span>· Danh tiếng: <strong class="tabular-nums">${ws.reputation}</strong></span>
                  <span>· Đồng bộ Multiplayer: <strong>${mpConnected ? 'Đang bật (Server Authoritative)' : 'Chế độ Đơn (Offline/Local)'}</strong></span>
                </div>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                <select id="story-char-select" class="input-field" style="width:auto; min-width:190px; padding:6px 10px;">
                  ${this.characters
                    .map(
                      (c) =>
                        `<option value="${escapeHtml(c.identity.characterId)}" ${c.identity.characterId === activeChar.identity.characterId ? 'selected' : ''}>${escapeHtml(c.identity.fullName)}</option>`
                    )
                    .join('')}
                </select>
                <button type="button" id="story-advance-2h" class="btn btn-ghost btn-sm canon-nav-btn" ${this.isBusy ? 'disabled' : ''}>
                  +2 Giờ Game
                </button>
                <button type="button" id="story-advance-1d" class="btn btn-ghost btn-sm canon-nav-btn" ${this.isBusy ? 'disabled' : ''}>
                  +1 Ngày (Catch-Up)
                </button>
              </div>
            </div>

            <div class="canon-kpi-grid" aria-label="Tổng quan tiến độ cốt truyện">
              <div class="canon-kpi-item">
                <span class="canon-kpi-label">Cốt truyện chính</span>
                <strong class="canon-kpi-val tabular-nums">${cs.dashboard.mainStoryProgressPercent}%</strong>
              </div>
              <div class="canon-kpi-item">
                <span class="canon-kpi-label">Tuyến đang theo</span>
                <strong class="canon-kpi-val tabular-nums">${cs.dashboard.activeStorylinesCount}</strong>
              </div>
              <div class="canon-kpi-item">
                <span class="canon-kpi-label">Hậu quả đang chờ</span>
                <strong class="canon-kpi-val tabular-nums">${cs.dashboard.unresolvedConsequencesCount}</strong>
              </div>
              <div class="canon-kpi-item">
                <span class="canon-kpi-label">Nhánh rẽ khỏi Canon</span>
                <strong class="canon-kpi-val tabular-nums">${cs.dashboard.divergedCount}</strong>
              </div>
            </div>

            ${
              this.statusBanner
                ? `<div class="status-banner ${this.statusBanner.tone}" style="margin-top:12px;"><div class="status-banner-content"><p class="status-banner-title">${escapeHtml(this.statusBanner.text)}</p></div></div>`
                : ''
            }

            ${
              unreadNotifs.length > 0
                ? `
                <div class="story-notif-strip" aria-label="Thông báo sự kiện">
                  ${unreadNotifs
                    .map(
                      (n) => `
                    <div class="story-notif-item">
                      <strong>${escapeHtml(n.title)}:</strong>
                      <span>${escapeHtml(n.detail)}</span>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              `
                : ''
            }

            <div class="canon-subtab-bar" style="margin-top:12px;">
              <button type="button" class="btn btn-sm canon-nav-btn ${this.activeSubTab === 'storylines' ? 'btn-primary' : 'btn-ghost'}" data-story-tab="storylines">
                Cốt Truyện &amp; Chương Hồi (${cs.storylines.length})
              </button>
              <button type="button" class="btn btn-sm canon-nav-btn ${this.activeSubTab === 'canon_journal' ? 'btn-primary' : 'btn-ghost'}" data-story-tab="canon_journal">
                Hậu Quả &amp; So Sánh Canon (${cs.journalTotalCount})
              </button>
              <button type="button" class="btn btn-sm canon-nav-btn ${this.activeSubTab === 'events' ? 'btn-primary' : 'btn-ghost'}" data-story-tab="events">
                Sự Kiện Động (${activeEventsCount})
              </button>
              <button type="button" class="btn btn-sm canon-nav-btn ${this.activeSubTab === 'quests' ? 'btn-primary' : 'btn-ghost'}" data-story-tab="quests">
                Nhiệm Vụ (${activeQuestsCount})
              </button>
              <button type="button" class="btn btn-sm canon-nav-btn ${this.activeSubTab === 'arcs' ? 'btn-primary' : 'btn-ghost'}" data-story-tab="arcs">
                Mạch Truyện &amp; Thế Giới
              </button>
              <button type="button" class="btn btn-sm canon-nav-btn ${this.activeSubTab === 'decisions' ? 'btn-primary' : 'btn-ghost'}" data-story-tab="decisions">
                Nhật Ký Sự Kiện (${ws.decisions.length})
              </button>
            </div>
          </div>
        </section>

        ${this.renderSubTabContent(ws, cs)}
      </div>
    `;

    this.bindEvents(activeChar);
  }

  private renderSubTabContent(
    ws: PublicStoryWorkspaceSnapshot,
    cs: CanonStoryWorkspaceSnapshot
  ): string {
    if (this.activeSubTab === 'storylines') {
      return this.renderCanonStorylinesTab(cs);
    }

    if (this.activeSubTab === 'canon_journal') {
      return this.renderCanonJournalAndConsequencesTab(cs);
    }

    if (this.activeSubTab === 'events') {
      return `
        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading" style="font-size:1.05rem;">Sự Kiện Đang Mở &amp; Giao Diện Lựa Chọn</h3>
            ${
              ws.activeEvents.length === 0
                ? '<p class="field-hint">Hiện chưa có sự kiện nào đang chờ xử lý. Hãy di chuyển trên bản đồ, trò chuyện với NPC hoặc đẩy đồng hồ thế giới.</p>'
                : ws.activeEvents
                    .map(({ event, choices }) => {
                      const locName = getLocationById(event.locationId)?.name || event.locationId;
                      const remainText =
                        event.expirationGameMinutes !== null && this.worldTime
                          ? `Còn ~${Math.max(0, Math.round((event.expirationGameMinutes - this.worldTime.totalGameMinutes) / 60))} giờ game`
                          : 'Không giới hạn thời gian';
                      const commProg =
                        event.scope === 'shared_world'
                          ? ws.communityProgress[event.eventId]
                          : null;

                      return `
                        <article class="story-event-card">
                          <div class="story-event-head">
                            <div>
                              <div class="canon-meta-line">
                                <strong>${escapeHtml(EVENT_CATEGORY_LABELS[event.category])}</strong>
                                <span>· ${escapeHtml(EVENT_STATE_LABELS[event.currentState])}</span>
                                ${event.scope === 'shared_world' ? '<span style="color:var(--gold-bright);">· Thế Giới Chung</span>' : ''}
                              </div>
                              <h4 style="margin:6px 0 4px; color:var(--gold-bright);">${escapeHtml(event.title)}</h4>
                              <div class="field-hint">Địa điểm: ${escapeHtml(locName)} · ${escapeHtml(remainText)}</div>
                            </div>
                            <button type="button" class="btn btn-ghost btn-sm story-ai-enrich-btn canon-nav-btn" data-event-id="${escapeHtml(event.eventId)}" ${this.isBusy ? 'disabled' : ''}>
                              Dẫn Chuyện AI (Tùy chọn)
                            </button>
                          </div>

                          <p style="margin:10px 0; line-height:1.55; color:var(--text-primary);">
                            ${escapeHtml(event.aiEnrichedDescription || event.description)}
                          </p>
                          ${
                            event.aiEnrichedDescription
                              ? `<div class="field-hint" style="margin-bottom:8px;">Nguồn dẫn chuyện: ${event.aiEnrichedUsedAI ? 'Gemini AI (đã kiểm tra schema)' : 'Dự phòng nội bộ (0 quota)'}</div>`
                              : ''
                          }

                          ${
                            commProg
                              ? `
                              <div class="story-comm-bar">
                                <div class="field-hint" style="margin-bottom:4px;">
                                  Tiến độ Cộng Đồng Chung: <strong class="tabular-nums">${commProg.totalScore} / ${commProg.targetScore}</strong>
                                  ${commProg.resolvedOutcome ? ` — ${escapeHtml(commProg.resolvedOutcome)}` : ''}
                                </div>
                                <div class="progress-track"><div class="progress-fill" style="width:${Math.min(100, Math.round((commProg.totalScore / commProg.targetScore) * 100))}%"></div></div>
                              </div>
                            `
                              : ''
                          }

                          <div class="story-choices-list">
                            ${choices
                              .map(
                                ({ def, executable, blockedReason }) => `
                              <button
                                type="button"
                                class="story-choice-btn ${executable ? '' : 'is-blocked'}"
                                data-event-id="${escapeHtml(event.eventId)}"
                                data-choice-id="${escapeHtml(def.choiceId)}"
                                ${!executable || this.isBusy ? 'disabled' : ''}
                              >
                                <div class="story-choice-top">
                                  <strong>[${escapeHtml(CHOICE_CATEGORY_LABELS[def.category])}]</strong>
                                  <span>${escapeHtml(def.label)}</span>
                                </div>
                                <div class="field-hint" style="margin-top:4px;">${escapeHtml(def.summaryHint)}</div>
                                ${
                                  !executable && blockedReason
                                    ? `<div class="field-hint" style="color:var(--err-accent); margin-top:3px;">Chưa đủ điều kiện: ${escapeHtml(blockedReason)}</div>`
                                    : ''
                                }
                              </button>
                            `
                              )
                              .join('')}
                          </div>
                        </article>
                      `;
                    })
                    .join('')
            }

            ${
              ws.pastEvents.length > 0
                ? `
                <h4 style="margin-top:18px; margin-bottom:8px; color:var(--text-secondary);">Sự Kiện Đã Khép Lại / Đã Bỏ Lỡ</h4>
                <div class="story-past-list">
                  ${ws.pastEvents
                    .slice(0, 8)
                    .map(
                      (ev) => `
                    <div class="story-past-row">
                      <span><strong>${escapeHtml(ev.title)}</strong></span>
                      <span class="field-hint">${escapeHtml(EVENT_STATE_LABELS[ev.currentState])}</span>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              `
                : ''
            }
          </div>
        </section>
      `;
    }

    if (this.activeSubTab === 'quests') {
      const filtered = ws.quests.filter((q) => {
        if (this.questFilter === 'active') return q.status === 'active' || q.status === 'available';
        if (this.questFilter === 'completed') return q.status === 'completed';
        if (this.questFilter === 'missed_failed') return q.status === 'missed' || q.status === 'failed';
        return q.status !== 'locked';
      });

      return `
        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading" style="font-size:1.05rem;">Nhật Ký Nhiệm Vụ</h3>
            <div class="npc-filter-row" style="margin-bottom:12px;">
              <button type="button" class="btn btn-sm canon-nav-btn ${this.questFilter === 'all' ? 'btn-primary' : 'btn-ghost'}" data-quest-filter="all">Đã mở khóa</button>
              <button type="button" class="btn btn-sm canon-nav-btn ${this.questFilter === 'active' ? 'btn-primary' : 'btn-ghost'}" data-quest-filter="active">Đang làm</button>
              <button type="button" class="btn btn-sm canon-nav-btn ${this.questFilter === 'completed' ? 'btn-primary' : 'btn-ghost'}" data-quest-filter="completed">Hoàn thành</button>
              <button type="button" class="btn btn-sm canon-nav-btn ${this.questFilter === 'missed_failed' ? 'btn-primary' : 'btn-ghost'}" data-quest-filter="missed_failed">Thất bại / Bỏ lỡ</button>
            </div>
            ${
              filtered.length === 0
                ? '<p class="field-hint">Chưa có nhiệm vụ nào trong mục này.</p>'
                : filtered
                    .map(
                      (q) => `
                  <article class="story-event-card">
                    <div class="canon-meta-line">
                      <strong>${escapeHtml(QUEST_CATEGORY_LABELS[q.category])}</strong>
                      <span>· ${escapeHtml(QUEST_STATUS_LABELS[q.status])}</span>
                    </div>
                    <h4 style="margin:6px 0 4px; color:var(--gold-bright);">${escapeHtml(q.title)}</h4>
                    <p style="font-size:0.9rem; color:var(--text-secondary); margin-bottom:8px;">${escapeHtml(q.description)}</p>
                    <ul style="margin:0 0 8px 18px; color:var(--text-primary); font-size:0.86rem;">
                      ${q.objectives
                        .map((o) => {
                          const done = q.completedObjectiveIds.includes(o.objectiveId);
                          return `<li>${done ? '[X]' : '[ ]'} ${escapeHtml(o.description)} ${o.alternativeGroup ? '<em style="color:var(--text-muted);">(lối đi thay thế)</em>' : ''}</li>`;
                        })
                        .join('')}
                    </ul>
                    <div class="field-hint">Phần thưởng: ${escapeHtml(q.rewardSummary)}</div>
                    ${q.resolutionWay ? `<div class="field-hint" style="color:var(--ok-accent);">Kết quả: ${escapeHtml(q.resolutionWay)}</div>` : ''}
                  </article>
                `
                    )
                    .join('')
            }
          </div>
        </section>
      `;
    }

    if (this.activeSubTab === 'arcs') {
      return `
        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading" style="font-size:1.05rem;">Đồ Thị Tuyến Truyện &amp; Trạng Thái Thế Giới</h3>
            <div class="npc-two-col-meta" style="margin-bottom:16px;">
              <div class="story-event-card" style="margin-bottom:0;">
                <h4 style="color:var(--gold-bright); margin-bottom:6px;">Thế Giới Cá Nhân (Personal State)</h4>
                <div class="field-hint">
                  ${
                    Object.keys(ws.personalWorldFlags).length === 0
                      ? 'Chưa có biến động cá nhân.'
                      : Object.entries(ws.personalWorldFlags)
                          .map(([k, v]) => `<div>• <code>${escapeHtml(k)}</code>: <strong>${escapeHtml(String(v))}</strong></div>`)
                          .join('')
                  }
                </div>
              </div>
              <div class="story-event-card" style="margin-bottom:0;">
                <h4 style="color:var(--gold-bright); margin-bottom:6px;">Thế Giới Chung (Shared World State)</h4>
                <div class="field-hint">
                  ${Object.entries(ws.sharedWorldFlags)
                    .map(([k, v]) => `<div>• <code>${escapeHtml(k)}</code>: <strong>${escapeHtml(String(v))}</strong></div>`)
                    .join('')}
                </div>
              </div>
            </div>

            ${ws.storyArcs
              .map(
                (arc) => `
              <article class="story-event-card">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                  <h4 style="color:var(--gold-bright); margin:0;">${escapeHtml(arc.title)}</h4>
                  <span class="field-hint">${arc.status === 'concluded' ? 'Đã mở kết cục' : arc.status === 'in_progress' ? 'Đang tiến triển' : 'Chưa bắt đầu'}</span>
                </div>
                <p style="font-size:0.88rem; color:var(--text-secondary); margin:6px 0;">${escapeHtml(arc.description)}</p>
                <div class="field-hint">Nút truyện đã qua: ${arc.discoveredNodes.length > 0 ? escapeHtml(arc.discoveredNodes.join(' -> ')) : 'Chưa khám phá'}</div>
                ${arc.unlockedEnding ? `<div class="field-hint" style="color:var(--ok-accent); margin-top:4px;">Kết cục: ${escapeHtml(arc.unlockedEnding)}</div>` : ''}
              </article>
            `
              )
              .join('')}
          </div>
        </section>
      `;
    }

    // decisions (Prompt 08)
    return `
      <section class="grimoire-card">
        <div class="card-inner">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
            <h3 class="panel-heading" style="font-size:1.05rem; margin:0;">Nhật Ký Quyết Định Sự Kiện Động</h3>
            <div style="display:flex; gap:6px;">
              <button type="button" id="dec-prev-page" class="btn btn-ghost btn-sm canon-nav-btn" ${this.decisionPage <= 1 ? 'disabled' : ''}>Trang trước</button>
              <span class="field-hint tabular-nums" style="align-self:center;">Trang ${this.decisionPage}</span>
              <button type="button" id="dec-next-page" class="btn btn-ghost btn-sm canon-nav-btn" ${ws.decisions.length < 6 ? 'disabled' : ''}>Trang sau</button>
            </div>
          </div>
          ${
            ws.decisions.length === 0
              ? '<p class="field-hint">Chưa có quyết định sự kiện nào được ghi lại.</p>'
              : ws.decisions
                  .map(
                    (d) => `
                <article class="story-event-card">
                  <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                    <strong style="color:var(--gold-bright);">${escapeHtml(d.eventTitle)}</strong>
                    <span class="field-hint">${escapeHtml(CHOICE_CATEGORY_LABELS[d.choiceCategory])}</span>
                  </div>
                  <div style="margin:6px 0; font-size:0.9rem;">Lựa chọn: <strong>${escapeHtml(d.choiceLabel)}</strong></div>
                  ${d.involvedNpcNames.length > 0 ? `<div class="field-hint">Nhân vật liên quan: ${escapeHtml(d.involvedNpcNames.join(', '))}</div>` : ''}
                  ${d.immediateOutcomes.length > 0 ? `<div class="field-hint" style="margin-top:4px;">• Tức thời: ${escapeHtml(d.immediateOutcomes.join(' | '))}</div>` : ''}
                  ${d.manifestedOutcomes.length > 0 ? `<div class="field-hint" style="color:var(--gold-primary);">• Hậu quả về sau: ${escapeHtml(d.manifestedOutcomes.join(' | '))}</div>` : ''}
                  ${d.unresolvedThreadsCount > 0 ? `<div class="field-hint">Còn ${d.unresolvedThreadsCount} hệ quả đang âm thầm chuyển biến...</div>` : ''}
                  ${d.worldFlagChangesSummary.length > 0 ? `<div class="field-hint">Biến đổi trạng thái: ${escapeHtml(d.worldFlagChangesSummary.join('; '))}</div>` : ''}
                </article>
              `
                  )
                  .join('')
          }
        </div>
      </section>
    `;
  }

  private renderCanonStorylinesTab(cs: CanonStoryWorkspaceSnapshot): string {
    const categories: Array<{ id: StoryCategory | 'ALL'; label: string }> = [
      { id: 'ALL', label: 'Tất cả' },
      { id: 'MAIN_STORY', label: 'Cốt Truyện Chính' },
      { id: 'PERSONAL_STORY', label: 'Cá Nhân' },
      { id: 'MYSTERY_STORY', label: 'Bí Ẩn' },
      { id: 'HISTORICAL_STORY', label: 'Lịch Sử Canon' },
      { id: 'CHARACTER_STORY', label: 'Nhân Vật' },
      { id: 'SOCIAL_STORY', label: 'Xã Hội' },
      { id: 'WORLD_EVENT_STORY', label: 'Thế Giới Chung' },
    ];

    const sceneView = this.activeSceneView;
    const selectedMeta = cs.storylines.find(
      (s) => s.def.storylineId === this.selectedStorylineId
    );

    return `
      <section class="grimoire-card">
        <div class="card-inner">
          <div class="canon-filter-row" role="group" aria-label="Lọc theo phân loại cốt truyện">
            ${categories
              .map(
                (cat) => `
              <button
                type="button"
                class="btn btn-sm canon-nav-btn ${this.categoryFilter === cat.id ? 'btn-primary' : 'btn-ghost'}"
                data-canon-cat="${cat.id}"
              >${escapeHtml(cat.label)}</button>
            `
              )
              .join('')}
          </div>

          <div class="canon-workspace-grid">
            <div class="canon-story-list" aria-label="Danh sách tuyến truyện">
              ${
                cs.storylines.length === 0
                  ? '<p class="field-hint">Không có tuyến truyện nào trong bộ lọc này.</p>'
                  : cs.storylines
                      .map(({ def, progress, prerequisitesMet }) => {
                        const isSel = def.storylineId === this.selectedStorylineId;
                        const worldEntry = cs.worldStoryStates[def.storylineId];
                        return `
                        <button
                          type="button"
                          class="canon-story-item ${isSel ? 'is-selected' : ''}"
                          data-select-storyline="${escapeHtml(def.storylineId)}"
                        >
                          <div class="canon-meta-line">
                            <strong>${escapeHtml(STORY_CATEGORY_LABELS[def.category])}</strong>
                            <span>· ${escapeHtml(STORY_STATUS_LABELS[progress.status])}</span>
                            ${progress.divergedFromCanon ? '<span style="color:var(--gold-bright);">· Đã rẽ nhánh</span>' : ''}
                          </div>
                          <div class="canon-story-item-title">${escapeHtml(def.title)}</div>
                          <div class="field-hint">${escapeHtml(def.subtitle)}</div>
                          ${
                            !prerequisitesMet && progress.status === 'LOCKED'
                              ? '<div class="field-hint" style="color:var(--warn-text);">Chưa mở khóa điều kiện tiên quyết</div>'
                              : ''
                          }
                          ${
                            worldEntry
                              ? `<div class="field-hint" style="margin-top:4px;">Thế giới chung: ${escapeHtml(worldEntry.lastChoiceSummary || 'Đang mở')}</div>`
                              : ''
                          }
                        </button>
                      `;
                      })
                      .join('')
              }
            </div>

            <div class="canon-reader-panel" aria-live="polite">
              ${
                !selectedMeta
                  ? '<p class="field-hint">Chọn một tuyến truyện bên trái để đọc chương hồi và thực hiện lựa chọn.</p>'
                  : this.renderSceneReaderPanel(selectedMeta, sceneView, cs)
              }
            </div>
          </div>
        </div>
      </section>
    `;
  }

  private renderSceneReaderPanel(
    selectedMeta: CanonStoryWorkspaceSnapshot['storylines'][number],
    sceneView: CanonStorySceneView | null,
    cs: CanonStoryWorkspaceSnapshot
  ): string {
    const { def, progress } = selectedMeta;
    const worldEntry = cs.worldStoryStates[def.storylineId];

    const canonBoxHtml = `
      <div class="canon-ref-box">
        <div class="canon-meta-line">
          <strong>Tham chiếu Canon Bất Biến</strong>
          <span>· ${escapeHtml(CANON_STATUS_LABELS[def.canonReference.canonStatus])}</span>
          <span>· ${escapeHtml(def.canonReference.originalTimelineLabel)}</span>
        </div>
        <div style="margin-top:6px; font-size:0.88rem; color:var(--text-secondary);">
          <strong>Sự kiện gốc:</strong> ${escapeHtml(def.canonReference.originalEventName)} —
          ${escapeHtml(def.canonReference.originalOutcome)}
        </div>
        ${
          worldEntry
            ? `<div class="field-hint" style="margin-top:6px;"><strong>Trạng thái World Story hiện tại:</strong> ${escapeHtml(worldEntry.activeOutcomeSummary || 'Đang diễn biến')} (v${worldEntry.version})</div>`
            : ''
        }
      </div>
    `;

    if (
      progress.status === 'COMPLETED' ||
      progress.status === 'BRANCHED' ||
      progress.status === 'ABANDONED'
    ) {
      return `
        ${canonBoxHtml}
        <article class="story-event-card" style="margin-top:12px;">
          <div class="canon-meta-line">
            <strong>${escapeHtml(STORY_STATUS_LABELS[progress.status])}</strong>
            <span>· ${escapeHtml(String(def.chapters.length))} Chương</span>
            <span>· Phiên bản tiến trình v${progress.version}</span>
          </div>
          <h3 style="margin:6px 0; color:var(--gold-bright);">${escapeHtml(def.title)}</h3>
          <p style="color:var(--ok-accent); font-weight:600; margin:8px 0;">
            ${escapeHtml(progress.endingTitle || 'Tuyến truyện đã khép lại.')}
          </p>
          ${
            progress.divergedFromCanon
              ? `<p class="field-hint">Ghi nhận rẽ nhánh thế giới: ${escapeHtml(progress.divergenceSummary || 'Đã tạo điểm rẽ nhánh mới cho Prompt 13.')}</p>`
              : '<p class="field-hint">Mạch truyện giữ nguyên tinh thần tham chiếu gốc.</p>'
          }
          <div class="field-hint" style="margin-top:8px;">
            Các cảnh đã đi qua (${progress.visitedSceneIds.length}): ${escapeHtml(progress.visitedSceneIds.join(' -> ') || 'Chưa có')}
          </div>
        </article>
      `;
    }

    if (progress.status === 'AVAILABLE' || progress.status === 'LOCKED') {
      return `
        ${canonBoxHtml}
        <article class="story-event-card" style="margin-top:12px;">
          <h3 style="margin:0 0 6px; color:var(--gold-bright);">${escapeHtml(def.title)}</h3>
          <p style="color:var(--text-secondary); margin-bottom:10px;">${escapeHtml(def.subtitle)}</p>
          <div class="field-hint" style="margin-bottom:12px;">
            Địa điểm mở đầu: <strong>${escapeHtml(getLocationById(def.startingLocationId)?.name || def.startingLocationId)}</strong>
            · Tổng số chương: <strong>${def.chapters.length}</strong>
          </div>
          <button
            type="button"
            id="canon-start-storyline-btn"
            class="btn btn-primary btn-sm canon-nav-btn"
            data-storyline-id="${escapeHtml(def.storylineId)}"
            ${!selectedMeta.prerequisitesMet || this.isBusy ? 'disabled' : ''}
          >
            Bắt đầu hành trình tuyến truyện
          </button>
          ${
            !selectedMeta.prerequisitesMet && selectedMeta.prerequisiteHint
              ? `<div class="field-hint" style="color:var(--err-accent); margin-top:8px;">${escapeHtml(selectedMeta.prerequisiteHint)}</div>`
              : ''
          }
        </article>
      `;
    }

    if (!sceneView) {
      return `${canonBoxHtml}<p class="field-hint" style="margin-top:12px;">Đang tải cảnh hiện tại...</p>`;
    }

    const { currentChapter, currentScene, choices, aiNarration } = sceneView;
    const locName = getLocationById(currentScene.locationId)?.name || currentScene.locationId;

    const confirmPending =
      this.pendingChoiceConfirmation &&
      this.pendingChoiceConfirmation.storylineId === def.storylineId &&
      this.pendingChoiceConfirmation.sceneId === currentScene.sceneId
        ? this.pendingChoiceConfirmation
        : null;

    return `
      ${canonBoxHtml}
      <article class="story-event-card" style="margin-top:12px;">
        <div class="story-event-head">
          <div>
            <div class="canon-meta-line">
              <strong>${escapeHtml(currentChapter.title)}</strong>
              <span>· Cảnh ${currentScene.orderIndex}</span>
              <span>· ${escapeHtml(locName)}</span>
            </div>
            <h3 style="margin:6px 0 4px; color:var(--gold-bright);">${escapeHtml(currentScene.title)}</h3>
          </div>
          <button
            type="button"
            id="canon-ai-narrate-btn"
            class="btn btn-ghost btn-sm canon-nav-btn"
            data-storyline-id="${escapeHtml(def.storylineId)}"
            data-scene-id="${escapeHtml(currentScene.sceneId)}"
            ${this.isBusy ? 'disabled' : ''}
          >
            Dẫn Chuyện AI (Tùy chọn)
          </button>
        </div>

        <p style="margin:10px 0; line-height:1.6; color:var(--text-primary);">
          ${escapeHtml(aiNarration?.text || currentScene.narrativeText)}
        </p>
        <p class="field-hint" style="margin-bottom:8px;">
          Không khí cảnh: ${escapeHtml(currentScene.ambientText)}
          ${aiNarration ? ` · Nguồn: ${aiNarration.usedAI ? 'Gemini AI' : 'Bản chuẩn nội bộ'}` : ''}
        </p>
        ${
          currentScene.canonNote
            ? `<div class="field-hint" style="color:var(--gold-primary); margin-bottom:10px;">Ghi chú mạch truyện: ${escapeHtml(currentScene.canonNote)}</div>`
            : ''
        }

        ${
          confirmPending
            ? `
            <div class="canon-confirm-box" role="alertdialog" aria-labelledby="canon-confirm-title">
              <strong id="canon-confirm-title" style="color:var(--gold-bright);">Xác Nhận Lựa Chọn Trọng Yếu</strong>
              <p style="margin:6px 0; font-size:0.9rem;">Bạn đã chọn: <strong>${escapeHtml(confirmPending.label)}</strong></p>
              <p class="field-hint" style="color:var(--warn-text); margin-bottom:10px;">${escapeHtml(confirmPending.warning)}</p>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" id="canon-confirm-yes" class="btn btn-primary btn-sm canon-nav-btn" ${this.isBusy ? 'disabled' : ''}>
                  Xác nhận thực thi
                </button>
                <button type="button" id="canon-confirm-cancel" class="btn btn-ghost btn-sm canon-nav-btn" ${this.isBusy ? 'disabled' : ''}>
                  Suy nghĩ lại
                </button>
              </div>
            </div>
          `
            : ''
        }

        <div class="story-choices-list">
          ${choices
            .map(
              ({ def: cDef, executable, blockedReason }) => `
            <button
              type="button"
              class="story-choice-btn canon-choice-btn ${executable ? '' : 'is-blocked'}"
              data-storyline-id="${escapeHtml(def.storylineId)}"
              data-scene-id="${escapeHtml(currentScene.sceneId)}"
              data-choice-id="${escapeHtml(cDef.choiceId)}"
              data-confirm-req="${cDef.confirmationRequired ? '1' : '0'}"
              data-choice-label="${escapeHtml(cDef.label)}"
              data-confirm-warning="${escapeHtml(cDef.confirmationWarning || '')}"
              ${!executable || this.isBusy ? 'disabled' : ''}
            >
              <div class="story-choice-top">
                <strong>[${escapeHtml(CHOICE_TYPE_LABELS[cDef.choiceType])}]</strong>
                <span>${escapeHtml(cDef.label)}</span>
                ${cDef.confirmationRequired ? '<span class="field-hint" style="color:var(--gold-primary);">· Cần xác nhận</span>' : ''}
              </div>
              <div class="field-hint" style="margin-top:4px;">${escapeHtml(cDef.descriptionHint)}</div>
              ${
                !executable && blockedReason
                  ? `<div class="field-hint" style="color:var(--err-accent); margin-top:4px;">Chưa đủ điều kiện: ${escapeHtml(blockedReason)}</div>`
                  : ''
              }
            </button>
          `
            )
            .join('')}
        </div>
      </article>
    `;
  }

  private renderCanonJournalAndConsequencesTab(cs: CanonStoryWorkspaceSnapshot): string {
    return `
      <div class="canon-journal-layout">
        <section class="grimoire-card">
          <div class="card-inner">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
              <h3 class="panel-heading" style="font-size:1.05rem; margin:0;">Nhật Ký Cốt Truyện &amp; So Sánh Canon</h3>
              <div style="display:flex; gap:6px; align-items:center;">
                <button type="button" id="canon-jrnl-prev" class="btn btn-ghost btn-sm canon-nav-btn" ${cs.journalPage <= 1 ? 'disabled' : ''}>Trang trước</button>
                <span class="field-hint tabular-nums">Trang ${cs.journalPage}/${cs.journalTotalPages}</span>
                <button type="button" id="canon-jrnl-next" class="btn btn-ghost btn-sm canon-nav-btn" ${cs.journalPage >= cs.journalTotalPages ? 'disabled' : ''}>Trang sau</button>
              </div>
            </div>

            ${
              cs.journalEntries.length === 0
                ? '<p class="field-hint">Chưa có quyết định cốt truyện nào được ghi lại.</p>'
                : cs.journalEntries
                    .map(
                      (j) => `
                  <article class="story-event-card">
                    <div class="canon-meta-line">
                      <strong>${escapeHtml(j.storylineTitle)}</strong>
                      <span>· ${escapeHtml(j.chapterTitle)}</span>
                      <span>· ${escapeHtml(CHOICE_TYPE_LABELS[j.choiceType])}</span>
                    </div>
                    <div style="margin:6px 0; font-size:0.92rem;">
                      Tại <em>${escapeHtml(j.sceneTitle)}</em> — Lựa chọn: <strong>${escapeHtml(j.choiceLabel)}</strong>
                    </div>
                    <div class="field-hint" style="margin-bottom:6px;">${escapeHtml(j.canonComparisonSummary)}</div>
                    <div class="canon-cons-list">
                      ${j.consequenceStates
                        .map(
                          (st) => `
                        <div class="canon-cons-row">
                          <strong>${escapeHtml(CONSEQUENCE_DISPLAY_LABELS[st.displayState])}</strong>
                          <span>— ${escapeHtml(st.text)}</span>
                        </div>
                      `
                        )
                        .join('')}
                    </div>
                  </article>
                `
                    )
                    .join('')
            }
          </div>
        </section>

        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading" style="font-size:1.05rem;">Trạng Thái Hậu Quả, Cờ Thế Giới &amp; Mạch Định Mệnh (Prompt 13)</h3>

            <div class="story-event-card">
              <h4 style="color:var(--gold-bright); margin:0 0 8px;">Danh Sách Hậu Quả Đã Ghi Nhận (${cs.consequenceExecutions.length})</h4>
              ${
                cs.consequenceExecutions.length === 0
                  ? '<p class="field-hint">Chưa có hậu quả nào.</p>'
                  : cs.consequenceExecutions
                      .slice(0, 10)
                      .map(
                        (ex) => `
                    <div class="canon-exec-row">
                      <div>
                        <div class="canon-meta-line">
                          <strong>${escapeHtml(CONSEQUENCE_DISPLAY_LABELS[ex.displayState])}</strong>
                          <span>· ${escapeHtml(ex.category)}</span>
                          <span>· ${ex.isPermanent ? 'Vĩnh viễn' : 'Tạm thời'}</span>
                        </div>
                        <div style="font-size:0.87rem; margin-top:3px;">${escapeHtml(ex.publicDescription)}</div>
                      </div>
                      ${
                        ex.reversible && !ex.isPermanent && ex.displayState === 'ACTIVE'
                          ? `<button type="button" class="btn btn-ghost btn-sm canon-rollback-btn canon-nav-btn" data-exec-id="${escapeHtml(ex.executionId)}" ${this.isBusy ? 'disabled' : ''}>Hoàn tác</button>`
                          : ''
                      }
                    </div>
                  `
                      )
                      .join('')
              }
            </div>

            <div class="story-event-card">
              <h4 style="color:var(--gold-bright); margin:0 0 8px;">Cờ Trạng Thái Đa Phạm Vi (${cs.activeFlags.length})</h4>
              ${
                cs.activeFlags.length === 0
                  ? '<p class="field-hint">Chưa có cờ trạng thái nào.</p>'
                  : cs.activeFlags
                      .slice(0, 12)
                      .map(
                        (f) => `
                    <div class="field-hint">
                      • <strong>${escapeHtml(FLAG_SCOPE_LABELS[f.scope])}</strong> · <code>${escapeHtml(f.key)}</code> = <strong>${escapeHtml(String(f.value))}</strong>
                    </div>
                  `
                      )
                      .join('')
              }
            </div>

            <div class="story-event-card">
              <h4 style="color:var(--gold-bright); margin:0 0 8px;">Dấu Ấn Định Mệnh (Chuẩn Bị Prompt 13: ${cs.destinyThreads.length})</h4>
              ${
                cs.destinyThreads.length === 0
                  ? '<p class="field-hint">Chưa có dấu ấn rẽ nhánh hay định mệnh lớn nào.</p>'
                  : cs.destinyThreads
                      .map(
                        (dt) => `
                    <div class="field-hint" style="margin-bottom:4px;">
                      • <strong>${escapeHtml(dt.label)}</strong> (${escapeHtml(dt.domain)} · trọng số ${dt.divergenceWeight}): ${escapeHtml(dt.summary)}
                    </div>
                  `
                      )
                      .join('')
              }
            </div>

            <div class="story-event-card" style="margin-bottom:0;">
              <h4 style="color:var(--gold-bright); margin:0 0 6px;">Kiểm Định Nhất Quán Thế Giới (${cs.consistencyReport.length} cảnh báo)</h4>
              ${
                cs.consistencyReport.length === 0
                  ? '<p class="field-hint" style="color:var(--ok-accent);">Toàn bộ tuyến truyện, niên đại, tuổi nhân vật và tham chiếu NPC/Địa điểm đều hợp lệ.</p>'
                  : cs.consistencyReport
                      .map(
                        (iss) => `
                    <div class="field-hint" style="color:${iss.severity === 'blocking' ? 'var(--err-accent)' : 'var(--warn-text)'};">
                      • [${escapeHtml(iss.code)}] ${escapeHtml(iss.message)}
                    </div>
                  `
                      )
                      .join('')
              }
            </div>
          </div>
        </section>
      </div>
    `;
  }

  private bindEvents(activeChar: WizardCharacter): void {
    const playerId = this.engine.dataManager.getActivePlayerId();

    this.root.querySelector('#story-char-select')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      this.decisionPage = 1;
      this.canonJournalPage = 1;
      this.pendingChoiceConfirmation = null;
      void this.refreshView(val);
    });

    this.root.querySelectorAll('[data-story-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeSubTab = (btn.getAttribute('data-story-tab') as StorySubTab) || 'storylines';
        this.render();
      });
    });

    this.root.querySelectorAll('[data-canon-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.categoryFilter = (btn.getAttribute('data-canon-cat') as StoryCategory | 'ALL') || 'ALL';
        void this.refreshView();
      });
    });

    this.root.querySelectorAll('[data-select-storyline]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-select-storyline');
        if (sid) {
          this.selectedStorylineId = sid;
          this.pendingChoiceConfirmation = null;
          void this.refreshView();
        }
      });
    });

    this.root.querySelector('#canon-start-storyline-btn')?.addEventListener('click', async (e) => {
      if (this.isBusy) return;
      const sid = (e.currentTarget as HTMLElement).getAttribute('data-storyline-id');
      if (!sid) return;
      this.isBusy = true;
      this.render();
      try {
        const res = await this.engine.canonStoryEngine.startOrResumeStoryline({
          actorPlayerId: playerId,
          character: activeChar,
          storylineId: sid,
        });
        if (!res.ok) {
          this.statusBanner = {
            tone: 'error',
            text: res.error || 'Không thể bắt đầu tuyến truyện.',
          };
        } else {
          this.statusBanner = {
            tone: 'info',
            text: `Đã mở cảnh mở đầu cho tuyến "${res.data?.storyline.title}".`,
          };
        }
      } finally {
        this.isBusy = false;
        await this.refreshView();
      }
    });

    const executeCanonChoice = async (
      storylineId: string,
      sceneId: string,
      choiceId: string,
      confirmed: boolean
    ) => {
      if (this.isBusy) return;
      this.isBusy = true;
      this.render();
      try {
        const idem = `canon_ui_${activeChar.identity.characterId}_${storylineId}_${sceneId}_${choiceId}_${Date.now()}`;
        const res = await this.engine.canonStoryEngine.submitSceneChoice({
          actorPlayerId: playerId,
          character: activeChar,
          storylineId,
          sceneId,
          choiceId,
          confirmedByPlayer: confirmed,
          idempotencyKey: idem,
        });

        if (res.ok) {
          this.pendingChoiceConfirmation = null;
          // Nếu đang đăng nhập Multiplayer, đồng bộ lựa chọn lên máy chủ Express + SQLite v4
          if (this.engine.multiplayerClient.isAuthenticated()) {
            await this.mpStoryClient.submitChoiceToServer({
              characterId: activeChar.identity.characterId,
              storylineId,
              sceneId,
              choiceId,
              confirmedByPlayer: confirmed,
              idempotencyKey: `mp_${idem}`,
            });
          }
          this.statusBanner = {
            tone: 'success',
            text: res.immediateSummaries.join(' ') || 'Đã ghi nhận quyết định cốt truyện.',
          };
        } else {
          this.statusBanner = {
            tone: 'error',
            text: res.error || 'Không thể thực thi lựa chọn cốt truyện.',
          };
        }
      } finally {
        this.isBusy = false;
        await this.refreshView();
      }
    };

    this.root.querySelectorAll('.canon-choice-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.isBusy) return;
        const storylineId = btn.getAttribute('data-storyline-id');
        const sceneId = btn.getAttribute('data-scene-id');
        const choiceId = btn.getAttribute('data-choice-id');
        const confirmReq = btn.getAttribute('data-confirm-req') === '1';
        const label = btn.getAttribute('data-choice-label') || '';
        const warning = btn.getAttribute('data-confirm-warning') || '';
        if (!storylineId || !sceneId || !choiceId) return;

        if (confirmReq) {
          this.pendingChoiceConfirmation = {
            storylineId,
            sceneId,
            choiceId,
            label,
            warning,
          };
          this.render();
          return;
        }
        void executeCanonChoice(storylineId, sceneId, choiceId, false);
      });
    });

    this.root.querySelector('#canon-confirm-yes')?.addEventListener('click', () => {
      if (!this.pendingChoiceConfirmation) return;
      const { storylineId, sceneId, choiceId } = this.pendingChoiceConfirmation;
      void executeCanonChoice(storylineId, sceneId, choiceId, true);
    });

    this.root.querySelector('#canon-confirm-cancel')?.addEventListener('click', () => {
      this.pendingChoiceConfirmation = null;
      this.render();
    });

    this.root.querySelector('#canon-ai-narrate-btn')?.addEventListener('click', async (e) => {
      if (this.isBusy) return;
      const el = e.currentTarget as HTMLElement;
      const storylineId = el.getAttribute('data-storyline-id');
      const sceneId = el.getAttribute('data-scene-id');
      if (!storylineId || !sceneId) return;

      this.isBusy = true;
      this.render();
      try {
        const res = await this.engine.canonStoryEngine.generateOptionalSceneNarration({
          actorPlayerId: playerId,
          character: activeChar,
          storylineId,
          sceneId,
          allowAICall: true,
        });
        if (res.ok && res.data) {
          this.statusBanner = {
            tone: 'info',
            text: res.data.usedAI
              ? 'Đã làm giàu cảnh truyện bằng Gemini AI (đã kiểm tra JSON schema).'
              : res.data.fallbackReason || 'Đã dùng văn bản chuẩn nội bộ (0 quota).',
          };
        }
      } finally {
        this.isBusy = false;
        await this.refreshView();
      }
    });

    this.root.querySelectorAll('.canon-rollback-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (this.isBusy) return;
        const execId = btn.getAttribute('data-exec-id');
        if (!execId) return;
        this.isBusy = true;
        this.render();
        try {
          const res = await this.engine.canonStoryEngine.rollbackTemporaryConsequence({
            actorPlayerId: playerId,
            character: activeChar,
            executionId: execId,
          });
          this.statusBanner = res.ok
            ? { tone: 'success', text: 'Đã hoàn tác hậu quả tạm thời và khôi phục cờ trạng thái trước đó.' }
            : { tone: 'error', text: res.error || 'Không thể hoàn tác hậu quả.' };
        } finally {
          this.isBusy = false;
          await this.refreshView();
        }
      });
    });

    this.root.querySelector('#canon-jrnl-prev')?.addEventListener('click', () => {
      if (this.canonJournalPage > 1) {
        this.canonJournalPage -= 1;
        void this.refreshView();
      }
    });

    this.root.querySelector('#canon-jrnl-next')?.addEventListener('click', () => {
      this.canonJournalPage += 1;
      void this.refreshView();
    });

    this.root.querySelectorAll('[data-quest-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.questFilter =
          (btn.getAttribute('data-quest-filter') as StoryEventView['questFilter']) || 'all';
        this.render();
      });
    });

    this.root.querySelector('#dec-prev-page')?.addEventListener('click', () => {
      if (this.decisionPage > 1) {
        this.decisionPage -= 1;
        void this.refreshView();
      }
    });

    this.root.querySelector('#dec-next-page')?.addEventListener('click', () => {
      this.decisionPage += 1;
      void this.refreshView();
    });

    const handleAdvanceMinutes = async (minutes: number, label: string) => {
      if (this.isBusy) return;
      this.isBusy = true;
      this.render();
      try {
        await this.engine.worldManager.advanceWorldTimeMinutes(minutes);
        await this.engine.npcManager.simulateWorldTick();
        const [evalRes, canonEval] = await Promise.all([
          this.engine.eventEngine.evaluateEventsAndCatchUp({
            actorPlayerId: playerId,
            character: activeChar,
          }),
          this.engine.canonStoryEngine.evaluateAndCatchUp({
            actorPlayerId: playerId,
            character: activeChar,
          }),
        ]);
        const d = evalRes.data;
        const c = canonEval.data;
        this.statusBanner = {
          tone: 'info',
          text: `${label}: mở ${d?.newlyTriggeredEventIds.length ?? 0} sự kiện mới, kích hoạt ${c?.manifestedCount ?? 0} hậu quả trễ & hoàn tác ${c?.rolledBackCount ?? 0} hiệu ứng hết hạn.`,
        };
      } finally {
        this.isBusy = false;
        await this.refreshView();
      }
    };

    this.root
      .querySelector('#story-advance-2h')
      ?.addEventListener('click', () => void handleAdvanceMinutes(120, 'Đã tua +2 giờ game'));
    this.root
      .querySelector('#story-advance-1d')
      ?.addEventListener('click', () => void handleAdvanceMinutes(1440, 'Đã tua +1 ngày game (Catch-Up)'));

    this.root.querySelectorAll('.story-choice-btn:not(.canon-choice-btn)').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (this.isBusy) return;
        const eventId = btn.getAttribute('data-event-id');
        const choiceId = btn.getAttribute('data-choice-id');
        if (!eventId || !choiceId) return;

        this.isBusy = true;
        this.render();
        try {
          const idem = `ui_${activeChar.identity.characterId}_${eventId}_${choiceId}_${Date.now()}`;
          const res = await this.engine.eventEngine.submitEventChoice({
            actorPlayerId: playerId,
            character: activeChar,
            eventId,
            choiceId,
            idempotencyKey: idem,
          });
          if (res.ok) {
            this.statusBanner = {
              tone: 'success',
              text:
                res.immediateOutcomes.join(' ') ||
                `Đã ghi nhận lựa chọn cho sự kiện.`,
            };
          } else {
            this.statusBanner = {
              tone: 'error',
              text: res.error || 'Không thể thực hiện lựa chọn.',
            };
          }
        } finally {
          this.isBusy = false;
          await this.refreshView();
        }
      });
    });

    this.root.querySelectorAll('.story-ai-enrich-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (this.isBusy) return;
        const eventId = btn.getAttribute('data-event-id');
        if (!eventId) return;

        this.isBusy = true;
        this.render();
        try {
          const res = await this.engine.eventEngine.enrichEventDescriptionWithAI({
            actorPlayerId: playerId,
            character: activeChar,
            eventId,
            allowAICall: true,
          });
          if (res.ok && res.data) {
            this.statusBanner = {
              tone: 'info',
              text: res.data.usedAI
                ? 'Đã tạo lời dẫn chuyện từ Gemini AI (đã qua kiểm tra schema).'
                : res.data.fallbackReason || 'Đã dùng bản dẫn chuyện dự phòng (0 lượt AI).',
            };
          }
        } finally {
          this.isBusy = false;
          await this.refreshView();
        }
      });
    });
  }
}
