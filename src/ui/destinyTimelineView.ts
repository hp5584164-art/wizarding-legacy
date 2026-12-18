import type { WorldEngine } from '../engine/worldEngine';
import { MpTimelineClient, type ServerTimelineOverview } from '../multiplayer/mpTimelineClient';
import type { WizardCharacter } from '../types/character';
import {
  CANON_MODE_LABELS,
  DECISION_TIER_LABELS,
  DESTINY_CATEGORY_LABELS,
  DESTINY_STATUS_LABELS,
  DIVERGENCE_LEVEL_LABELS,
  TIMELINE_STATUS_LABELS,
  type CanonCompatibilityMode,
  type DestinyCategory,
  type DestinyTimelineDashboardSnapshot,
  type TimelineComparisonResult,
  type TimelineMergeConflict,
  type TimelineOwnershipScope,
} from '../types/destinyTimeline';
import type { WorldTimeSnapshot } from '../types/worldMap';

type DestinySubTab = 'destiny_chains' | 'timeline_tree' | 'compare_legacy';

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class DestinyTimelineView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly mpTimelineClient: MpTimelineClient;
  private readonly onNavigateToCreator: () => void;

  private characters: WizardCharacter[] = [];
  private activeCharacterId: string | null = null;
  private snapshot: DestinyTimelineDashboardSnapshot | null = null;
  private serverOverview: ServerTimelineOverview | null = null;
  private worldTime: WorldTimeSnapshot | null = null;

  private activeSubTab: DestinySubTab = 'destiny_chains';
  private aiInsight: { text: string; usedAI: boolean } | null = null;
  private compareLeftId = 'tl_root_canon_1991';
  private compareRightId = 'tl_root_canon_1991';
  private comparePage = 1;
  private comparisonResult: TimelineComparisonResult | null = null;
  private mergePreview: {
    sourceId: string;
    targetId: string;
    conflicts: TimelineMergeConflict[];
  } | null = null;
  private statusBanner: { tone: 'info' | 'success' | 'error'; text: string } | null = null;
  private isBusy = false;

  constructor(
    root: HTMLElement,
    engine: WorldEngine,
    options: { onNavigateToCreator: () => void }
  ) {
    this.root = root;
    this.engine = engine;
    this.mpTimelineClient = new MpTimelineClient(engine.multiplayerClient);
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

    this.worldTime = await this.engine.worldManager.getWorldTime();
    const activeChar = this.getActiveCharacter();

    if (activeChar) {
      await this.engine.ensureCharacterProgression(activeChar);
      const snapRes = await this.engine.timelineBranchEngine.getDashboardSnapshot(
        playerId,
        activeChar
      );
      this.snapshot = snapRes.ok && snapRes.data ? snapRes.data : null;

      if (this.snapshot) {
        const branches = this.snapshot.allTimelines;
        if (!branches.some((b) => b.timelineId === this.compareLeftId)) {
          this.compareLeftId = 'tl_root_canon_1991';
        }
        if (!branches.some((b) => b.timelineId === this.compareRightId)) {
          this.compareRightId =
            branches.find((b) => b.timelineId !== this.compareLeftId)?.timelineId ??
            this.snapshot.activeTimeline.timelineId;
        }
        await this.refreshComparisonData();
      }
    } else {
      this.snapshot = null;
      this.comparisonResult = null;
    }

    if (this.engine.multiplayerClient.isAuthenticated()) {
      this.serverOverview = await this.mpTimelineClient.fetchOverview(
        activeChar?.identity.characterId
      );
    } else {
      this.serverOverview = null;
    }

    this.render();
  }

  private async refreshComparisonData(): Promise<void> {
    const activeChar = this.getActiveCharacter();
    if (!activeChar) return;
    const playerId = this.engine.dataManager.getActivePlayerId();
    const loaded = await this.engine.timelineBranchEngine.loadStore(playerId, activeChar);
    if (!loaded.ok || !loaded.data) return;
    const compRes = this.engine.timelineBranchEngine.compareTimelines(
      loaded.data,
      this.compareLeftId,
      this.compareRightId,
      this.comparePage,
      6
    );
    this.comparisonResult = compRes.ok && compRes.data ? compRes.data : null;
  }

  private render(): void {
    const activeChar = this.getActiveCharacter();
    const recovery = this.engine.timelineBranchEngine.getRecoveryNotice();

    if (!activeChar || !this.snapshot) {
      this.root.innerHTML = `
        <section class="grimoire-card">
          <div class="card-inner">
            <h2 class="panel-heading">Vận Mệnh, Hậu Quả &amp; Dòng Thời Gian Thay Thế</h2>
            <p class="panel-subtitle">
              Bạn cần có ít nhất một phù thủy để theo dõi quỹ đạo vận mệnh, chuỗi hậu quả dài hạn và rẽ nhánh đa dòng thời gian.
            </p>
            <button type="button" id="dt-go-creator" class="btn btn-primary btn-sm" style="width:auto;">
              Tạo Nhân Vật Phù Thủy Mới
            </button>
          </div>
        </section>
      `;
      this.root.querySelector('#dt-go-creator')?.addEventListener('click', () => {
        this.onNavigateToCreator();
      });
      return;
    }

    const snap = this.snapshot;
    const activeBranch = snap.activeTimeline;
    const primaryPath = snap.destinyProfile.currentPrimaryDirectionId
      ? snap.destinyProfile.pathsById[snap.destinyProfile.currentPrimaryDirectionId]
      : null;

    this.root.innerHTML = `
      <div class="lore-shell">
        <section class="grimoire-card">
          <div class="card-inner">
            <div class="lore-topbar">
              <div>
                <h2 class="panel-heading" style="margin-bottom:4px;">Vận Mệnh, Chuỗi Hậu Quả &amp; Đa Dòng Thời Gian</h2>
                <div class="canon-meta-line">
                  <span>Nhánh đang hoạt động: <strong>${escapeHtml(activeBranch.timelineName)}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span>${escapeHtml(DIVERGENCE_LEVEL_LABELS[activeBranch.divergenceLevel])}</span>
                  <span aria-hidden="true">·</span>
                  <span>${escapeHtml(CANON_MODE_LABELS[activeBranch.compatibilityMode])}</span>
                  ${
                    this.worldTime
                      ? `<span aria-hidden="true">·</span><span class="tabular-nums">${escapeHtml(this.worldTime.formattedTime)} ${escapeHtml(this.worldTime.formattedDate)}</span>`
                      : ''
                  }
                </div>
              </div>
              <div class="lore-char-controls">
                <select id="dt-char-select" class="field-input" style="min-width:200px; min-height:44px;" aria-label="Chọn nhân vật">
                  ${this.characters
                    .map(
                      (c) => `
                        <option value="${escapeHtml(c.identity.characterId)}" ${c.identity.characterId === activeChar.identity.characterId ? 'selected' : ''}>
                          ${escapeHtml(c.identity.fullName)} (${escapeHtml(c.identity.nickname || c.background.magicLineage)})
                        </option>
                      `
                    )
                    .join('')}
                </select>
                <button type="button" class="btn btn-ghost btn-sm canon-nav-btn" data-advance-mins="120" ${this.isBusy ? 'disabled' : ''}>
                  +2 Giờ
                </button>
                <button type="button" class="btn btn-ghost btn-sm canon-nav-btn" data-advance-mins="1440" ${this.isBusy ? 'disabled' : ''}>
                  +1 Ngày
                </button>
              </div>
            </div>

            <div class="canon-kpi-grid">
              <div class="canon-kpi-item">
                <span class="canon-kpi-label">Tuyến Vận Mệnh Chính</span>
                <span class="canon-kpi-val" style="font-size:1rem;">${escapeHtml(primaryPath?.title ?? 'Tự do định hình')}</span>
              </div>
              <div class="canon-kpi-item">
                <span class="canon-kpi-label">Chuỗi Hậu Quả Đang Chạy</span>
                <span class="canon-kpi-val tabular-nums">${snap.activeChains.length} / Hoàn tất ${snap.completedChainsCount}</span>
              </div>
              <div class="canon-kpi-item">
                <span class="canon-kpi-label">Nhánh Thời Gian</span>
                <span class="canon-kpi-val tabular-nums">${snap.activeBranchesCount} mở · ${snap.archivedBranchesCount} lưu trữ</span>
              </div>
              <div class="canon-kpi-item">
                <span class="canon-kpi-label">Cấp Rẽ Nhánh Hiện Tại</span>
                <span class="canon-kpi-val tabular-nums">Cấp ${activeBranch.divergenceLevel}/5</span>
              </div>
            </div>

            <div class="lore-subtabs" role="tablist" aria-label="Phân hệ Vận mệnh và Dòng thời gian">
              <button type="button" class="btn btn-sm lore-subtab-btn ${this.activeSubTab === 'destiny_chains' ? 'btn-primary' : 'btn-ghost'}" data-dt-tab="destiny_chains">
                Vận Mệnh &amp; Chuỗi Hậu Quả
              </button>
              <button type="button" class="btn btn-sm lore-subtab-btn ${this.activeSubTab === 'timeline_tree' ? 'btn-primary' : 'btn-ghost'}" data-dt-tab="timeline_tree">
                Cây Dòng Thời Gian &amp; Rẽ Nhánh
              </button>
              <button type="button" class="btn btn-sm lore-subtab-btn ${this.activeSubTab === 'compare_legacy' ? 'btn-primary' : 'btn-ghost'}" data-dt-tab="compare_legacy">
                So Sánh, Tái Tính Toán &amp; Di Sản (P14)
              </button>
            </div>

            ${
              recovery
                ? `<div class="lore-banner is-info">${escapeHtml(recovery)}</div>`
                : ''
            }
            ${
              this.statusBanner
                ? `<div class="lore-banner is-${this.statusBanner.tone}">${escapeHtml(this.statusBanner.text)}</div>`
                : ''
            }
          </div>
        </section>

        ${this.activeSubTab === 'destiny_chains' ? this.renderDestinyAndChainsTab(snap) : ''}
        ${this.activeSubTab === 'timeline_tree' ? this.renderTimelineTreeTab(snap) : ''}
        ${this.activeSubTab === 'compare_legacy' ? this.renderCompareAndLegacyTab(snap) : ''}
      </div>
    `;

    this.bindEvents();
  }

  private renderDestinyAndChainsTab(snap: DestinyTimelineDashboardSnapshot): string {
    const paths = Object.values(snap.destinyProfile.pathsById);
    const hasKey = this.engine.getSnapshot().hasSavedKey;

    return `
      <div class="destiny-grid-two">
        <section class="grimoire-card">
          <div class="card-inner">
            <div class="lore-record-head">
              <div>
                <h3 class="panel-heading" style="margin-bottom:2px;">Quỹ Đạo Vận Mệnh (Quyền Tự Quyết)</h3>
                <p class="field-hint" style="margin-bottom:0;">
                  Vận mệnh chỉ định hình xu hướng theo lựa chọn &amp; hành vi — bạn luôn có toàn quyền đổi hướng hoặc tự định nghĩa con đường riêng.
                </p>
              </div>
              <button type="button" id="dt-ai-insight-btn" class="btn btn-ghost btn-sm canon-nav-btn" ${this.isBusy ? 'disabled' : ''}>
                ${hasKey ? 'Luận Giải Vận Mệnh AI' : 'Tổng Kết Xu Hướng (Offline)'}
              </button>
            </div>

            ${
              this.aiInsight
                ? `
                  <div class="lore-secret-box" style="margin-bottom:12px;">
                    <strong>${this.aiInsight.usedAI ? 'Góc nhìn AI tham khảo (không ép số phận):' : 'Tổng kết nội bộ:'}</strong>
                    <p style="margin:4px 0 0; color:var(--text-primary);">${escapeHtml(this.aiInsight.text)}</p>
                  </div>
                `
                : ''
            }

            <div class="lore-cards-stack">
              ${paths
                .map((p) => {
                  const isPrimary = snap.destinyProfile.currentPrimaryDirectionId === p.pathId;
                  return `
                    <article class="lore-record-card">
                      <div class="lore-record-head">
                        <div>
                          <div class="lore-record-title">${escapeHtml(p.title)}</div>
                          <div class="canon-meta-line">
                            <span>${escapeHtml(DESTINY_CATEGORY_LABELS[p.category])}</span>
                            <span aria-hidden="true">·</span>
                            <strong>${escapeHtml(DESTINY_STATUS_LABELS[p.status])}</strong>
                            <span aria-hidden="true">·</span>
                            <span class="tabular-nums">Xu hướng ${p.affinityScore}%</span>
                            ${isPrimary ? '<span aria-hidden="true">·</span><strong>Hướng chính</strong>' : ''}
                          </div>
                        </div>
                        <div class="lore-action-row">
                          ${
                            !isPrimary && p.status !== 'ABANDONED'
                              ? `<button type="button" class="btn btn-primary btn-sm" style="min-height:44px;" data-select-path="${escapeHtml(p.pathId)}" ${this.isBusy ? 'disabled' : ''}>Chọn hướng chính</button>`
                              : ''
                          }
                          ${
                            p.status !== 'ABANDONED'
                              ? `<button type="button" class="btn btn-ghost btn-sm" style="min-height:44px;" data-abandon-path="${escapeHtml(p.pathId)}" ${this.isBusy ? 'disabled' : ''}>Từ bỏ</button>`
                              : ''
                          }
                        </div>
                      </div>
                      <p class="lore-record-body">${escapeHtml(p.summary)}</p>
                      <div class="canon-meta-line">
                        <span>Điều kiện mở: ${escapeHtml(p.requiredConditionsSummary)}</span>
                      </div>
                      ${
                        p.playerOverrideNote
                          ? `<div class="canon-meta-line" style="margin-top:4px; color:var(--gold-primary);">Ghi chú người chơi: ${escapeHtml(p.playerOverrideNote)}</div>`
                          : ''
                      }
                    </article>
                  `;
                })
                .join('')}
            </div>

            <div class="lore-secret-box" style="margin-top:14px;">
              <div class="lore-record-title" style="font-size:0.9rem;">Tự Định Nghĩa Vận Mệnh Riêng</div>
              <div class="lore-form-stack" style="margin-top:8px;">
                <input type="text" id="dt-custom-title" class="field-input" placeholder="Ví dụ: Bảo vệ bí mật Học viện khỏi chiến tranh..." />
                <div class="lore-action-row">
                  <select id="dt-custom-cat" class="field-input" style="min-height:44px; flex:1;">
                    ${(Object.keys(DESTINY_CATEGORY_LABELS) as DestinyCategory[])
                      .map((cat) => `<option value="${cat}">${escapeHtml(DESTINY_CATEGORY_LABELS[cat])}</option>`)
                      .join('')}
                  </select>
                  <button type="button" id="dt-redefine-btn" class="btn btn-primary btn-sm" style="min-height:44px; width:auto;" ${this.isBusy ? 'disabled' : ''}>
                    Xác lập hướng mới
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div class="lore-cards-stack">
          <section class="grimoire-card">
            <div class="card-inner">
              <h3 class="panel-heading">Khả Năng Vận Mệnh (Fate Possibilities)</h3>
              <div class="lore-cards-stack">
                ${snap.possibilities
                  .map(
                    (f) => `
                      <article class="lore-record-card">
                        <div class="lore-record-head">
                          <div>
                            <div class="lore-record-title">${escapeHtml(f.title)}</div>
                            <div class="canon-meta-line">
                              <strong>${escapeHtml(f.availability)}</strong>
                              <span aria-hidden="true">·</span>
                              <span class="tabular-nums">Khả năng hợp lý: ${f.contextualLikelihood}%</span>
                            </div>
                          </div>
                          ${
                            f.playerCanIntervene && f.availability !== 'AVERTED' && f.availability !== 'MANIFESTED'
                              ? `
                                <div class="lore-action-row">
                                  <button type="button" class="btn btn-ghost btn-sm" style="min-height:44px;" data-fate-avert="${escapeHtml(f.possibilityId)}" ${this.isBusy ? 'disabled' : ''}>Ngăn chặn</button>
                                  <button type="button" class="btn btn-primary btn-sm" style="min-height:44px;" data-fate-confirm="${escapeHtml(f.possibilityId)}" ${this.isBusy ? 'disabled' : ''}>Xác nhận ứng nghiệm</button>
                                </div>
                              `
                              : ''
                          }
                        </div>
                        <p class="lore-record-body">${escapeHtml(f.possibleOutcome)}</p>
                        <div class="canon-meta-line">
                          <span>Kích hoạt: ${escapeHtml(f.triggerConditions)}</span>
                        </div>
                      </article>
                    `
                  )
                  .join('')}
              </div>
            </div>
          </section>

          <section class="grimoire-card">
            <div class="card-inner">
              <h3 class="panel-heading">Chuỗi Hậu Quả Dài Hạn (Consequence Chains)</h3>
              ${
                snap.activeChains.length === 0
                  ? `<p class="field-hint">Chưa có chuỗi hậu quả nào được kích hoạt trên nhánh "${escapeHtml(snap.activeTimeline.timelineName)}". Hãy thực hiện lựa chọn cốt truyện ở tab Sự Kiện &amp; Cốt Truyện hoặc rẽ nhánh mới.</p>`
                  : `<div class="lore-cards-stack">
                      ${snap.activeChains
                        .map(
                          (c) => `
                            <article class="lore-record-card">
                              <div class="lore-record-title">${escapeHtml(c.title)}</div>
                              <div class="canon-meta-line" style="margin-bottom:8px;">
                                <span>Mẫu: <strong>${escapeHtml(c.pattern)}</strong></span>
                                <span aria-hidden="true">·</span>
                                <span>Nguồn: ${escapeHtml(c.originEventId)}</span>
                              </div>
                              <div class="destiny-chain-nodes">
                                ${c.nodes
                                  .map(
                                    (n) => `
                                      <div class="destiny-chain-node">
                                        <div class="canon-meta-line">
                                          <strong class="tabular-nums">Bước ${n.executionOrder}</strong>
                                          <span aria-hidden="true">·</span>
                                          <span>${escapeHtml(n.dependencyState)}</span>
                                          <span aria-hidden="true">·</span>
                                          <span>${escapeHtml(n.targetScope)}</span>
                                        </div>
                                        <div style="font-size:0.86rem; color:var(--text-primary); margin-top:2px;">
                                          ${escapeHtml(n.description)}
                                        </div>
                                      </div>
                                    `
                                  )
                                  .join('')}
                              </div>
                            </article>
                          `
                        )
                        .join('')}
                    </div>`
              }

              <h4 class="panel-heading" style="margin-top:16px; font-size:0.96rem;">Hành Vi Tích Lũy Theo Ngữ Cảnh</h4>
              ${
                snap.habits.length === 0
                  ? `<p class="field-hint">Chưa ghi nhận thói quen lặp lại nào.</p>`
                  : `<div class="lore-cards-stack">
                      ${snap.habits
                        .map(
                          (h) => `
                            <div class="lore-edge-item">
                              <strong>${escapeHtml(h.label)}</strong> · Số lần <span class="tabular-nums">${h.occurrenceCount}</span> · Trọng số <span class="tabular-nums">${h.severityWeightTotal}</span>
                              ${h.formedTendency ? `<div style="color:var(--gold-primary); margin-top:2px;">${escapeHtml(h.formedTendency)}</div>` : ''}
                            </div>
                          `
                        )
                        .join('')}
                    </div>`
              }
            </div>
          </section>
        </div>
      </div>
    `;
  }

  private renderTimelineTreeTab(snap: DestinyTimelineDashboardSnapshot): string {
    const branches = snap.allTimelines;
    const activeId = snap.activeTimeline.timelineId;

    return `
      <div class="destiny-grid-two">
        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading">Cây Dòng Thời Gian &amp; Quyền Điều Hướng</h3>
            <p class="field-hint">
              Hệ thống không bao giờ tự ép bạn nhảy sang nhánh khác. Hãy chủ động chuyển nhánh, lưu trữ an toàn hoặc phục hồi ảnh chụp bất cứ lúc nào.
            </p>

            ${this.renderTimelineTreeSvg(branches, activeId)}

            <div class="lore-cards-stack" style="margin-top:12px;">
              ${branches
                .map((b) => {
                  const isActive = b.timelineId === activeId;
                  return `
                    <article class="lore-record-card" style="${isActive ? 'border-color:var(--gold-bright);' : ''}">
                      <div class="lore-record-head">
                        <div>
                          <div class="lore-record-title">${escapeHtml(b.timelineName)}</div>
                          <div class="canon-meta-line">
                            <strong>${escapeHtml(TIMELINE_STATUS_LABELS[b.status])}</strong>
                            <span aria-hidden="true">·</span>
                            <span class="tabular-nums">Cấp ${b.divergenceLevel}</span>
                            <span aria-hidden="true">·</span>
                            <span>${escapeHtml(b.ownershipScope)}</span>
                            <span aria-hidden="true">·</span>
                            <span class="tabular-nums">${b.deltas.length} delta</span>
                          </div>
                        </div>
                        <div class="lore-action-row">
                          ${
                            !isActive && b.status === 'ACTIVE'
                              ? `<button type="button" class="btn btn-primary btn-sm" style="min-height:44px;" data-switch-tl="${escapeHtml(b.timelineId)}" ${this.isBusy ? 'disabled' : ''}>Chuyển sang nhánh này</button>`
                              : ''
                          }
                          ${
                            b.timelineId !== 'tl_root_canon_1991' && b.status === 'ACTIVE'
                              ? `<button type="button" class="btn btn-ghost btn-sm" style="min-height:44px;" data-archive-tl="${escapeHtml(b.timelineId)}" ${this.isBusy ? 'disabled' : ''}>Lưu trữ</button>`
                              : ''
                          }
                          ${
                            b.status === 'ARCHIVED'
                              ? `<button type="button" class="btn btn-ghost btn-sm" style="min-height:44px;" data-restore-tl="${escapeHtml(b.timelineId)}" ${this.isBusy ? 'disabled' : ''}>Mở lại</button>`
                              : ''
                          }
                        </div>
                      </div>
                      <p class="lore-record-body">${escapeHtml(b.timelineDescription)}</p>
                      <div class="canon-meta-line">
                        <span>Điểm rẽ: ${escapeHtml(b.divergencePointSummary)}</span>
                        <span aria-hidden="true">·</span>
                        <span>${escapeHtml(CANON_MODE_LABELS[b.compatibilityMode])}</span>
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>
          </div>
        </section>

        <div class="lore-cards-stack">
          <section class="grimoire-card">
            <div class="card-inner">
              <h3 class="panel-heading">Khởi Tạo Dòng Thời Gian Thay Thế (State Delta)</h3>
              <div class="lore-form-stack">
                <label class="field-label" for="dt-branch-name">Tên nhánh dòng thời gian mới</label>
                <input id="dt-branch-name" class="field-input" type="text" placeholder="Ví dụ: Kỷ Nguyên Chiếc Gương Đảo Ngược" />

                <label class="field-label" for="dt-branch-parent">Kế thừa từ dòng thời gian</label>
                <select id="dt-branch-parent" class="field-input" style="min-height:44px;">
                  ${branches
                    .filter((b) => b.status === 'ACTIVE')
                    .map(
                      (b) => `<option value="${escapeHtml(b.timelineId)}" ${b.timelineId === activeId ? 'selected' : ''}>${escapeHtml(b.timelineName)}</option>`
                    )
                    .join('')}
                </select>

                <label class="field-label" for="dt-branch-event">Sự kiện gốc rẽ nhánh</label>
                <select id="dt-branch-event" class="field-input" style="min-height:44px;">
                  <option value="hevt_silver_bell_awakening">hevt_silver_bell_awakening · Chuông Bạc &amp; Hầm Gương (1991)</option>
                  <option value="hevt_chamber_secrets_echo">hevt_chamber_secrets_echo · Dư âm Phòng Chứa Bí Mật (1992)</option>
                  <option value="hevt_mirror_vault_sealing">hevt_mirror_vault_sealing · Niêm Phong Hầm Gương Cổ</option>
                  <option value="hevt_godrics_hollow_night">hevt_godrics_hollow_night · Đêm Thung Lũng Godric (Bị khóa nếu CANON_STRICT)</option>
                </select>

                <div class="lore-two-col">
                  <div>
                    <label class="field-label" for="dt-branch-mode">Chế độ tương thích Canon</label>
                    <select id="dt-branch-mode" class="field-input" style="min-height:44px;">
                      <option value="CANON_DIVERGENT">CANON_DIVERGENT (Cho phép rẽ nhánh)</option>
                      <option value="CANON_COMPATIBLE">CANON_COMPATIBLE (Tương thích)</option>
                      <option value="CANON_STRICT">CANON_STRICT (Bảo vệ chặt nguyên tác)</option>
                    </select>
                  </div>
                  <div>
                    <label class="field-label" for="dt-branch-scope">Phạm vi sở hữu</label>
                    <select id="dt-branch-scope" class="field-input" style="min-height:44px;">
                      <option value="PERSONAL">PERSONAL (Cá nhân)</option>
                      <option value="SHARED">SHARED (Nhóm / Tổ đội)</option>
                      <option value="WORLD">WORLD (Thế giới chung)</option>
                    </select>
                  </div>
                </div>

                <label class="field-label" for="dt-branch-delta">Biến đổi State Delta khởi đầu</label>
                <input id="dt-branch-delta" class="field-input" type="text" placeholder="Ví dụ: Niêm phong Gương Ảo Ảnh cùng Hermione tại Tháp Ánh Sao" />

                <button type="button" id="dt-create-branch-btn" class="btn btn-primary btn-sm" style="min-height:44px;" ${this.isBusy ? 'disabled' : ''}>
                  Sinh Nhánh Dòng Thời Gian (Không tự chuyển)
                </button>
              </div>
            </div>
          </section>

          <section class="grimoire-card">
            <div class="card-inner">
              <h3 class="panel-heading">Ảnh Chụp Phục Hồi &amp; Hợp Nhất Có Kiểm Soát</h3>
              <p class="field-hint">
                Khôi phục trạng thái nhánh từ snapshot không bao giờ xóa lịch sử quyết định hay log kiểm toán.
              </p>

              <div class="lore-action-row" style="margin-bottom:10px;">
                <select id="dt-merge-src" class="field-input" style="min-height:44px; flex:1;">
                  ${branches
                    .filter((b) => b.timelineId !== 'tl_root_canon_1991')
                    .map((b) => `<option value="${escapeHtml(b.timelineId)}">${escapeHtml(b.timelineName)}</option>`)
                    .join('')}
                </select>
                <span style="color:var(--text-muted);">→</span>
                <select id="dt-merge-dst" class="field-input" style="min-height:44px; flex:1;">
                  ${branches
                    .map((b) => `<option value="${escapeHtml(b.timelineId)}">${escapeHtml(b.timelineName)}</option>`)
                    .join('')}
                </select>
                <button type="button" id="dt-merge-preview-btn" class="btn btn-ghost btn-sm" style="min-height:44px;" ${branches.length < 2 || this.isBusy ? 'disabled' : ''}>
                  Kiểm tra xung đột hợp nhất
                </button>
              </div>

              ${
                this.mergePreview
                  ? `
                    <div class="canon-confirm-box">
                      <div class="lore-record-title" style="font-size:0.92rem;">
                        Xem trước hợp nhất: phát hiện ${this.mergePreview.conflicts.length} xung đột
                      </div>
                      ${
                        this.mergePreview.conflicts.length > 0
                          ? `<ul style="margin:6px 0 8px 18px; font-size:0.83rem; color:var(--text-secondary);">
                              ${this.mergePreview.conflicts
                                .map((c) => `<li><strong>${escapeHtml(c.entityId)}</strong>: "${escapeHtml(c.sourceValue)}" ↔ "${escapeHtml(c.targetValue)}"</li>`)
                                .join('')}
                            </ul>`
                          : '<p style="font-size:0.83rem; color:var(--text-secondary); margin:6px 0;">Không có xung đột trực tiếp. Hệ thống sẽ tạo bản sao lưu trước khi hợp nhất.</p>'
                      }
                      <div class="lore-action-row">
                        <button type="button" id="dt-merge-confirm-btn" class="btn btn-primary btn-sm" style="min-height:44px;">
                          Xác nhận hợp nhất có kiểm soát
                        </button>
                        <button type="button" id="dt-merge-cancel-btn" class="btn btn-ghost btn-sm" style="min-height:44px;">
                          Hủy
                        </button>
                      </div>
                    </div>
                  `
                  : ''
              }

              ${
                this.serverOverview
                  ? `<div class="lore-secret-box" style="margin-top:10px;">
                      <strong>Đồng bộ Máy chủ Multiplayer:</strong> Đang thấy <span class="tabular-nums">${this.serverOverview.branches.length}</span> nhánh &amp; <span class="tabular-nums">${this.serverOverview.recentDecisions.length}</span> quyết định đồng bộ trên SQLite WAL.
                    </div>`
                  : ''
              }
            </div>
          </section>
        </div>
      </div>
    `;
  }

  private renderTimelineTreeSvg(branches: DestinyTimelineDashboardSnapshot['allTimelines'], activeId: string): string {
    const height = Math.max(110, branches.length * 46 + 24);
    const rows = branches.slice(0, 8);
    const indexById = new Map(rows.map((b, i) => [b.timelineId, i]));

    const lines = rows
      .map((b, i) => {
        if (!b.parentTimelineId || !indexById.has(b.parentTimelineId)) return '';
        const pIdx = indexById.get(b.parentTimelineId)!;
        const x1 = b.parentTimelineId === 'tl_root_canon_1991' ? 26 : 56;
        const y1 = pIdx * 44 + 24;
        const x2 = b.timelineId === 'tl_root_canon_1991' ? 26 : 64;
        const y2 = i * 44 + 24;
        return `<path d="M ${x1} ${y1} L ${x1} ${y2} L ${x2} ${y2}" stroke="#8c6f3e" stroke-width="1.5" fill="none"/>`;
      })
      .join('');

    const nodes = rows
      .map((b, i) => {
        const cx = b.timelineId === 'tl_root_canon_1991' ? 26 : 64;
        const cy = i * 44 + 24;
        const isActive = b.timelineId === activeId;
        const fill = isActive ? '#dfb858' : b.status === 'ARCHIVED' ? '#5e564d' : '#8f7245';
        return `
          <circle cx="${cx}" cy="${cy}" r="${isActive ? 7 : 5}" fill="${fill}" stroke="#120d0a" stroke-width="2"/>
          <text x="${cx + 16}" y="${cy + 4}" fill="${isActive ? '#f5dca0' : '#d8ccb8'}" font-size="12" font-family="inherit">
            ${escapeHtml(b.timelineName.slice(0, 42))} (Cấp ${b.divergenceLevel})
          </text>
        `;
      })
      .join('');

    return `
      <svg class="lore-graph-svg" viewBox="0 0 560 ${height}" role="img" aria-label="Biểu đồ cây các nhánh dòng thời gian">
        <rect x="0" y="0" width="560" height="${height}" fill="#14100d" rx="6"/>
        ${lines}
        ${nodes}
      </svg>
    `;
  }

  private renderCompareAndLegacyTab(snap: DestinyTimelineDashboardSnapshot): string {
    const branches = snap.allTimelines;
    const comp = this.comparisonResult;
    const seed = snap.prompt14SeedPreview;

    return `
      <div class="destiny-grid-two">
        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading">So Sánh Hai Dòng Thời Gian (Phân Trang)</h3>
            <div class="lore-action-row" style="margin-bottom:12px;">
              <select id="dt-cmp-left" class="field-input" style="min-height:44px; flex:1;">
                ${branches
                  .map((b) => `<option value="${escapeHtml(b.timelineId)}" ${b.timelineId === this.compareLeftId ? 'selected' : ''}>Trái: ${escapeHtml(b.timelineName)}</option>`)
                  .join('')}
              </select>
              <select id="dt-cmp-right" class="field-input" style="min-height:44px; flex:1;">
                ${branches
                  .map((b) => `<option value="${escapeHtml(b.timelineId)}" ${b.timelineId === this.compareRightId ? 'selected' : ''}>Phải: ${escapeHtml(b.timelineName)}</option>`)
                  .join('')}
              </select>
            </div>

            ${
              comp
                ? `
                  <div class="canon-meta-line" style="margin-bottom:10px;">
                    <span>Tổng khác biệt: <strong class="tabular-nums">${comp.totalDiffItems}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span class="tabular-nums">Trang ${comp.page}/${comp.totalPages}</span>
                  </div>
                  ${
                    comp.totalDiffItems === 0
                      ? `<p class="field-hint">Hai dòng thời gian đang được chọn chưa có sai khác trạng thái nào.</p>`
                      : `
                        <div class="lore-cards-stack">
                          ${comp.diffEvents
                            .map(
                              (e) => `
                                <div class="lore-edge-item">
                                  <strong>Sự kiện ${escapeHtml(e.eventId)}</strong><br/>
                                  <span style="color:var(--text-muted);">Trái:</span> ${escapeHtml(e.leftOutcome)}<br/>
                                  <span style="color:var(--gold-primary);">Phải:</span> ${escapeHtml(e.rightOutcome)}
                                </div>
                              `
                            )
                            .join('')}
                          ${comp.diffCharacters
                            .map(
                              (c) => `
                                <div class="lore-edge-item">
                                  <strong>Nhân vật ${escapeHtml(c.characterId)}</strong><br/>
                                  <span style="color:var(--text-muted);">Trái:</span> ${escapeHtml(c.leftStatus)}<br/>
                                  <span style="color:var(--gold-primary);">Phải:</span> ${escapeHtml(c.rightStatus)}
                                </div>
                              `
                            )
                            .join('')}
                          ${comp.diffFlags
                            .map(
                              (f) => `
                                <div class="lore-edge-item">
                                  <strong>Cờ thế giới ${escapeHtml(f.key)}</strong>: ${escapeHtml(f.leftVal)} ↔ ${escapeHtml(f.rightVal)}
                                </div>
                              `
                            )
                            .join('')}
                        </div>
                      `
                  }
                  <div class="lore-pagination">
                    <button type="button" id="dt-cmp-prev" class="btn btn-ghost btn-sm" style="min-height:44px;" ${comp.page <= 1 ? 'disabled' : ''}>Trang trước</button>
                    <button type="button" id="dt-cmp-next" class="btn btn-ghost btn-sm" style="min-height:44px;" ${comp.page >= comp.totalPages ? 'disabled' : ''}>Trang sau</button>
                  </div>
                `
                : ''
            }

            <h4 class="panel-heading" style="margin-top:16px; font-size:0.96rem;">Kiểm Tra Tính Nhất Quán &amp; Tái Tính Toán Gia Tăng</h4>
            <div class="lore-action-row" style="margin-bottom:8px;">
              <button type="button" id="dt-recalc-btn" class="btn btn-ghost btn-sm" style="min-height:44px;" ${this.isBusy ? 'disabled' : ''}>
                Thử Tái Tính Toán Lịch Sử Gia Tăng Trên Nhánh Hiện Tại
              </button>
            </div>
            <div class="canon-meta-line">
              <span>Kiểm tra cấu trúc nhánh: <strong>${snap.consistencyIssues.length === 0 ? 'An toàn · Không phát hiện vòng lặp hay vi phạm Canon' : `${snap.consistencyIssues.length} vấn đề`}</strong></span>
            </div>
          </div>
        </section>

        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading">Di Sản Tiền Kiếp &amp; Chuẩn Bị Tái Sinh (Prompt 14 Readiness)</h3>
            <p class="field-hint">
              Cấu trúc dữ liệu sẵn sàng cho hệ thống Sổ Nhật Ký Tiền Kiếp &amp; Tái Sinh (Prompt 14) — chỉ tổng hợp dấu ấn vận mệnh và nhánh lịch sử đã đi qua.
            </p>
            <div class="lore-cards-stack">
              <div class="lore-record-card">
                <div class="lore-record-title">${escapeHtml(seed.pastLifeIdentity.fullName)}</div>
                <div class="canon-meta-line">
                  <span>Huyết thống: ${escapeHtml(seed.pastLifeIdentity.bloodlineLabel)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Kỷ nguyên: ${escapeHtml(seed.pastLifeIdentity.eraId)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Hook Prompt 14: <strong>${seed.reincarnationHookReady ? 'Sẵn sàng' : 'Chưa sẵn sàng'}</strong></span>
                </div>
                <p class="lore-record-body">${escapeHtml(seed.previousLifeSummary)}</p>
              </div>

              <div class="lore-record-card">
                <div class="lore-record-title" style="font-size:0.9rem;">Vận Mệnh &amp; Chuỗi Chưa Giải Quyết</div>
                <div class="canon-cons-list" style="margin-top:6px;">
                  <div><strong>Định hướng đã đạt/theo đuổi:</strong> ${seed.achievedDestinies.length > 0 ? escapeHtml(seed.achievedDestinies.join(', ')) : 'Chưa chốt'}</div>
                  <div><strong>Chuỗi hậu quả còn mở:</strong> <span class="tabular-nums">${seed.unresolvedConsequenceChainIds.length}</span> chuỗi</div>
                  <div><strong>Các nhánh đã kết nối:</strong> <span class="tabular-nums">${seed.previousTimelineConnections.length}</span> nhánh</div>
                  <div><strong>Dấu ấn gia tộc / bí mật:</strong> ${seed.bloodlineAndFamilyLegacy.length > 0 ? escapeHtml(seed.bloodlineAndFamilyLegacy.join(' | ')) : 'Chưa có biến động'}</div>
                </div>
              </div>

              <div class="lore-record-card">
                <div class="lore-record-title" style="font-size:0.9rem;">Quyết Định Trọng Đại Gần Nhất</div>
                ${
                  snap.recentMajorDecisions.length === 0
                    ? '<p class="field-hint" style="margin:6px 0 0;">Chưa có quyết định trọng đại nào được ghi nhận.</p>'
                    : `<div class="lore-cards-stack" style="margin-top:6px;">
                        ${snap.recentMajorDecisions
                          .slice(0, 5)
                          .map(
                            (d) => `
                              <div class="lore-edge-item">
                                <strong>${escapeHtml(d.selectedChoiceLabel)}</strong> · ${escapeHtml(DECISION_TIER_LABELS[d.tier])}
                              </div>
                            `
                          )
                          .join('')}
                      </div>`
                }
              </div>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  private bindEvents(): void {
    const activeChar = this.getActiveCharacter();
    if (!activeChar) return;
    const playerId = this.engine.dataManager.getActivePlayerId();

    this.root.querySelector('#dt-char-select')?.addEventListener('change', (e) => {
      const id = (e.target as HTMLSelectElement).value;
      this.aiInsight = null;
      this.mergePreview = null;
      void this.refreshView(id);
    });

    this.root.querySelectorAll<HTMLElement>('[data-dt-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeSubTab = btn.dataset.dtTab as DestinySubTab;
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-advance-mins]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (this.isBusy) return;
        this.isBusy = true;
        this.render();
        try {
          const mins = Number(btn.dataset.advanceMins || 120);
          await this.engine.worldManager.advanceWorldTimeMinutes(mins);
          const evalRes = await this.engine.timelineBranchEngine.evaluateAndAdvanceActiveTimeline({
            actorPlayerId: playerId,
            character: activeChar,
          });
          this.statusBanner = evalRes.ok
            ? {
                tone: 'success',
                text: `Đã tua thời gian +${mins >= 1440 ? '1 ngày' : '2 giờ'} (${evalRes.data?.executedChainNodes ?? 0} mắt xích hậu quả được thúc đẩy).`,
              }
            : { tone: 'error', text: evalRes.error || 'Không thể cập nhật tiến độ thời gian.' };
        } finally {
          this.isBusy = false;
          await this.refreshView();
        }
      });
    });

    this.root.querySelector('#dt-ai-insight-btn')?.addEventListener('click', async () => {
      if (this.isBusy) return;
      this.isBusy = true;
      this.render();
      try {
        const allowAI = this.engine.getSnapshot().hasSavedKey;
        const res = await this.engine.timelineBranchEngine.generateOptionalDestinyAndTimelineInsight({
          actorPlayerId: playerId,
          character: activeChar,
          allowAICall: allowAI,
        });
        if (res.ok && res.data) {
          this.aiInsight = res.data;
        }
      } finally {
        this.isBusy = false;
        this.render();
      }
    });

    this.root.querySelectorAll<HTMLElement>('[data-select-path]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pathId = btn.dataset.selectPath || '';
        const res = await this.engine.timelineBranchEngine.updatePlayerDestinyChoice({
          actorPlayerId: playerId,
          character: activeChar,
          action: 'select_primary',
          pathId,
          reason: 'Người chơi chủ động chọn hướng đi vận mệnh chính.',
        });
        this.statusBanner = res.ok
          ? { tone: 'success', text: 'Đã cập nhật tuyến vận mệnh chính theo lựa chọn của bạn.' }
          : { tone: 'error', text: res.error || 'Không thể cập nhật.' };
        await this.refreshView();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-abandon-path]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pathId = btn.dataset.abandonPath || '';
        const res = await this.engine.timelineBranchEngine.updatePlayerDestinyChoice({
          actorPlayerId: playerId,
          character: activeChar,
          action: 'abandon',
          pathId,
          reason: 'Người chơi từ chối định mệnh này để mở hướng khác.',
        });
        this.statusBanner = res.ok
          ? { tone: 'info', text: 'Đã từ bỏ hướng vận mệnh theo quyền tự quyết của bạn.' }
          : { tone: 'error', text: res.error || 'Không thể từ bỏ.' };
        await this.refreshView();
      });
    });

    this.root.querySelector('#dt-redefine-btn')?.addEventListener('click', async () => {
      const titleInput = this.root.querySelector('#dt-custom-title') as HTMLInputElement | null;
      const catSelect = this.root.querySelector('#dt-custom-cat') as HTMLSelectElement | null;
      const title = titleInput?.value?.trim() || '';
      const res = await this.engine.timelineBranchEngine.updatePlayerDestinyChoice({
        actorPlayerId: playerId,
        character: activeChar,
        action: 'redefine',
        customTitle: title,
        customCategory: (catSelect?.value as DestinyCategory) || 'PERSONAL_DESTINY',
        reason: `Người chơi tự xác lập con đường: ${title}`,
      });
      this.statusBanner = res.ok
        ? { tone: 'success', text: `Đã xác lập hướng vận mệnh mới "${title}".` }
        : { tone: 'error', text: res.error || 'Tên hướng vận mệnh cần tối thiểu 4 ký tự.' };
      await this.refreshView();
    });

    this.root.querySelectorAll<HTMLElement>('[data-fate-avert]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.fateAvert || '';
        const res = await this.engine.timelineBranchEngine.interveneFatePossibility({
          actorPlayerId: playerId,
          character: activeChar,
          possibilityId: id,
          action: 'AVERT',
          note: 'Người chơi chủ động can thiệp ngăn chặn khả năng này.',
        });
        this.statusBanner = res.ok
          ? { tone: 'info', text: 'Đã ngăn chặn khả năng vận mệnh đã chọn.' }
          : { tone: 'error', text: res.error || 'Can thiệp thất bại.' };
        await this.refreshView();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-fate-confirm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.fateConfirm || '';
        const res = await this.engine.timelineBranchEngine.interveneFatePossibility({
          actorPlayerId: playerId,
          character: activeChar,
          possibilityId: id,
          action: 'CONFIRM_MANIFEST',
          note: 'Người chơi chủ động đón nhận và ứng nghiệm khả năng này.',
        });
        this.statusBanner = res.ok
          ? { tone: 'success', text: 'Đã xác nhận ứng nghiệm khả năng vận mệnh.' }
          : { tone: 'error', text: res.error || 'Không thể ứng nghiệm.' };
        await this.refreshView();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-switch-tl]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const targetId = btn.dataset.switchTl || '';
        const res = await this.engine.timelineBranchEngine.switchActiveTimeline({
          actorPlayerId: playerId,
          character: activeChar,
          targetTimelineId: targetId,
        });
        this.statusBanner = res.ok
          ? { tone: 'success', text: `Đã chuyển sang dòng thời gian "${res.data?.activeTimeline.timelineName}".` }
          : { tone: 'error', text: res.error || 'Không thể chuyển dòng thời gian.' };
        await this.refreshView();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-archive-tl]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tlId = btn.dataset.archiveTl || '';
        const res = await this.engine.timelineBranchEngine.archiveOrRestoreTimeline({
          actorPlayerId: playerId,
          character: activeChar,
          timelineId: tlId,
          archive: true,
        });
        this.statusBanner = res.ok
          ? { tone: 'info', text: 'Đã lưu trữ an toàn dòng thời gian (tạo sẵn ảnh chụp phục hồi).' }
          : { tone: 'error', text: res.error || 'Không thể lưu trữ.' };
        await this.refreshView();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-restore-tl]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tlId = btn.dataset.restoreTl || '';
        const res = await this.engine.timelineBranchEngine.archiveOrRestoreTimeline({
          actorPlayerId: playerId,
          character: activeChar,
          timelineId: tlId,
          archive: false,
        });
        this.statusBanner = res.ok
          ? { tone: 'success', text: 'Đã mở lại dòng thời gian từ kho lưu trữ.' }
          : { tone: 'error', text: res.error || 'Không thể mở lại.' };
        await this.refreshView();
      });
    });

    this.root.querySelector('#dt-create-branch-btn')?.addEventListener('click', async () => {
      if (this.isBusy) return;
      const nameEl = this.root.querySelector('#dt-branch-name') as HTMLInputElement | null;
      const parentEl = this.root.querySelector('#dt-branch-parent') as HTMLSelectElement | null;
      const eventEl = this.root.querySelector('#dt-branch-event') as HTMLSelectElement | null;
      const modeEl = this.root.querySelector('#dt-branch-mode') as HTMLSelectElement | null;
      const scopeEl = this.root.querySelector('#dt-branch-scope') as HTMLSelectElement | null;
      const deltaEl = this.root.querySelector('#dt-branch-delta') as HTMLInputElement | null;

      const timelineName = nameEl?.value?.trim() || '';
      const parentTimelineId = parentEl?.value || 'tl_root_canon_1991';
      const originEventId = eventEl?.value || 'hevt_philosophers_stone';
      const compatibilityMode = (modeEl?.value as CanonCompatibilityMode) || 'CANON_DIVERGENT';
      const ownershipScope = (scopeEl?.value as TimelineOwnershipScope) || 'PERSONAL';
      const deltaText = deltaEl?.value?.trim() || 'Thay đổi cục diện tại điểm phân nhánh';

      this.isBusy = true;
      this.render();
      try {
        const res = await this.engine.timelineBranchEngine.createAlternateTimelineBranch({
          actorPlayerId: playerId,
          character: activeChar,
          parentTimelineId,
          timelineName,
          timelineDescription: `Nhánh phân kỳ tại ${originEventId}`,
          originEventId,
          divergencePointSummary: deltaText,
          compatibilityMode,
          ownershipScope,
          initialDelta: {
            entityType: 'historical_event',
            entityId: originEventId,
            newValueSummary: deltaText,
            reason: 'Người chơi chủ động mở nhánh dòng thời gian mới',
          },
        });
        if (!res.ok || !res.data) {
          this.statusBanner = { tone: 'error', text: res.error || 'Không thể tạo nhánh mới.' };
        } else {
          this.statusBanner = {
            tone: 'success',
            text: `Đã tạo nhánh "${res.data.branch.timelineName}" (Nhánh hiện tại vẫn giữ nguyên cho tới khi bạn chọn chuyển).`,
          };
          if (this.engine.multiplayerClient.isAuthenticated()) {
            await this.mpTimelineClient.createServerBranch({
              characterId: activeChar.identity.characterId,
              parentTimelineId: 'tl_root_canon_1991',
              timelineName,
              originEventId,
              divergencePointSummary: deltaText,
              compatibilityMode,
              ownershipScope,
            });
          }
        }
      } finally {
        this.isBusy = false;
        await this.refreshView();
      }
    });

    this.root.querySelector('#dt-merge-preview-btn')?.addEventListener('click', async () => {
      const srcEl = this.root.querySelector('#dt-merge-src') as HTMLSelectElement | null;
      const dstEl = this.root.querySelector('#dt-merge-dst') as HTMLSelectElement | null;
      const srcId = srcEl?.value || '';
      const dstId = dstEl?.value || '';
      const loaded = await this.engine.timelineBranchEngine.loadStore(playerId, activeChar);
      if (!loaded.ok || !loaded.data) return;
      const prev = this.engine.timelineBranchEngine.previewTimelineMerge(loaded.data, srcId, dstId);
      if (!prev.ok) {
        this.statusBanner = { tone: 'error', text: prev.error || 'Không thể xem trước hợp nhất.' };
      } else {
        this.mergePreview = { sourceId: srcId, targetId: dstId, conflicts: prev.conflicts };
      }
      this.render();
    });

    this.root.querySelector('#dt-merge-cancel-btn')?.addEventListener('click', () => {
      this.mergePreview = null;
      this.render();
    });

    this.root.querySelector('#dt-merge-confirm-btn')?.addEventListener('click', async () => {
      if (!this.mergePreview) return;
      const res = await this.engine.timelineBranchEngine.applyControlledMerge({
        actorPlayerId: playerId,
        character: activeChar,
        sourceTimelineId: this.mergePreview.sourceId,
        targetTimelineId: this.mergePreview.targetId,
        confirmedByPlayer: true,
        preferSourceOnConflict: false,
      });
      this.mergePreview = null;
      this.statusBanner = res.ok
        ? {
            tone: 'success',
            text: `Đã hợp nhất có kiểm soát và tạo snapshot sao lưu trước đó (xử lý ${res.data?.conflictsResolved ?? 0} xung đột).`,
          }
        : { tone: 'error', text: res.error || 'Hợp nhất thất bại.' };
      await this.refreshView();
    });

    this.root.querySelector('#dt-cmp-left')?.addEventListener('change', async (e) => {
      this.compareLeftId = (e.target as HTMLSelectElement).value;
      this.comparePage = 1;
      await this.refreshComparisonData();
      this.render();
    });

    this.root.querySelector('#dt-cmp-right')?.addEventListener('change', async (e) => {
      this.compareRightId = (e.target as HTMLSelectElement).value;
      this.comparePage = 1;
      await this.refreshComparisonData();
      this.render();
    });

    this.root.querySelector('#dt-cmp-prev')?.addEventListener('click', async () => {
      this.comparePage = Math.max(1, this.comparePage - 1);
      await this.refreshComparisonData();
      this.render();
    });

    this.root.querySelector('#dt-cmp-next')?.addEventListener('click', async () => {
      this.comparePage += 1;
      await this.refreshComparisonData();
      this.render();
    });

    this.root.querySelector('#dt-recalc-btn')?.addEventListener('click', async () => {
      if (!this.snapshot) return;
      const res = await this.engine.timelineBranchEngine.applyIsolatedTimelineMutation({
        actorPlayerId: playerId,
        character: activeChar,
        timelineId: this.snapshot.activeTimeline.timelineId,
        entityType: 'historical_event',
        entityId: 'hevt_silver_bell_awakening',
        affectEventId: 'hevt_silver_bell_awakening',
        newValueSummary: 'Cập nhật cục diện phòng Hòn Đá Phù Thủy trên nhánh hiện tại',
        reason: 'Kiểm thử tái tính toán lịch sử gia tăng qua đồ thị phụ thuộc',
      });
      this.statusBanner = res.ok
        ? {
            tone: 'success',
            text: `Đã tái tính toán gia tăng ${res.data?.affectedEvents.length ?? 0} sự kiện phụ thuộc (${res.data?.affectedEvents.join(', ')}) mà không ảnh hưởng nhánh khác.`,
          }
        : { tone: 'error', text: res.error || 'Tái tính toán bị từ chối.' };
      await this.refreshView();
    });
  }
}
