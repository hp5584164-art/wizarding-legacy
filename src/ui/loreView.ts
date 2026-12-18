import type { WorldEngine } from '../engine/worldEngine';
import {
  DISCOVERY_METHOD_LABELS,
  LORE_CATEGORY_LABELS,
  LORE_DISCOVERY_STATE_LABELS,
  LORE_RELATION_LABELS,
  LORE_VERIFICATION_LABELS,
  worldMinutesToTimelineYear,
} from '../lore/loreCatalog';
import { getRelationTypeLabel } from '../lore/loreGraph';
import { MpLoreClient } from '../multiplayer/mpLoreClient';
import type { WizardCharacter } from '../types/character';
import type {
  DiscoveryMethod,
  HistoricalBranchKind,
  HistoricalEra,
  HistoricalRevisionRecord,
  LoreEntityCategory,
  LoreGraphSubgraph,
  LoreVerificationStatus,
  NPCLoreAnswer,
  PaginatedResult,
  PersonalLegacyOverview,
  PlayerDiscoveryState,
  PlayerLoreKnowledgeEntry,
  PublicHistoricalEventView,
  PublicLoreEntryView,
} from '../types/lore';
import type { NPCStaticProfile } from '../types/npc';

type LoreSubTab = 'timeline' | 'encyclopedia' | 'graph' | 'journal' | 'legacy';

const NPC_RELIABILITY_LABELS: Record<NPCLoreAnswer['reliability'], string> = {
  authoritative: 'Nguồn thông thạo / Nhân chứng đáng tin',
  partial_memory: 'Ký ức rời rạc',
  rumor_or_legend: 'Tin đồn / Truyền thuyết truyền miệng',
  misinformed: 'Hiểu nhầm phổ biến',
  withheld_secret: 'Giữ bí mật — chưa đủ tin cậy',
  unknown: 'Không rõ thông tin',
};

const NODE_KIND_LABELS: Record<string, string> = {
  lore_entry: 'Thư tịch',
  historical_event: 'Sự kiện',
  npc: 'Nhân vật',
  location: 'Địa danh',
  group: 'Tổ chức / Nhóm',
};

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class LoreView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly onNavigateToCreator: () => void;
  private readonly mpLoreClient: MpLoreClient;

  private characters: WizardCharacter[] = [];
  private npcs: NPCStaticProfile[] = [];
  private activeCharacterId: string | null = null;
  private activeSubTab: LoreSubTab = 'timeline';
  private statusBanner: { tone: 'info' | 'success' | 'error'; text: string } | null = null;
  private isBusy = false;

  // Timeline state
  private eras: HistoricalEra[] = [];
  private selectedEraId: string = 'all';
  private timelineQuery: string = '';
  private timelineVerifyFilter: LoreVerificationStatus | 'all' = 'all';
  private timelinePage = 1;
  private timelineResult: PaginatedResult<PublicHistoricalEventView> | null = null;
  private expandedComparisonEventId: string | null = null;
  private comparisonData: {
    originalOutcome: string;
    currentOutcome: string;
    revisions: HistoricalRevisionRecord[];
  } | null = null;

  // Encyclopedia state
  private encCategory: LoreEntityCategory | 'all' = 'all';
  private encDiscoveryFilter: 'all' | 'discovered' | 'undiscovered' | 'verified' = 'all';
  private encQuery: string = '';
  private encPage = 1;
  private encResult: PaginatedResult<PublicLoreEntryView> | null = null;
  private selectedEntryId: string | null = null;
  private selectedEntryDetail: PublicLoreEntryView | null = null;
  private selectedNpcId: string = 'npc_hp_hermione';
  private lastNpcAnswer: NPCLoreAnswer | null = null;
  private lastNarration: { entityId: string; text: string; aiGenerated: boolean; note: string } | null = null;

  // Graph state
  private graphRootId: string = 'lore_loc_academy_moonshadow';
  private graphDepth: 1 | 2 = 2;
  private graphRelationFilter: string = 'all';
  private subgraph: LoreGraphSubgraph | null = null;
  private pathTargetId: string = 'npc_hp_dumbledore';
  private foundPath: Array<{
    relationId: string;
    relationLabel: string;
    sourceEntityId: string;
    targetEntityId: string;
  }> | null = null;
  private pathSearched = false;

  // Journal & Dynamic History state
  private journalStateFilter: PlayerDiscoveryState | 'all' = 'all';
  private journalPage = 1;
  private journalResult: PaginatedResult<{
    knowledge: PlayerLoreKnowledgeEntry;
    title: string;
    category: string;
    verificationStatus: LoreVerificationStatus;
  }> | null = null;
  private backupPreview: { createdAt: string; checksum: string; byteLength: number } | null = null;

  // Legacy state
  private legacyOverview: PersonalLegacyOverview | null = null;

  constructor(
    root: HTMLElement,
    engine: WorldEngine,
    options: { onNavigateToCreator: () => void }
  ) {
    this.root = root;
    this.engine = engine;
    this.onNavigateToCreator = options.onNavigateToCreator;
    this.mpLoreClient = new MpLoreClient(engine.multiplayerClient);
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

    if (this.npcs.length === 0) {
      this.npcs = await this.engine.npcManager.listStaticProfiles();
      if (this.npcs.length > 0 && !this.npcs.some((n) => n.npcId === this.selectedNpcId)) {
        this.selectedNpcId = this.npcs[0].npcId;
      }
    }

    const activeChar = this.getActiveCharacter();
    this.eras = await this.engine.loreEngine.queryEras({
      actorPlayerId: playerId,
      character: activeChar,
    });

    const notice = this.engine.loreEngine.getRecoveryNotice();
    if (notice && !this.statusBanner) {
      this.statusBanner = { tone: 'info', text: notice };
    }

    await this.loadActiveSubTabData(playerId, activeChar);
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

  private async loadActiveSubTabData(
    playerId: string,
    activeChar: WizardCharacter | null
  ): Promise<void> {
    if (this.activeSubTab === 'timeline') {
      this.timelineResult = await this.engine.loreEngine.queryTimelineEvents({
        actorPlayerId: playerId,
        character: activeChar,
        eraId: this.selectedEraId === 'all' ? undefined : this.selectedEraId,
        searchQuery: this.timelineQuery,
        verificationFilter: this.timelineVerifyFilter,
        page: this.timelinePage,
        pageSize: 6,
      });
    } else if (this.activeSubTab === 'encyclopedia') {
      this.encResult = await this.engine.loreEngine.queryEncyclopedia({
        actorPlayerId: playerId,
        character: activeChar,
        category: this.encCategory,
        discoveryFilter: this.encDiscoveryFilter,
        searchQuery: this.encQuery,
        page: this.encPage,
        pageSize: 6,
      });
      const fallbackId = this.encResult.items[0]?.entityId ?? null;
      if (!this.selectedEntryId && fallbackId) {
        this.selectedEntryId = fallbackId;
      }
      if (this.selectedEntryId) {
        const detRes = await this.engine.loreEngine.getEntryDetail({
          actorPlayerId: playerId,
          character: activeChar,
          entityId: this.selectedEntryId,
        });
        this.selectedEntryDetail = detRes.ok && detRes.data ? detRes.data : null;
      } else {
        this.selectedEntryDetail = null;
      }
    } else if (this.activeSubTab === 'graph') {
      this.subgraph = await this.engine.loreEngine.queryNeighbors({
        actorPlayerId: playerId,
        character: activeChar,
        rootEntityId: this.graphRootId,
        maxDepth: this.graphDepth,
        maxNodes: 16,
        relationTypeFilter: this.graphRelationFilter === 'all' ? undefined : this.graphRelationFilter,
      });
    } else if (this.activeSubTab === 'journal') {
      if (activeChar) {
        const jRes = await this.engine.loreEngine.getDiscoveryJournal({
          actorPlayerId: playerId,
          character: activeChar,
          stateFilter: this.journalStateFilter,
          page: this.journalPage,
          pageSize: 6,
        });
        this.journalResult = jRes.ok && jRes.data ? jRes.data : null;
      } else {
        this.journalResult = null;
      }
      if (!this.timelineResult) {
        this.timelineResult = await this.engine.loreEngine.queryTimelineEvents({
          actorPlayerId: playerId,
          character: activeChar,
          page: 1,
          pageSize: 12,
        });
      }
    } else if (this.activeSubTab === 'legacy') {
      if (activeChar) {
        const legRes = await this.engine.loreEngine.getPersonalLegacyOverview({
          actorPlayerId: playerId,
          character: activeChar,
        });
        this.legacyOverview = legRes.ok && legRes.data ? legRes.data : null;
      } else {
        this.legacyOverview = null;
      }
    }
  }

  private render(): void {
    const activeChar = this.getActiveCharacter();
    const metrics = this.engine.loreEngine.getMetrics();
    const isOnlineMp = this.engine.multiplayerClient.isAuthenticated();

    this.root.innerHTML = `
      <div class="lore-shell">
        <section class="grimoire-card">
          <div class="card-inner">
            <div class="lore-topbar">
              <div>
                <h2 class="panel-heading" style="margin-bottom:4px;">Kho Tri Thức Thế Giới, Niên Đại &amp; Lịch Sử Động</h2>
                <div class="lore-meta-line tabular-nums">
                  <span>Truy vấn gần nhất: <strong>${metrics.lastQueryMs}ms</strong></span>
                  <span aria-hidden="true">·</span>
                  <span>Trung bình: <strong>${metrics.avgQueryMs}ms</strong></span>
                  <span aria-hidden="true">·</span>
                  <span>Bộ nhớ cache: <strong>${metrics.cacheEntryCount}/${metrics.cacheMaxEntries}</strong> (Hits: ${metrics.cacheHits})</span>
                  <span aria-hidden="true">·</span>
                  <span>Ước tính RAM: <strong>${metrics.estimatedMemoryKb} KB</strong></span>
                  <span aria-hidden="true">·</span>
                  <span>Đồng bộ trực tuyến: <strong>${isOnlineMp ? 'Đã kết nối máy chủ' : 'Chế độ cục bộ'}</strong></span>
                </div>
              </div>

              <div class="lore-char-controls">
                ${
                  this.characters.length > 0
                    ? `
                  <select id="lore-char-select" class="input-field" style="width:auto; min-width:190px; padding:6px 10px;">
                    ${this.characters
                      .map(
                        (c) =>
                          `<option value="${escapeHtml(c.identity.characterId)}" ${c.identity.characterId === activeChar?.identity.characterId ? 'selected' : ''}>${escapeHtml(c.identity.fullName)}</option>`
                      )
                      .join('')}
                  </select>
                `
                    : `
                  <button type="button" id="lore-go-creator" class="btn btn-primary btn-sm" style="width:auto;">
                    Tạo nhân vật để lưu khám phá
                  </button>
                `
                }
                ${
                  isOnlineMp
                    ? `<button type="button" id="lore-sync-server-btn" class="btn btn-ghost btn-sm" ${this.isBusy ? 'disabled' : ''}>Tải từ máy chủ Online</button>`
                    : ''
                }
              </div>
            </div>

            ${
              this.statusBanner
                ? `<div class="lore-banner is-${this.statusBanner.tone}" role="status">${escapeHtml(this.statusBanner.text)}</div>`
                : ''
            }

            <div class="lore-subtabs" role="tablist" aria-label="Phân khu Tri thức và Lịch sử">
              ${this.renderSubTabButton('timeline', 'Lịch Sử Thế Giới')}
              ${this.renderSubTabButton('encyclopedia', 'Bách Khoa Toàn Thư')}
              ${this.renderSubTabButton('graph', 'Mạng Lưới Liên Kết')}
              ${this.renderSubTabButton('journal', 'Nhật Ký Khám Phá')}
              ${this.renderSubTabButton('legacy', 'Di Sản Cá Nhân')}
            </div>
          </div>
        </section>

        <div id="lore-subpanel-content">
          ${this.renderActiveSubTab(activeChar)}
        </div>
      </div>
    `;

    this.bindEvents(activeChar);
  }

  private renderSubTabButton(tab: LoreSubTab, label: string): string {
    const active = this.activeSubTab === tab;
    return `<button type="button" class="tab-btn lore-subtab-btn" data-lore-tab="${tab}" role="tab" aria-selected="${active ? 'true' : 'false'}">${label}</button>`;
  }

  private renderActiveSubTab(activeChar: WizardCharacter | null): string {
    switch (this.activeSubTab) {
      case 'timeline':
        return this.renderTimelineTab(activeChar);
      case 'encyclopedia':
        return this.renderEncyclopediaTab(activeChar);
      case 'graph':
        return this.renderGraphTab();
      case 'journal':
        return this.renderJournalTab(activeChar);
      case 'legacy':
        return this.renderLegacyTab(activeChar);
    }
  }

  private renderTimelineTab(activeChar: WizardCharacter | null): string {
    const res = this.timelineResult;
    const selectedEra =
      this.selectedEraId === 'all'
        ? null
        : this.eras.find((e) => e.eraId === this.selectedEraId) ?? null;

    return `
      <section class="grimoire-card">
        <div class="card-inner">
          <h3 class="panel-heading" style="font-size:1.05rem;">Dòng Thời Gian &amp; Các Kỷ Nguyên Lịch Sử</h3>
          <div class="lore-era-strip">
            <button type="button" class="btn btn-sm ${this.selectedEraId === 'all' ? 'btn-primary' : 'btn-ghost'}" data-era-pick="all">
              Tất cả kỷ nguyên (${this.eras.length})
            </button>
            ${this.eras
              .map(
                (era) => `
              <button type="button" class="btn btn-sm ${this.selectedEraId === era.eraId ? 'btn-primary' : 'btn-ghost'}" data-era-pick="${escapeHtml(era.eraId)}">
                ${era.orderIndex}. ${escapeHtml(era.name)}
              </button>
            `
              )
              .join('')}
          </div>

          ${
            selectedEra
              ? `
            <div class="lore-era-context">
              <div class="lore-meta-line tabular-nums">
                <strong>${escapeHtml(selectedEra.startTimeLabel)} – ${escapeHtml(selectedEra.endTimeLabel)}</strong>
                <span aria-hidden="true">·</span>
                <span>Mốc quy đổi: ${selectedEra.startYearApprox}${selectedEra.endYearApprox ? `–${selectedEra.endYearApprox}` : '+'}</span>
              </div>
              <p style="margin-top:6px; font-size:0.88rem; color:var(--text-secondary);">
                <strong>Bối cảnh xã hội:</strong> ${escapeHtml(selectedEra.socialContext)}
              </p>
              <p style="margin-top:4px; font-size:0.86rem; color:var(--text-secondary);">
                <strong>Khí hậu phép thuật:</strong> ${escapeHtml(selectedEra.magicClimate)}
              </p>
            </div>
          `
              : ''
          }

          <div class="lore-filter-row">
            <input type="search" id="lore-tl-search" class="input-field" placeholder="Tìm biến cố, địa danh, nhân vật..." value="${escapeHtml(this.timelineQuery)}" />
            <select id="lore-tl-verify" class="input-field" style="width:auto; min-width:190px;">
              <option value="all" ${this.timelineVerifyFilter === 'all' ? 'selected' : ''}>Mọi mức độ xác thực</option>
              ${Object.entries(LORE_VERIFICATION_LABELS)
                .map(
                  ([k, label]) =>
                    `<option value="${k}" ${this.timelineVerifyFilter === k ? 'selected' : ''}>${escapeHtml(label)}</option>`
                )
                .join('')}
            </select>
            <button type="button" id="lore-tl-apply" class="btn btn-primary btn-sm" style="width:auto;">Lọc niên đại</button>
          </div>

          <div class="lore-cards-stack">
            ${
              res && res.items.length > 0
                ? res.items
                    .map((ev) => {
                      const approxYear = worldMinutesToTimelineYear(ev.worldMinutes);
                      const isExpanded = this.expandedComparisonEventId === ev.eventId;
                      return `
                    <article class="lore-record-card">
                      <div class="lore-record-head">
                        <div>
                          <h4 class="lore-record-title">${escapeHtml(ev.title)}</h4>
                          <div class="lore-meta-line tabular-nums">
                            <span>${escapeHtml(ev.occurredTimeLabel)}</span>
                            <span aria-hidden="true">·</span>
                            <span>Năm WorldClock ~${approxYear}</span>
                            <span aria-hidden="true">·</span>
                            <span>${escapeHtml(ev.locationName)}</span>
                            <span aria-hidden="true">·</span>
                            <span>${escapeHtml(LORE_VERIFICATION_LABELS[ev.verificationStatus])}</span>
                            ${
                              ev.isRevisedFromOriginal
                                ? '<span aria-hidden="true">·</span><strong style="color:var(--gold-bright);">Đã phân nhánh từ Nguyên bản</strong>'
                                : ''
                            }
                          </div>
                        </div>
                        <button type="button" class="btn btn-ghost btn-sm" data-compare-event="${escapeHtml(ev.eventId)}" ${!activeChar ? 'disabled' : ''}>
                          ${isExpanded ? 'Ẩn đối chiếu' : 'Đối chiếu Nguyên bản'}
                        </button>
                      </div>

                      <p class="lore-record-body">${escapeHtml(ev.summary)}</p>
                      <div class="lore-event-details">
                        <div><strong>Nguyên nhân:</strong> ${escapeHtml(ev.cause)}</div>
                        <div><strong>Diễn biến ghi nhận:</strong> ${escapeHtml(ev.recordedProgression)}</div>
                        <div><strong>Kết quả hiện tại:</strong> ${escapeHtml(ev.outcome)}</div>
                        <div><strong>Hệ quả dài hạn:</strong> ${escapeHtml(ev.longTermConsequences)}</div>
                        <div class="field-hint">Nguồn sử liệu: ${escapeHtml(ev.sourceInfo)}</div>
                      </div>

                      <div class="lore-secret-box">
                        ${
                          ev.secretTier === 'public'
                            ? '<span>Mức bảo mật: Công khai</span>'
                            : ev.secretUnlocked && ev.secretDetail
                              ? `<span style="color:var(--ok-accent);"><strong>Bí mật đã mở khóa:</strong> ${escapeHtml(ev.secretDetail)}</span>`
                              : `<span style="color:var(--text-muted);">Hồ sơ mật đang niêm phong (${escapeHtml(ev.secretTier)}) — cần điều tra hoặc hỏi nhân chứng để giải mã.</span>`
                        }
                      </div>

                      ${
                        isExpanded && this.comparisonData
                          ? `
                        <div class="lore-compare-panel">
                          <h5 style="font-size:0.86rem; color:var(--gold-primary); margin-bottom:6px;">So sánh Hồ Sơ Gốc (Bất biến) &amp; Hiện Tại</h5>
                          <div class="lore-compare-grid">
                            <div class="lore-compare-col">
                              <div class="field-hint">Hồ sơ lịch sử gốc</div>
                              <p style="font-size:0.85rem;">${escapeHtml(this.comparisonData.originalOutcome)}</p>
                            </div>
                            <div class="lore-compare-col">
                              <div class="field-hint">Trạng thái hiện tại</div>
                              <p style="font-size:0.85rem;">${escapeHtml(this.comparisonData.currentOutcome)}</p>
                            </div>
                          </div>
                          ${
                            this.comparisonData.revisions.length > 0
                              ? `<div style="margin-top:8px; font-size:0.82rem; color:var(--text-secondary);">
                                  <strong>${this.comparisonData.revisions.length} biến đổi đã ghi nhận:</strong>
                                  ${this.comparisonData.revisions
                                    .map(
                                      (r) =>
                                        `<div>• [${escapeHtml(r.branchKind)}] ${escapeHtml(r.actorName)}: ${escapeHtml(r.directConsequence)}</div>`
                                    )
                                    .join('')}
                                </div>`
                              : `<div class="field-hint" style="margin-top:6px;">Sự kiện này hiện vẫn khớp nguyên bản gốc.</div>`
                          }
                        </div>
                      `
                          : ''
                      }
                    </article>
                  `;
                    })
                    .join('')
                : `<p class="field-hint">Chưa có sự kiện nào khớp bộ lọc hiện tại.</p>`
            }
          </div>

          ${this.renderPagination('tl', res)}
        </div>
      </section>
    `;
  }

  private renderEncyclopediaTab(activeChar: WizardCharacter | null): string {
    const res = this.encResult;
    const det = this.selectedEntryDetail;

    return `
      <div class="lore-enc-grid">
        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading" style="font-size:1.05rem;">Mục Lục Bách Khoa Toàn Thư</h3>
            <div class="lore-filter-stack">
              <input type="search" id="lore-enc-search" class="input-field" placeholder="Tìm thuật ngữ, nhân vật, địa danh..." value="${escapeHtml(this.encQuery)}" />
              <div class="lore-filter-inline">
                <select id="lore-enc-cat" class="input-field">
                  <option value="all" ${this.encCategory === 'all' ? 'selected' : ''}>Tất cả phân loại</option>
                  ${Object.entries(LORE_CATEGORY_LABELS)
                    .map(
                      ([k, label]) =>
                        `<option value="${k}" ${this.encCategory === k ? 'selected' : ''}>${escapeHtml(label)}</option>`
                    )
                    .join('')}
                </select>
                <select id="lore-enc-disc" class="input-field">
                  <option value="all" ${this.encDiscoveryFilter === 'all' ? 'selected' : ''}>Tất cả trạng thái hiểu biết</option>
                  <option value="discovered" ${this.encDiscoveryFilter === 'discovered' ? 'selected' : ''}>Đã khám phá</option>
                  <option value="undiscovered" ${this.encDiscoveryFilter === 'undiscovered' ? 'selected' : ''}>Chưa khám phá</option>
                  <option value="verified" ${this.encDiscoveryFilter === 'verified' ? 'selected' : ''}>Đã xác minh</option>
                </select>
                <button type="button" id="lore-enc-apply" class="btn btn-primary btn-sm" style="width:auto;">Tìm</button>
              </div>
            </div>

            <div class="lore-list-compact">
              ${
                res && res.items.length > 0
                  ? res.items
                      .map((item) => {
                        const isSel = item.entityId === this.selectedEntryId;
                        const knowState = item.playerKnowledge?.knowledgeState ?? 'unseen';
                        return `
                      <button type="button" class="lore-list-btn ${isSel ? 'is-selected' : ''}" data-select-entry="${escapeHtml(item.entityId)}">
                        <div class="lore-list-title">${escapeHtml(item.title)}</div>
                        <div class="lore-meta-line">
                          <span>${escapeHtml(LORE_CATEGORY_LABELS[item.category])}</span>
                          <span aria-hidden="true">·</span>
                          <span>${escapeHtml(LORE_VERIFICATION_LABELS[item.verificationStatus])}</span>
                          <span aria-hidden="true">·</span>
                          <span>${escapeHtml(LORE_DISCOVERY_STATE_LABELS[knowState] ?? knowState)}</span>
                        </div>
                      </button>
                    `;
                      })
                      .join('')
                  : `<p class="field-hint">Không có mục tri thức phù hợp.</p>`
              }
            </div>
            ${this.renderPagination('enc', res)}
          </div>
        </section>

        <section class="grimoire-card">
          <div class="card-inner">
            ${
              det
                ? `
              <h3 class="panel-heading" style="font-size:1.08rem;">${escapeHtml(det.title)}</h3>
              <div class="lore-meta-line" style="margin-bottom:10px;">
                <span>${escapeHtml(LORE_CATEGORY_LABELS[det.category])}</span>
                <span aria-hidden="true">·</span>
                <span>${escapeHtml(det.eraName)}</span>
                <span aria-hidden="true">·</span>
                <span>${escapeHtml(det.timeLabel)}</span>
                <span aria-hidden="true">·</span>
                <strong>${escapeHtml(LORE_VERIFICATION_LABELS[det.verificationStatus])}</strong>
              </div>

              <p style="font-size:0.9rem; color:var(--text-primary); margin-bottom:8px;">${escapeHtml(det.shortSummary)}</p>
              <p style="font-size:0.88rem; color:var(--text-secondary); line-height:1.58;">${escapeHtml(det.body)}</p>

              <div class="lore-secret-box" style="margin-top:10px;">
                ${
                  det.secretTier === 'public'
                    ? `<span>Nguồn gốc: ${escapeHtml(det.originSource)}</span>`
                    : det.secretUnlocked && det.secretContent
                      ? `<span style="color:var(--ok-accent);"><strong>Nội dung mật đã mở khóa:</strong> ${escapeHtml(det.secretContent)}</span>`
                      : `<span><strong>Bí mật đang khóa:</strong> ${escapeHtml(det.investigationHint ?? 'Cần điều tra thực địa hoặc hỏi nhân vật liên quan.')}</span>`
                }
              </div>

              ${
                det.perspectives.length > 0
                  ? `
                <div style="margin-top:12px;">
                  <h4 style="font-size:0.86rem; color:var(--gold-primary); margin-bottom:6px;">Góc Nhìn &amp; Nguồn Sử Liệu Khác Nhau</h4>
                  <div class="lore-perspectives-list">
                    ${det.perspectives
                      .map(
                        (p) => `
                      <div class="lore-perspective-item">
                        <div class="lore-meta-line tabular-nums">
                          <strong>${escapeHtml(p.sourceName)}</strong>
                          <span aria-hidden="true">·</span>
                          <span>${escapeHtml(p.stanceTitle)}</span>
                          <span aria-hidden="true">·</span>
                          <span>Độ tin cậy: ${p.credibilityScore}%</span>
                        </div>
                        <p style="font-size:0.83rem; color:var(--text-secondary); margin-top:3px;">${escapeHtml(p.accountSummary)}</p>
                      </div>
                    `
                      )
                      .join('')}
                  </div>
                </div>
              `
                  : ''
              }

              <div class="lore-detail-actions">
                <h4 style="font-size:0.86rem; color:var(--gold-primary);">Thao Tác Nghiên Cứu &amp; Kiểm Chứng</h4>
                <div class="lore-action-row">
                  <button type="button" class="btn btn-primary btn-sm" data-investigate="research_doc" ${!activeChar || this.isBusy ? 'disabled' : ''}>
                    Đọc &amp; Nghiên cứu tài liệu
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" data-investigate="cross_check_sources" ${!activeChar || this.isBusy ? 'disabled' : ''}>
                    Đối chiếu đa nguồn
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" data-investigate="explore_secret_loc" ${!activeChar || this.isBusy ? 'disabled' : ''}>
                    Khảo sát hiện trường
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" id="lore-mark-doubt-btn" ${!det.playerKnowledge || !activeChar || this.isBusy ? 'disabled' : ''}>
                    Đánh dấu nghi ngờ
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" id="lore-mark-share-btn" ${!det.playerKnowledge || !activeChar || this.isBusy ? 'disabled' : ''}>
                    Chia sẻ cùng đồng hành
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" id="lore-ai-narrate-btn" ${this.isBusy ? 'disabled' : ''}>
                    Diễn giải thư tịch bằng AI
                  </button>
                </div>
                ${
                  det.playerKnowledge
                    ? `<div class="field-hint tabular-nums" style="margin-top:6px;">
                        Hiểu biết cá nhân: <strong>${escapeHtml(LORE_DISCOVERY_STATE_LABELS[det.playerKnowledge.knowledgeState] ?? det.playerKnowledge.knowledgeState)}</strong>
                        · Điểm kiểm chứng: ${det.playerKnowledge.verificationScore}/100
                        · Nguồn đã tra: ${escapeHtml(det.playerKnowledge.consultedSourceIds.join(', '))}
                      </div>`
                    : `<div class="field-hint" style="margin-top:6px;">Nhân vật chưa mở khóa hồ sơ này trong nhật ký cá nhân.</div>`
                }
              </div>

              ${
                this.lastNarration && this.lastNarration.entityId === det.entityId
                  ? `
                <div class="lore-compare-panel" style="margin-top:10px;">
                  <div class="lore-meta-line">
                    <strong>Bản diễn giải thư tịch</strong>
                    <span aria-hidden="true">·</span>
                    <span>${escapeHtml(this.lastNarration.note)}</span>
                  </div>
                  <p style="font-size:0.86rem; margin-top:6px; white-space:pre-line;">${escapeHtml(this.lastNarration.text)}</p>
                </div>
              `
                  : ''
              }

              <div class="lore-npc-ask-box">
                <h4 style="font-size:0.86rem; color:var(--gold-primary); margin-bottom:6px;">Hỏi NPC Về Chủ Đề Này</h4>
                <div class="lore-filter-inline">
                  <select id="lore-npc-select" class="input-field">
                    ${this.npcs
                      .map(
                        (n) =>
                          `<option value="${escapeHtml(n.npcId)}" ${n.npcId === this.selectedNpcId ? 'selected' : ''}>${escapeHtml(n.fullName)} (${escapeHtml(n.roleTitle)})</option>`
                      )
                      .join('')}
                  </select>
                  <button type="button" id="lore-ask-npc-btn" class="btn btn-primary btn-sm" style="width:auto;" ${!activeChar || this.isBusy ? 'disabled' : ''}>
                    Hỏi NPC
                  </button>
                </div>
                ${
                  this.lastNpcAnswer && this.lastNpcAnswer.entityId === det.entityId
                    ? `
                  <div class="lore-npc-answer">
                    <div class="lore-meta-line">
                      <strong>${escapeHtml(this.lastNpcAnswer.npcName)}</strong>
                      <span aria-hidden="true">·</span>
                      <span>${escapeHtml(NPC_RELIABILITY_LABELS[this.lastNpcAnswer.reliability])}</span>
                      ${
                        this.lastNpcAnswer.referencedSource
                          ? `<span aria-hidden="true">·</span><span>Nguồn: ${escapeHtml(this.lastNpcAnswer.referencedSource)}</span>`
                          : ''
                      }
                    </div>
                    <p style="font-size:0.86rem; margin-top:5px;">"${escapeHtml(this.lastNpcAnswer.answerText)}"</p>
                  </div>
                `
                    : ''
                }
              </div>
            `
                : `<p class="field-hint">Chọn một mục tri thức bên trái để xem chi tiết và điều tra.</p>`
            }
          </div>
        </section>
      </div>
    `;
  }

  private renderGraphTab(): string {
    const sg = this.subgraph;
    const nodeOptions = sg?.nodes ?? [];
    const svgHtml = sg ? this.renderGraphSvg(sg) : '<p class="field-hint">Chưa có dữ liệu đồ thị.</p>';

    return `
      <section class="grimoire-card">
        <div class="card-inner">
          <h3 class="panel-heading" style="font-size:1.05rem;">Mạng Lưới Liên Kết Lịch Sử &amp; Thực Thể (Tải Từng Nhánh)</h3>
          <p class="panel-subtitle" style="margin-bottom:10px;">
            Chỉ truy vấn đồ thị con quanh thực thể đang chọn (tối đa ${this.graphDepth} bước, giới hạn 16 nút) để đảm bảo mượt trên điện thoại RAM 2GB. Nhấn vào nút trên sơ đồ để đổi tâm.
          </p>

          <div class="lore-filter-row">
            <select id="lore-graph-root" class="input-field" style="min-width:220px;">
              ${this.buildRootPickerOptions(this.graphRootId)}
            </select>
            <select id="lore-graph-depth" class="input-field" style="width:auto; min-width:130px;">
              <option value="1" ${this.graphDepth === 1 ? 'selected' : ''}>Độ sâu: 1 bước</option>
              <option value="2" ${this.graphDepth === 2 ? 'selected' : ''}>Độ sâu: 2 bước</option>
            </select>
            <select id="lore-graph-rel" class="input-field" style="width:auto; min-width:170px;">
              <option value="all" ${this.graphRelationFilter === 'all' ? 'selected' : ''}>Mọi loại liên kết</option>
              ${Object.entries(LORE_RELATION_LABELS)
                .map(
                  ([k, label]) =>
                    `<option value="${k}" ${this.graphRelationFilter === k ? 'selected' : ''}>${escapeHtml(label)}</option>`
                )
                .join('')}
            </select>
            <button type="button" id="lore-graph-load-btn" class="btn btn-primary btn-sm" style="width:auto;">Cập nhật sơ đồ</button>
          </div>

          <div class="lore-graph-grid">
            <div class="lore-graph-canvas-wrap">
              ${svgHtml}
            </div>
            <div class="lore-graph-side">
              <h4 style="font-size:0.9rem; color:var(--gold-primary); margin-bottom:8px;">
                Liên kết hiển thị (${sg?.edges.length ?? 0})${sg?.truncatedForBudget ? ' · Đã cắt gọn giữ RAM' : ''}
              </h4>
              <div class="lore-edges-list">
                ${
                  sg && sg.edges.length > 0
                    ? sg.edges
                        .map((edge) => {
                          const srcTitle =
                            nodeOptions.find((n) => n.entityId === edge.sourceEntityId)?.title ??
                            edge.sourceEntityId;
                          const tgtTitle =
                            nodeOptions.find((n) => n.entityId === edge.targetEntityId)?.title ??
                            edge.targetEntityId;
                          return `
                        <div class="lore-edge-item">
                          <div><strong>${escapeHtml(srcTitle)}</strong> → <em>${escapeHtml(getRelationTypeLabel(edge.relationType))}</em> → <strong>${escapeHtml(tgtTitle)}</strong></div>
                          <div class="field-hint">${escapeHtml(LORE_VERIFICATION_LABELS[edge.trustStatus])} · Nguồn: ${escapeHtml(edge.verificationSource)}</div>
                        </div>
                      `;
                        })
                        .join('')
                    : `<p class="field-hint">Chưa có liên kết công khai nào trong phạm vi này.</p>`
                }
              </div>

              <div class="lore-path-box">
                <h4 style="font-size:0.88rem; color:var(--gold-primary); margin-bottom:6px;">Tìm Đường Liên Hệ Ngắn Nhất</h4>
                <div class="lore-filter-inline">
                  <select id="lore-path-target" class="input-field">
                    ${this.buildRootPickerOptions(this.pathTargetId)}
                  </select>
                  <button type="button" id="lore-find-path-btn" class="btn btn-ghost btn-sm" style="width:auto;">Tìm đường</button>
                </div>
                ${
                  this.pathSearched
                    ? this.foundPath && this.foundPath.length > 0
                      ? `<div class="lore-path-result">
                          ${this.foundPath
                            .map(
                              (step) =>
                                `<div>• ${escapeHtml(step.sourceEntityId)} —[<em>${escapeHtml(step.relationLabel)}</em>]→ ${escapeHtml(step.targetEntityId)}</div>`
                            )
                            .join('')}
                        </div>`
                      : `<div class="field-hint" style="margin-top:6px;">Không tìm thấy chuỗi liên kết công khai trong phạm vi 4 bước.</div>`
                    : ''
                }
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  private renderGraphSvg(sg: LoreGraphSubgraph): string {
    const w = 560;
    const h = 340;
    const cx = w / 2;
    const cy = h / 2;

    const positioned = new Map<string, { x: number; y: number }>();
    positioned.set(sg.rootEntityId, { x: cx, y: cy });

    const depth1 = sg.nodes.filter((n) => n.entityId !== sg.rootEntityId && n.depth === 1);
    const depth2 = sg.nodes.filter((n) => n.entityId !== sg.rootEntityId && n.depth >= 2);

    depth1.forEach((node, idx) => {
      const angle = (Math.PI * 2 * idx) / Math.max(1, depth1.length) - Math.PI / 2;
      positioned.set(node.entityId, {
        x: Math.round(cx + Math.cos(angle) * 105),
        y: Math.round(cy + Math.sin(angle) * 86),
      });
    });

    depth2.forEach((node, idx) => {
      const angle = (Math.PI * 2 * idx) / Math.max(1, depth2.length) - Math.PI / 3;
      positioned.set(node.entityId, {
        x: Math.round(cx + Math.cos(angle) * 215),
        y: Math.round(cy + Math.sin(angle) * 140),
      });
    });

    const lines = sg.edges
      .map((edge) => {
        const a = positioned.get(edge.sourceEntityId);
        const b = positioned.get(edge.targetEntityId);
        if (!a || !b) return '';
        const stroke = edge.secretTier !== 'public' ? '#7aa6c6' : '#856c3a';
        const dash = edge.trustStatus === 'RUMORED' || edge.trustStatus === 'LEGENDARY' ? 'stroke-dasharray="4 3"' : '';
        return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${stroke}" stroke-width="1.5" ${dash} opacity="0.75" />`;
      })
      .join('');

    const nodes = sg.nodes
      .map((node) => {
        const pos = positioned.get(node.entityId);
        if (!pos) return '';
        const isRoot = node.entityId === sg.rootEntityId;
        const r = isRoot ? 18 : node.depth === 1 ? 13 : 10;
        const fill = isRoot ? '#dfb858' : node.kind === 'npc' ? '#5897a8' : node.kind === 'historical_event' ? '#a66d4f' : '#2f2419';
        const stroke = isRoot ? '#fff1c9' : '#b89448';
        const shortLabel = node.title.length > 20 ? `${node.title.slice(0, 18)}…` : node.title;
        return `
          <g class="lore-graph-node" data-graph-node="${escapeHtml(node.entityId)}" style="cursor:pointer;">
            <title>${escapeHtml(node.title)} (${escapeHtml(NODE_KIND_LABELS[node.kind] ?? node.kind)})</title>
            <circle cx="${pos.x}" cy="${pos.y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.8" />
            <text x="${pos.x}" y="${pos.y + r + 12}" text-anchor="middle" fill="#e6dcc8" font-size="10.5">${escapeHtml(shortLabel)}</text>
          </g>
        `;
      })
      .join('');

    return `
      <svg viewBox="0 0 ${w} ${h}" class="lore-graph-svg" role="img" aria-label="Sơ đồ mạng lưới liên kết tri thức">
        <rect width="${w}" height="${h}" rx="10" fill="#100d0b" />
        ${lines}
        ${nodes}
      </svg>
    `;
  }

  private buildRootPickerOptions(selectedId: string): string {
    const candidates: Array<{ id: string; label: string }> = [
      { id: 'lore_loc_academy_moonshadow', label: 'Học Viện Phép Thuật Ánh Trăng Đen' },
      { id: 'lore_loc_amber_town', label: 'Phố Đèn Hổ Phách & Hẻm Xéo' },
      { id: 'lore_loc_starlight_sanctum', label: 'Tàn Tích Đền Cổ Nguyệt Tộc' },
      { id: 'lore_loc_sealed_archive', label: 'Phòng Lưu Trữ Niêm Phong' },
      { id: 'lore_char_four_founders', label: 'Tứ Đại Sáng Lập Hogwarts' },
      { id: 'lore_art_mirror_of_echoes', label: 'Chiếc Gương Vọng Âm' },
      { id: 'lore_art_elara_broken_compass', label: 'La Bàn Đá Vỡ Của Elara' },
      { id: 'lore_org_lunar_ancients', label: 'Hội Nguyệt Tộc Cổ' },
      { id: 'npc_hp_dumbledore', label: 'Albus Dumbledore' },
      { id: 'npc_hp_snape', label: 'Severus Snape' },
      { id: 'npc_hp_hermione', label: 'Hermione Granger' },
      { id: 'npc_hp_harry', label: 'Harry Potter' },
      { id: 'npc_orig_elara_voss', label: 'Giáo sư Elara Voss' },
      { id: 'hevt_founders_charter', label: 'Sự kiện: Hiến Chương Tứ Đại Sáng Lập' },
      { id: 'hevt_mirror_vault_sealing', label: 'Sự kiện: Niêm Phong Hầm Gương Thời Gian' },
      { id: 'hevt_starfall_ward_convergence', label: 'Sự kiện: Hồi Phục Kết Giới Sao Rơi' },
    ];
    return candidates
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
      )
      .join('');
  }

  private renderJournalTab(activeChar: WizardCharacter | null): string {
    if (!activeChar) {
      return `
        <section class="grimoire-card">
          <div class="card-inner">
            <p class="field-hint">Hãy tạo hoặc chọn nhân vật để xem Nhật Ký Khám Phá và ghi nhận Biến đổi Lịch sử cá nhân.</p>
          </div>
        </section>
      `;
    }

    const res = this.journalResult;
    const eventsForBranch = this.timelineResult?.items ?? [];

    return `
      <div class="lore-two-col">
        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading" style="font-size:1.05rem;">Nhật Ký Khám Phá Tri Thức (${res?.totalItems ?? 0})</h3>
            <div class="lore-filter-inline" style="margin-bottom:10px;">
              <select id="lore-journal-filter" class="input-field">
                <option value="all" ${this.journalStateFilter === 'all' ? 'selected' : ''}>Mọi trạng thái khám phá</option>
                ${Object.entries(LORE_DISCOVERY_STATE_LABELS)
                  .filter(([k]) => k !== 'unseen')
                  .map(
                    ([k, label]) =>
                      `<option value="${k}" ${this.journalStateFilter === k ? 'selected' : ''}>${escapeHtml(label)}</option>`
                  )
                  .join('')}
              </select>
              <button type="button" id="lore-backup-export-btn" class="btn btn-ghost btn-sm" style="width:auto;">
                Kiểm tra &amp; Xuất Backup
              </button>
            </div>

            ${
              this.backupPreview
                ? `<div class="lore-banner is-info tabular-nums">
                    Bản sao lưu hợp lệ lúc ${escapeHtml(this.backupPreview.createdAt)} · Checksum: <code>${escapeHtml(this.backupPreview.checksum)}</code> · Kích thước ${(this.backupPreview.byteLength / 1024).toFixed(1)} KB
                  </div>`
                : ''
            }

            <div class="lore-cards-stack">
              ${
                res && res.items.length > 0
                  ? res.items
                      .map(
                        (row) => `
                    <div class="lore-record-card">
                      <div class="lore-record-title">${escapeHtml(row.title)}</div>
                      <div class="lore-meta-line tabular-nums">
                        <span>${escapeHtml(LORE_DISCOVERY_STATE_LABELS[row.knowledge.knowledgeState] ?? row.knowledge.knowledgeState)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Độ chắc chắn: ${row.knowledge.verificationScore}/100</span>
                        <span aria-hidden="true">·</span>
                        <span>Phương thức: ${escapeHtml(row.knowledge.discoveredVia.map((m) => DISCOVERY_METHOD_LABELS[m] ?? m).join(', '))}</span>
                      </div>
                      ${
                        row.knowledge.notes.length > 0
                          ? `<p class="field-hint" style="margin-top:4px;">Ghi chú: ${escapeHtml(row.knowledge.notes[row.knowledge.notes.length - 1])}</p>`
                          : ''
                      }
                    </div>
                  `
                      )
                      .join('')
                  : `<p class="field-hint">Chưa có ghi nhận nào khớp bộ lọc.</p>`
              }
            </div>
            ${this.renderPagination('jrn', res)}
          </div>
        </section>

        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading" style="font-size:1.05rem;">Ghi Nhận Nhánh Biến Đổi Lịch Sử</h3>
            <p class="panel-subtitle" style="margin-bottom:10px;">
              Hồ sơ lịch sử gốc luôn được bảo toàn bất biến. Nhân vật có thể ghi nhận diễn biến nhánh cá nhân hoặc nhánh giả định (alternate), còn lịch sử thế giới chung chỉ mở qua sự kiện hợp lệ.
            </p>
            <form id="lore-revision-form" class="lore-form-stack">
              <label class="field-label">
                Sự kiện lịch sử mục tiêu
                <select id="lore-rev-target" class="input-field">
                  ${
                    eventsForBranch.length > 0
                      ? eventsForBranch
                          .map(
                            (ev) => `<option value="${escapeHtml(ev.eventId)}">${escapeHtml(ev.title)}</option>`
                          )
                          .join('')
                      : `<option value="hevt_mirror_vault_sealing">Niêm Phong Hầm Gương Thời Gian</option>`
                  }
                </select>
              </label>
              <label class="field-label">
                Nhánh lịch sử
                <select id="lore-rev-branch" class="input-field">
                  <option value="personal">Nhánh cá nhân của nhân vật</option>
                  <option value="alternate">Nhánh rẽ giả định (Alternate Timeline)</option>
                  <option value="shared_multiplayer">Thử ghi thẳng Thế Giới Chung (Kiểm tra chặn phân quyền)</option>
                </select>
              </label>
              <label class="field-label">
                Nguyên nhân biến đổi
                <input id="lore-rev-cause" class="input-field" required placeholder="Ví dụ: Phát hiện manh mối mới tại Phòng Lưu Trữ..." />
              </label>
              <label class="field-label">
                Kết quả / Diễn giải mới
                <textarea id="lore-rev-outcome" class="input-field" rows="3" required placeholder="Mô tả diễn biến lịch sử theo dấu ấn mới..."></textarea>
              </label>
              <label class="field-label">
                Hệ quả trực tiếp
                <input id="lore-rev-conseq" class="input-field" required placeholder="Ảnh hưởng ngay tới góc nhìn của nhân vật..." />
              </label>
              <button type="submit" class="btn btn-primary btn-sm" ${this.isBusy ? 'disabled' : ''}>
                Lưu biến đổi lịch sử
              </button>
            </form>
          </div>
        </section>
      </div>
    `;
  }

  private renderLegacyTab(activeChar: WizardCharacter | null): string {
    if (!activeChar || !this.legacyOverview) {
      return `
        <section class="grimoire-card">
          <div class="card-inner">
            <p class="field-hint">Hãy tạo hoặc chọn nhân vật để tổng hợp Di Sản Lịch Sử &amp; Dư Âm Tiền Kiếp.</p>
          </div>
        </section>
      `;
    }

    const lg = this.legacyOverview;
    return `
      <section class="grimoire-card">
        <div class="card-inner">
          <h3 class="panel-heading" style="font-size:1.08rem;">Di Sản Lịch Sử &amp; Dư Âm Tiền Kiếp — ${escapeHtml(lg.characterName)}</h3>
          <p class="panel-subtitle" style="margin-bottom:12px;">
            Tổng hợp trực tiếp từ Sổ Quyết Định Sự Kiện (Prompt 08), Biên Niên Sử Thế Giới Sống (Prompt 09), Ký Ức NPC (Prompt 06) và Nhật Ký Khám Phá (Prompt 11) — không lưu trùng dữ liệu.
          </p>

          <div class="lore-metrics-grid tabular-nums">
            <div class="lore-metric-card">
              <div class="field-hint">Quyết định cốt truyện đã ghi</div>
              <div class="lore-metric-val">${lg.totalDecisionsLogged}</div>
            </div>
            <div class="lore-metric-card">
              <div class="field-hint">Biên niên sử Thế giới Sống</div>
              <div class="lore-metric-val">${lg.totalWorldChronicleEntries}</div>
            </div>
            <div class="lore-metric-card">
              <div class="field-hint">Tri thức đã xác minh</div>
              <div class="lore-metric-val">${lg.discoveredVerifiedCount}</div>
            </div>
            <div class="lore-metric-card">
              <div class="field-hint">Bí mật bị che giấu đã mở</div>
              <div class="lore-metric-val">${lg.discoveredSecretCount}</div>
            </div>
          </div>

          <div class="lore-two-col" style="margin-top:14px;">
            <div class="lore-record-card">
              <h4 style="font-size:0.9rem; color:var(--gold-primary); margin-bottom:6px;">Dấu Ấn Trong Ký Ức NPC &amp; Học Viện</h4>
              ${
                lg.npcStoriesAboutPlayer.length > 0
                  ? lg.npcStoriesAboutPlayer.map((s) => `<p style="font-size:0.84rem; margin-bottom:4px;">• ${escapeHtml(s)}</p>`).join('')
                  : `<p class="field-hint">Chưa có NPC nào lưu ký ức sự kiện nổi bật về nhân vật này.</p>`
              }
              ${
                lg.leftBehindArtifactsOrNotes.length > 0
                  ? `<div style="margin-top:8px;">
                      <div class="field-hint">Ghi chép &amp; Di sản thế giới:</div>
                      ${lg.leftBehindArtifactsOrNotes.map((n) => `<div style="font-size:0.83rem;">• ${escapeHtml(n)}</div>`).join('')}
                    </div>`
                  : ''
              }
            </div>

            <div class="lore-record-card">
              <h4 style="font-size:0.9rem; color:var(--gold-primary); margin-bottom:6px;">Cấu Trúc Tiền Kiếp Sẵn Sàng Cho Nhật Ký Luân Hồi (Prompt 14)</h4>
              <div class="lore-meta-line tabular-nums">
                <span>Dòng dõi: <strong>${escapeHtml(lg.pastLivesStub.lineageTag)}</strong></span>
                <span aria-hidden="true">·</span>
                <span>Dấu chân lịch sử: <strong>${lg.pastLivesStub.historicalFootprintCount}</strong></span>
                <span aria-hidden="true">·</span>
                <span>Bí mật kế thừa: <strong>${lg.pastLivesStub.verifiedSecretCount}</strong></span>
              </div>
              <div style="margin-top:8px; font-size:0.83rem; color:var(--text-secondary);">
                <strong>Hạt giống kế thừa (PastLivesArchiveStub):</strong>
                ${lg.pastLivesStub.inheritedSeedsForPrompt14.map((seed) => `<div>• <code>${escapeHtml(seed)}</code></div>`).join('')}
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  private renderPagination(prefix: string, res: PaginatedResult<unknown> | null): string {
    if (!res || res.totalPages <= 1) return '';
    return `
      <div class="lore-pagination tabular-nums">
        <button type="button" class="btn btn-ghost btn-sm" data-page-prev="${prefix}" ${res.page <= 1 ? 'disabled' : ''}>
          Trang trước
        </button>
        <span class="field-hint">Trang ${res.page} / ${res.totalPages} (${res.totalItems} mục)</span>
        <button type="button" class="btn btn-ghost btn-sm" data-page-next="${prefix}" ${!res.hasMore ? 'disabled' : ''}>
          Trang sau
        </button>
      </div>
    `;
  }

  private bindEvents(activeChar: WizardCharacter | null): void {
    const playerId = this.engine.dataManager.getActivePlayerId();

    this.root.querySelector('#lore-go-creator')?.addEventListener('click', () => {
      this.onNavigateToCreator();
    });

    this.root.querySelector('#lore-char-select')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      this.activeCharacterId = val;
      this.lastNpcAnswer = null;
      this.expandedComparisonEventId = null;
      this.timelinePage = 1;
      this.encPage = 1;
      this.journalPage = 1;
      void this.refreshView(val);
    });

    this.root.querySelector('#lore-sync-server-btn')?.addEventListener('click', async () => {
      this.isBusy = true;
      this.render();
      const serverEras = await this.mpLoreClient.fetchServerEras(activeChar?.identity.characterId);
      if (serverEras) {
        this.eras = serverEras;
        this.statusBanner = {
          tone: 'success',
          text: `Đã đối chiếu ${serverEras.length} kỷ nguyên trực tiếp từ máy chủ Thế Giới Chung.`,
        };
      } else {
        this.statusBanner = {
          tone: 'error',
          text: 'Chưa thể đồng bộ từ máy chủ Online — tiếp tục sử dụng dữ liệu cục bộ.',
        };
      }
      this.isBusy = false;
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-lore-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.loreTab as LoreSubTab;
        if (nextTab && nextTab !== this.activeSubTab) {
          this.activeSubTab = nextTab;
          this.statusBanner = null;
          void this.refreshView();
        }
      });
    });

    // Timeline events
    this.root.querySelectorAll<HTMLButtonElement>('[data-era-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedEraId = btn.dataset.eraPick ?? 'all';
        this.timelinePage = 1;
        void this.refreshView();
      });
    });

    this.root.querySelector('#lore-tl-apply')?.addEventListener('click', () => {
      const qEl = this.root.querySelector('#lore-tl-search') as HTMLInputElement | null;
      const vEl = this.root.querySelector('#lore-tl-verify') as HTMLSelectElement | null;
      this.timelineQuery = qEl?.value ?? '';
      this.timelineVerifyFilter = (vEl?.value as LoreVerificationStatus | 'all') ?? 'all';
      this.timelinePage = 1;
      void this.refreshView();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-compare-event]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const eventId = btn.dataset.compareEvent;
        if (!eventId || !activeChar) return;
        if (this.expandedComparisonEventId === eventId) {
          this.expandedComparisonEventId = null;
          this.comparisonData = null;
          this.render();
          return;
        }
        const res = await this.engine.loreEngine.getOriginalVsCurrentComparison({
          actorPlayerId: playerId,
          character: activeChar,
          eventId,
        });
        if (res.ok && res.data) {
          this.expandedComparisonEventId = eventId;
          this.comparisonData = {
            originalOutcome: res.data.originalRecord.outcome,
            currentOutcome: res.data.currentOutcome,
            revisions: res.data.revisions,
          };
          this.render();
        }
      });
    });

    // Encyclopedia events
    this.root.querySelector('#lore-enc-apply')?.addEventListener('click', () => {
      const qEl = this.root.querySelector('#lore-enc-search') as HTMLInputElement | null;
      const cEl = this.root.querySelector('#lore-enc-cat') as HTMLSelectElement | null;
      const dEl = this.root.querySelector('#lore-enc-disc') as HTMLSelectElement | null;
      this.encQuery = qEl?.value ?? '';
      this.encCategory = (cEl?.value as LoreEntityCategory | 'all') ?? 'all';
      this.encDiscoveryFilter = (dEl?.value as typeof this.encDiscoveryFilter) ?? 'all';
      this.encPage = 1;
      void this.refreshView();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-select-entry]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedEntryId = btn.dataset.selectEntry ?? null;
        this.lastNpcAnswer = null;
        void this.refreshView();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-investigate]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!activeChar || !this.selectedEntryId) return;
        const method = btn.dataset.investigate as DiscoveryMethod;
        this.isBusy = true;
        this.render();
        const res = await this.engine.loreEngine.discoverLore({
          actorPlayerId: playerId,
          character: activeChar,
          entityId: this.selectedEntryId,
          method,
          sourceId: `Điều tra thực địa (${DISCOVERY_METHOD_LABELS[method] ?? method})`,
        });
        if (res.ok && res.data) {
          if (this.engine.multiplayerClient.isAuthenticated()) {
            await this.mpLoreClient.syncDiscoveryToServer({
              characterId: activeChar.identity.characterId,
              entityId: this.selectedEntryId,
              method,
              sourceId: 'Điều tra từ Bách khoa',
            });
          }
          this.statusBanner = {
            tone: 'success',
            text: res.data.newlyUnlockedSecret
              ? 'Đã giải mã thành công bí mật ẩn giấu trong hồ sơ này!'
              : `Đã cập nhật nhật ký nghiên cứu (${LORE_DISCOVERY_STATE_LABELS[res.data.knowledge.knowledgeState] ?? res.data.knowledge.knowledgeState}).`,
          };
        } else {
          this.statusBanner = {
            tone: 'error',
            text: res.error ?? 'Chưa thể giải mã mục tri thức này.',
          };
        }
        this.isBusy = false;
        await this.refreshView();
      });
    });

    this.root.querySelector('#lore-mark-doubt-btn')?.addEventListener('click', async () => {
      if (!activeChar || !this.selectedEntryId) return;
      const res = await this.engine.loreEngine.markLoreDoubtedOrShared({
        actorPlayerId: playerId,
        character: activeChar,
        entityId: this.selectedEntryId,
        action: 'doubt',
      });
      this.statusBanner = res.ok
        ? { tone: 'info', text: 'Đã đánh dấu mục này là nghi ngờ cần đối chiếu thêm.' }
        : { tone: 'error', text: res.error ?? 'Không thể cập nhật.' };
      await this.refreshView();
    });

    this.root.querySelector('#lore-mark-share-btn')?.addEventListener('click', async () => {
      if (!activeChar || !this.selectedEntryId) return;
      const res = await this.engine.loreEngine.markLoreDoubtedOrShared({
        actorPlayerId: playerId,
        character: activeChar,
        entityId: this.selectedEntryId,
        action: 'share',
      });
      if (res.ok && this.engine.multiplayerClient.isAuthenticated()) {
        await this.mpLoreClient.syncDiscoveryToServer({
          characterId: activeChar.identity.characterId,
          entityId: this.selectedEntryId,
          method: 'cross_check_sources',
          sourceId: activeChar.identity.fullName,
          shareWithWorld: true,
        });
      }
      this.statusBanner = res.ok
        ? { tone: 'success', text: 'Đã chia sẻ phát hiện này tới mạng lưới đồng hành.' }
        : { tone: 'error', text: res.error ?? 'Không thể chia sẻ.' };
      await this.refreshView();
    });

    this.root.querySelector('#lore-ai-narrate-btn')?.addEventListener('click', async () => {
      if (!this.selectedEntryId) return;
      this.isBusy = true;
      this.render();
      const res = await this.engine.loreEngine.narrateEntryWithOptionalAI({
        actorPlayerId: playerId,
        character: activeChar,
        entityId: this.selectedEntryId,
        allowAICall: true,
      });
      if (res.ok && res.data) {
        this.lastNarration = {
          entityId: this.selectedEntryId,
          text: res.data.text,
          aiGenerated: res.data.usedAI,
          note: res.data.usedAI
            ? 'Đã diễn giải văn phong thư tịch cổ bằng AI (đã kiểm duyệt an toàn)'
            : res.data.fallbackReason ?? 'Đang dùng bản sử liệu chuẩn ngoại tuyến',
        };
      } else {
        this.statusBanner = { tone: 'error', text: res.error ?? 'Không thể diễn giải thư tịch.' };
      }
      this.isBusy = false;
      this.render();
    });

    this.root.querySelector('#lore-ask-npc-btn')?.addEventListener('click', async () => {
      if (!activeChar || !this.selectedEntryId) return;
      const sel = this.root.querySelector('#lore-npc-select') as HTMLSelectElement | null;
      if (sel) this.selectedNpcId = sel.value;
      const res = await this.engine.loreEngine.askNpcAboutLore({
        actorPlayerId: playerId,
        character: activeChar,
        npcId: this.selectedNpcId,
        entityOrEventId: this.selectedEntryId,
      });
      if (res.ok && res.data) {
        this.lastNpcAnswer = res.data;
        await this.refreshView();
      } else {
        this.statusBanner = { tone: 'error', text: res.error ?? 'Không thể hỏi NPC lúc này.' };
        this.render();
      }
    });

    // Graph events
    this.root.querySelector('#lore-graph-load-btn')?.addEventListener('click', () => {
      const rEl = this.root.querySelector('#lore-graph-root') as HTMLSelectElement | null;
      const dEl = this.root.querySelector('#lore-graph-depth') as HTMLSelectElement | null;
      const relEl = this.root.querySelector('#lore-graph-rel') as HTMLSelectElement | null;
      if (rEl) this.graphRootId = rEl.value;
      if (dEl) this.graphDepth = dEl.value === '1' ? 1 : 2;
      if (relEl) this.graphRelationFilter = relEl.value;
      void this.refreshView();
    });

    this.root.querySelectorAll<SVGGElement>('[data-graph-node]').forEach((nodeEl) => {
      nodeEl.addEventListener('click', () => {
        const nextId = nodeEl.dataset.graphNode;
        if (nextId) {
          this.graphRootId = nextId;
          void this.refreshView();
        }
      });
    });

    this.root.querySelector('#lore-find-path-btn')?.addEventListener('click', async () => {
      const tEl = this.root.querySelector('#lore-path-target') as HTMLSelectElement | null;
      if (tEl) this.pathTargetId = tEl.value;
      this.foundPath = await this.engine.loreEngine.findConnectionPath({
        actorPlayerId: playerId,
        character: activeChar,
        fromEntityId: this.graphRootId,
        toEntityId: this.pathTargetId,
      });
      this.pathSearched = true;
      this.render();
    });

    // Journal & Dynamic History events
    this.root.querySelector('#lore-journal-filter')?.addEventListener('change', (e) => {
      this.journalStateFilter = (e.target as HTMLSelectElement).value as PlayerDiscoveryState | 'all';
      this.journalPage = 1;
      void this.refreshView();
    });

    this.root.querySelector('#lore-backup-export-btn')?.addEventListener('click', async () => {
      const snap = await this.engine.loreEngine.exportLoreBackup({
        actorPlayerId: playerId,
        character: activeChar,
      });
      this.backupPreview = {
        createdAt: snap.createdAt,
        checksum: snap.checksum,
        byteLength: JSON.stringify(snap).length,
      };
      this.render();
    });

    this.root.querySelector('#lore-revision-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!activeChar) return;
      const targetId = (this.root.querySelector('#lore-rev-target') as HTMLSelectElement).value;
      const branchKind = (this.root.querySelector('#lore-rev-branch') as HTMLSelectElement).value as HistoricalBranchKind;
      const cause = (this.root.querySelector('#lore-rev-cause') as HTMLInputElement).value.trim();
      const outcome = (this.root.querySelector('#lore-rev-outcome') as HTMLTextAreaElement).value.trim();
      const conseq = (this.root.querySelector('#lore-rev-conseq') as HTMLInputElement).value.trim();
      if (!cause || !outcome || !conseq) return;

      this.isBusy = true;
      this.render();
      const res = await this.engine.loreEngine.applyDynamicHistoryChange({
        actorId: playerId,
        actorRole: 'player',
        actorName: activeChar.identity.fullName,
        character: activeChar,
        branchKind,
        targetType: 'event',
        targetId,
        cause,
        newOutcomeOrBody: outcome,
        impactScope: branchKind === 'shared_multiplayer' ? 'shared_world' : 'personal',
        directConsequence: conseq,
        longTermConsequence: `Tiếp nối biến đổi từ nhánh ${branchKind}.`,
      });
      if (res.ok) {
        this.statusBanner = {
          tone: 'success',
          text: 'Đã ghi nhận biến đổi lịch sử mới (hồ sơ gốc vẫn giữ nguyên bất biến).',
        };
      } else {
        this.statusBanner = {
          tone: 'error',
          text: res.error ?? 'Thao tác bị từ chối.',
        };
      }
      this.isBusy = false;
      await this.refreshView();
    });

    // Pagination buttons
    this.root.querySelectorAll<HTMLButtonElement>('[data-page-prev]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.pagePrev;
        if (kind === 'tl' && this.timelinePage > 1) this.timelinePage -= 1;
        if (kind === 'enc' && this.encPage > 1) this.encPage -= 1;
        if (kind === 'jrn' && this.journalPage > 1) this.journalPage -= 1;
        void this.refreshView();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-page-next]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.pageNext;
        if (kind === 'tl') this.timelinePage += 1;
        if (kind === 'enc') this.encPage += 1;
        if (kind === 'jrn') this.journalPage += 1;
        void this.refreshView();
      });
    });
  }
}
