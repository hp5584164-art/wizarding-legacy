import type { WorldEngine } from '../engine/worldEngine';
import {
  ACADEMY_STATUS_LABELS,
  GROUP_STATUS_LABELS,
  REPUTATION_SCOPE_LABELS,
} from '../livingWorld/livingWorldCatalog';
import type { WizardCharacter } from '../types/character';
import type {
  PublicLivingWorldView,
  ReputationScopeKey,
} from '../types/livingWorld';
import type { RegionId, WorldTimeSnapshot } from '../types/worldMap';

type LivingSubTab = 'news' | 'chronicle' | 'locations' | 'social' | 'legacy';

const REGION_LABELS: Record<RegionId, string> = {
  reg_academy: 'Học Viện Ánh Trăng Đen',
  reg_town: 'Phố Đèn Hổ Phách',
  reg_nature: 'Đại Ngàn Sương Mù',
  reg_secrets: 'Khu Vực Bí Mật',
};

const SAFETY_LABELS: Record<string, string> = {
  safe: 'An toàn',
  guarded: 'Có tuần tra',
  tense: 'Căng thẳng',
  hazardous: 'Nguy hiểm',
};

const ACTIVITY_LABELS: Record<string, string> = {
  quiet: 'Yên tĩnh',
  normal: 'Bình thường',
  bustling: 'Nhộn nhịp',
  restricted: 'Hạn chế ra vào',
};

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class LivingWorldView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly onNavigateToCreator: () => void;

  private characters: WizardCharacter[] = [];
  private activeCharacterId: string | null = null;
  private viewData: PublicLivingWorldView | null = null;
  private worldTime: WorldTimeSnapshot | null = null;

  private activeSubTab: LivingSubTab = 'news';
  private chronicleFilter: 'all' | 'personal' | 'npc' | 'shared' | 'world' = 'all';
  private chroniclePage = 1;
  private provenancePage = 1;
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
      const res = await this.engine.livingWorldEngine.getPublicLivingWorldView({
        actorPlayerId: playerId,
        character: activeChar,
        chroniclePage: this.chroniclePage,
        chroniclePageSize: 6,
        provenancePage: this.provenancePage,
        provenancePageSize: 6,
        chronicleScopeFilter: this.chronicleFilter,
      });
      this.viewData = res.ok && res.data ? res.data : null;
      const notice = this.engine.livingWorldEngine.getRecoveryNotice();
      if (notice && !this.statusBanner) {
        this.statusBanner = { tone: 'info', text: notice };
      }
    } else {
      this.viewData = null;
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
    if (!activeChar || !this.viewData) {
      this.root.innerHTML = `
        <section class="grimoire-card">
          <div class="card-inner">
            <h2 class="panel-heading">Thế Giới Sống &amp; Tiến Hóa Theo Thời Gian</h2>
            <p class="panel-subtitle">
              Hãy tạo ít nhất một nhân vật phù thủy để theo dõi biến chuyển thời tiết, nhóm xã hội, tin đồn và Biên Niên Sử Thế Giới.
            </p>
            <button type="button" id="lw-go-creator" class="btn btn-primary btn-sm" style="width:auto;">
              Tạo nhân vật ngay
            </button>
          </div>
        </section>
      `;
      this.root
        .querySelector('#lw-go-creator')
        ?.addEventListener('click', () => this.onNavigateToCreator());
      return;
    }

    const v = this.viewData;
    this.root.innerHTML = `
      <div class="story-shell">
        <section class="grimoire-card">
          <div class="card-inner">
            <div class="world-topbar">
              <div>
                <h2 class="panel-heading" style="margin-bottom:4px;">Thế Giới Sống &amp; Tiến Hóa Tự Vận Hành</h2>
                <div class="field-hint">
                  🕒 ${escapeHtml(this.worldTime?.formattedDate || '')} — ${escapeHtml(this.worldTime?.formattedTime || '')}
                  · Trạng thái Học viện: <strong>${escapeHtml(ACADEMY_STATUS_LABELS[v.institutional.academyStatus])}</strong>
                  · Thế giới chung: <strong>v${v.sharedHighlights.version}</strong>
                </div>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                <select id="lw-char-select" class="input-field" style="width:auto; min-width:185px; padding:6px 10px;">
                  ${this.characters
                    .map(
                      (c) =>
                        `<option value="${escapeHtml(c.identity.characterId)}" ${c.identity.characterId === activeChar.identity.characterId ? 'selected' : ''}>${escapeHtml(c.identity.fullName)}</option>`
                    )
                    .join('')}
                </select>
                <button type="button" id="lw-sim-6h" class="btn btn-ghost btn-sm" ${this.isBusy ? 'disabled' : ''}>
                  +6 Giờ Vận Hành
                </button>
                <button type="button" id="lw-sim-2d" class="btn btn-ghost btn-sm" ${this.isBusy ? 'disabled' : ''}>
                  +2 Ngày (Offline Catch-Up)
                </button>
                <button type="button" id="lw-digest-ai" class="btn btn-primary btn-sm" ${this.isBusy ? 'disabled' : ''}>
                  Tạo Bản Tin Thế Giới
                </button>
              </div>
            </div>

            ${
              this.statusBanner
                ? `<div class="status-banner ${this.statusBanner.tone}" style="margin-top:12px;"><div class="status-banner-content"><p class="status-banner-title">${escapeHtml(this.statusBanner.text)}</p></div></div>`
                : ''
            }

            <div class="npc-filter-row" style="margin-top:12px;">
              <button type="button" class="btn btn-sm ${this.activeSubTab === 'news' ? 'btn-primary' : 'btn-ghost'}" data-lw-tab="news">
                Bản Tin &amp; Môi Trường
              </button>
              <button type="button" class="btn btn-sm ${this.activeSubTab === 'chronicle' ? 'btn-primary' : 'btn-ghost'}" data-lw-tab="chronicle">
                Biên Niên Sử (${v.totalChronicleCount})
              </button>
              <button type="button" class="btn btn-sm ${this.activeSubTab === 'locations' ? 'btn-primary' : 'btn-ghost'}" data-lw-tab="locations">
                Địa Điểm &amp; Điều Hướng (${v.locations.length})
              </button>
              <button type="button" class="btn btn-sm ${this.activeSubTab === 'social' ? 'btn-primary' : 'btn-ghost'}" data-lw-tab="social">
                Nhóm, Danh Tiếng &amp; Tin Đồn
              </button>
              <button type="button" class="btn btn-sm ${this.activeSubTab === 'legacy' ? 'btn-primary' : 'btn-ghost'}" data-lw-tab="legacy">
                Dấu Ấn &amp; Tiến Hóa NPC
              </button>
            </div>
          </div>
        </section>

        ${this.renderSubTab(v)}
      </div>
    `;

    this.bindEvents(activeChar);
  }

  private renderSubTab(v: PublicLivingWorldView): string {
    if (this.activeSubTab === 'news') {
      const regions = Object.keys(v.environment.weatherByRegion) as RegionId[];
      return `
        <div class="living-grid">
          <section class="grimoire-card">
            <div class="card-inner">
              <h3 class="panel-heading" style="font-size:1.05rem;">Thời Tiết, Nhiệt Độ &amp; Thể Chế</h3>
              <p class="field-hint" style="margin-bottom:10px;">
                Hiện tượng nổi bật: ${escapeHtml(v.environment.ambientPhenomena.join(' | '))}
              </p>
              <div class="living-mini-grid">
                ${regions
                  .map(
                    (r) => `
                  <div class="living-stat-card">
                    <div class="living-stat-title">${escapeHtml(REGION_LABELS[r])}</div>
                    <div class="living-stat-val">${escapeHtml(v.environment.weatherByRegion[r])} · ${v.environment.temperatureCByRegion[r]}°C</div>
                  </div>
                `
                  )
                  .join('')}
              </div>

              <div class="profile-section-box" style="margin-top:12px;">
                <h4>Quy Định &amp; Trạng Thái Học Viện (${escapeHtml(ACADEMY_STATUS_LABELS[v.institutional.academyStatus])})</h4>
                <ul class="history-list">
                  ${v.institutional.activeRegulations.map((r) => `<li><span>${escapeHtml(r)}</span></li>`).join('')}
                </ul>
                <div style="margin-top:10px; display:flex; gap:8px; flex-wrap:wrap;">
                  <button type="button" class="btn btn-ghost btn-sm" data-lw-policy="open" ${this.isBusy ? 'disabled' : ''}>Mở cửa bình thường</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-lw-policy="heightened_security" ${this.isBusy ? 'disabled' : ''}>Tăng cường an ninh</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-lw-policy="restricted_curfew" ${this.isBusy ? 'disabled' : ''}>Giới nghiêm ban đêm</button>
                </div>
              </div>
            </div>
          </section>

          <section class="grimoire-card">
            <div class="card-inner">
              <h3 class="panel-heading" style="font-size:1.05rem;">Nhật Báo Thế Giới Phép Thuật</h3>
              ${v.newsFeed
                .map(
                  (n) => `
                <article class="story-event-card">
                  <div class="story-event-head">
                    <strong>${escapeHtml(n.title)}</strong>
                    <span class="field-hint">${n.usedAI ? 'Diễn giải AI' : 'Bản tin chuẩn'} · Phút ${n.gameMinutes}</span>
                  </div>
                  <p style="margin-top:6px; font-size:0.9rem; color:var(--text-secondary);">${escapeHtml(n.body)}</p>
                </article>
              `
                )
                .join('')}
            </div>
          </section>
        </div>
      `;
    }

    if (this.activeSubTab === 'chronicle') {
      const totalChrPages = Math.max(1, Math.ceil(v.totalChronicleCount / 6));
      const totalProvPages = Math.max(1, Math.ceil(v.totalProvenanceCount / 6));
      return `
        <div class="living-grid">
          <section class="grimoire-card">
            <div class="card-inner">
              <div class="world-topbar">
                <h3 class="panel-heading" style="font-size:1.05rem; margin-bottom:0;">Biên Niên Sử Thế Giới</h3>
                <select id="lw-chr-filter" class="input-field" style="width:auto; padding:5px 8px;">
                  <option value="all" ${this.chronicleFilter === 'all' ? 'selected' : ''}>Tất cả phạm vi</option>
                  <option value="personal" ${this.chronicleFilter === 'personal' ? 'selected' : ''}>Cá nhân</option>
                  <option value="shared" ${this.chronicleFilter === 'shared' ? 'selected' : ''}>Thế giới chung</option>
                  <option value="world" ${this.chronicleFilter === 'world' ? 'selected' : ''}>Chuyển biến thế giới</option>
                </select>
              </div>
              <div style="margin-top:10px;">
                ${v.chroniclePage
                  .map(
                    (c) => `
                  <div class="story-event-card">
                    <div class="story-event-head">
                      <strong>[${escapeHtml(c.scope)}] ${escapeHtml(c.summary)}</strong>
                      <span class="field-hint">Phút ${c.gameMinutes}</span>
                    </div>
                    <p class="field-hint" style="margin-top:4px;">Hệ quả: ${escapeHtml(c.impactSummary)}</p>
                  </div>
                `
                  )
                  .join('')}
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
                <button type="button" id="lw-chr-prev" class="btn btn-ghost btn-sm" style="width:auto;" ${this.chroniclePage <= 1 ? 'disabled' : ''}>Trang trước</button>
                <span class="field-hint">Trang ${this.chroniclePage} / ${totalChrPages}</span>
                <button type="button" id="lw-chr-next" class="btn btn-ghost btn-sm" style="width:auto;" ${this.chroniclePage >= totalChrPages ? 'disabled' : ''}>Trang sau</button>
              </div>
            </div>
          </section>

          <section class="grimoire-card">
            <div class="card-inner">
              <h3 class="panel-heading" style="font-size:1.05rem;">Truy Vết Nguyên Nhân Thay Đổi (Provenance)</h3>
              ${
                v.provenancePage.length === 0
                  ? '<p class="field-hint">Chưa có biến động nào được ghi nhận.</p>'
                  : v.provenancePage
                      .map(
                        (p) => `
                    <div class="story-event-card">
                      <div class="story-event-head">
                        <strong>${escapeHtml(p.targetId)} (${escapeHtml(p.fieldOrAspect)})</strong>
                        <span class="field-hint">${p.reversible ? 'Có thể đảo chiều' : 'Dấu ấn vĩnh viễn'}</span>
                      </div>
                      <p style="font-size:0.84rem; color:var(--gold-bright); margin-top:4px;">
                        ${escapeHtml(p.previousValue)} → ${escapeHtml(p.newValue)}
                      </p>
                      <p class="field-hint" style="margin-top:2px;">Nguyên nhân: ${escapeHtml(p.cause)} (${escapeHtml(p.triggerEventId)})</p>
                    </div>
                  `
                      )
                      .join('')
              }
              <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
                <button type="button" id="lw-prov-prev" class="btn btn-ghost btn-sm" style="width:auto;" ${this.provenancePage <= 1 ? 'disabled' : ''}>Trang trước</button>
                <span class="field-hint">Trang ${this.provenancePage} / ${totalProvPages}</span>
                <button type="button" id="lw-prov-next" class="btn btn-ghost btn-sm" style="width:auto;" ${this.provenancePage >= totalProvPages ? 'disabled' : ''}>Trang sau</button>
              </div>
            </div>
          </section>
        </div>
      `;
    }

    if (this.activeSubTab === 'locations') {
      return `
        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading" style="font-size:1.05rem;">Trạng Thái &amp; Lịch Sử Các Địa Điểm</h3>
            <div class="living-grid">
              ${v.locations
                .map(
                  (loc) => `
                <div class="story-event-card">
                  <div class="story-event-head">
                    <strong>${escapeHtml(loc.locationName)}</strong>
                    <span class="field-hint">${escapeHtml(SAFETY_LABELS[loc.safetyLevel] || loc.safetyLevel)} · ${escapeHtml(ACTIVITY_LABELS[loc.activityLevel] || loc.activityLevel)}</span>
                  </div>
                  <p class="field-hint" style="margin-top:4px;">${escapeHtml(loc.seasonalNote)}</p>
                  ${
                    loc.isOpenOverride === false
                      ? `<p style="color:var(--err-accent); font-size:0.84rem; margin-top:4px;">Đang tạm đóng: ${escapeHtml(loc.closedOverrideReason || 'Hạn chế tiếp cận')}</p>`
                      : ''
                  }
                  ${
                    loc.permanentChanges.length > 0
                      ? `<p style="color:var(--gold-bright); font-size:0.84rem; margin-top:4px;">Biến đổi vĩnh viễn: ${escapeHtml(loc.permanentChanges.join('; '))}</p>`
                      : ''
                  }
                  ${
                    loc.history.length > 0
                      ? `<ul class="history-list" style="margin-top:6px;">${loc.history
                          .slice(-3)
                          .reverse()
                          .map((h) => `<li><span>[Phút ${h.gameMinutes}] ${escapeHtml(h.reason)}</span></li>`)
                          .join('')}</ul>`
                      : '<p class="field-hint" style="margin-top:4px;">Chưa có biến động bất thường.</p>'
                  }
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        </section>
      `;
    }

    if (this.activeSubTab === 'social') {
      const scopeKeys = Object.keys(v.reputation.scopes) as ReputationScopeKey[];
      return `
        <div class="living-grid">
          <section class="grimoire-card">
            <div class="card-inner">
              <h3 class="panel-heading" style="font-size:1.05rem;">Các Nhóm &amp; Tổ Chức Thế Giới</h3>
              ${v.groups
                .map(
                  (g) => `
                <div class="story-event-card">
                  <div class="story-event-head">
                    <strong>${escapeHtml(g.name)}</strong>
                    <span class="field-hint">${escapeHtml(GROUP_STATUS_LABELS[g.status])} · ${g.memberNpcIds.length} thành viên</span>
                  </div>
                  <p class="field-hint" style="margin-top:4px;">${escapeHtml(g.goal)}</p>
                  <div class="living-metrics-row">
                    <span>Tài nguyên: <strong>${g.resources}/100</strong></span>
                    <span>Ảnh hưởng: <strong>${g.influence}/100</strong></span>
                  </div>
                  <ul class="history-list" style="margin-top:6px;">
                    ${g.activityHistory
                      .slice(-2)
                      .reverse()
                      .map((a) => `<li><span>${escapeHtml(a.summary)}</span></li>`)
                      .join('')}
                  </ul>
                </div>
              `
                )
                .join('')}
            </div>
          </section>

          <section class="grimoire-card">
            <div class="card-inner">
              <h3 class="panel-heading" style="font-size:1.05rem;">Danh Tiếng Theo Phạm Vi</h3>
              <div class="stat-rows-list" style="margin-bottom:16px;">
                ${scopeKeys
                  .map((k) => {
                    const val = v.reputation.scopes[k] ?? 0;
                    const pct = Math.max(0, Math.min(100, Math.round(((val + 100) / 200) * 100)));
                    return `
                      <div class="stat-row-item">
                        <div class="stat-row-head">
                          <span>${escapeHtml(REPUTATION_SCOPE_LABELS[k])}</span>
                          <span class="stat-row-numbers"><b>${val}</b></span>
                        </div>
                        <div class="stat-bar-track">
                          <div class="stat-bar-fill is-gold" style="width:${pct}%;"></div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>

              <h3 class="panel-heading" style="font-size:1.05rem;">Luồng Tin Đồn Đang Lan Truyền (${v.visibleRumors.length})</h3>
              ${
                v.visibleRumors.length === 0
                  ? '<p class="field-hint">Chưa có tin đồn nổi bật nào được ghi nhận.</p>'
                  : v.visibleRumors
                      .map(
                        (r) => `
                    <div class="story-event-card">
                      <div class="story-event-head">
                        <strong>${escapeHtml(r.content)}</strong>
                        <span class="field-hint">Độ tin: ${r.credibility}% · ${escapeHtml(r.truthStatus)}</span>
                      </div>
                      <p class="field-hint" style="margin-top:4px;">
                        Đã biết: ${r.knownByNpcIds.length} NPC · Tin: ${r.believedByNpcIds.length} · Nghi ngờ: ${r.doubtedByNpcIds.length}
                      </p>
                    </div>
                  `
                      )
                      .join('')
              }
            </div>
          </section>
        </div>
      `;
    }

    // Legacy & NPC Evolution
    return `
      <div class="living-grid">
        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading" style="font-size:1.05rem;">Dấu Ấn &amp; Di Sản Của ${escapeHtml(v.characterName)}</h3>
            <ul class="history-list">
              ${v.personalLegacyNotes.map((n) => `<li><span>${escapeHtml(n)}</span></li>`).join('')}
            </ul>
            <div class="profile-section-box" style="margin-top:12px;">
              <h4>Biên Niên Thế Giới Chung (Shared Highlights)</h4>
              <ul class="history-list">
                ${v.sharedHighlights.recentChronicle
                  .map((c) => `<li><span>[Phút ${c.gameMinutes}] ${escapeHtml(c.summary)}</span></li>`)
                  .join('')}
              </ul>
            </div>
          </div>
        </section>

        <section class="grimoire-card">
          <div class="card-inner">
            <h3 class="panel-heading" style="font-size:1.05rem;">Tiến Hóa Mục Tiêu &amp; Năng Lực NPC</h3>
            ${
              v.npcEvolutionHistory.length === 0
                ? '<p class="field-hint">Chưa có ghi nhận tiến hóa NPC nào mới.</p>'
                : v.npcEvolutionHistory
                    .map(
                      (e) => `
                  <div class="story-event-card">
                    <div class="story-event-head">
                      <strong>${escapeHtml(e.npcName)}</strong>
                      <span class="field-hint">${escapeHtml(e.kind)} · Phút ${e.gameMinutes}</span>
                    </div>
                    <p style="font-size:0.84rem; color:var(--gold-bright); margin-top:4px;">
                      ${escapeHtml(e.previousState)} → ${escapeHtml(e.newState)}
                    </p>
                    <p class="field-hint" style="margin-top:2px;">Nguyên nhân: ${escapeHtml(e.cause)}</p>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </section>
      </div>
    `;
  }

  private bindEvents(activeChar: WizardCharacter): void {
    const playerId = this.engine.dataManager.getActivePlayerId();

    this.root.querySelector('#lw-char-select')?.addEventListener('change', (ev) => {
      const val = (ev.target as HTMLSelectElement).value;
      this.chroniclePage = 1;
      this.provenancePage = 1;
      this.statusBanner = null;
      void this.refreshView(val);
    });

    this.root.querySelectorAll('[data-lw-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeSubTab = btn.getAttribute('data-lw-tab') as LivingSubTab;
        this.render();
      });
    });

    this.root.querySelector('#lw-sim-6h')?.addEventListener('click', async () => {
      await this.runAdvanceAndSim(playerId, activeChar, 360, 'Đã vận hành thêm 6 giờ game.');
    });

    this.root.querySelector('#lw-sim-2d')?.addEventListener('click', async () => {
      await this.runAdvanceAndSim(
        playerId,
        activeChar,
        2880,
        'Đã hoàn tất mô phỏng Offline Catch-Up 2 ngày game.'
      );
    });

    this.root.querySelector('#lw-digest-ai')?.addEventListener('click', async () => {
      if (this.isBusy) return;
      this.isBusy = true;
      this.render();
      try {
        const allowAI = this.engine.getSnapshot().systemState === 'AI_CONNECTION_READY';
        const res = await this.engine.livingWorldEngine.generateWorldNewsDigest({
          actorPlayerId: playerId,
          character: activeChar,
          allowAICall: allowAI,
        });
        this.statusBanner = res.ok && res.data
          ? {
              tone: 'success',
              text: `Đã phát hành bản tin: "${res.data.title}" (${res.data.usedAI ? 'AI Gemini' : 'Bản tin chuẩn cục bộ'}).`,
            }
          : { tone: 'error', text: res.error || 'Không tạo được bản tin.' };
      } finally {
        this.isBusy = false;
        await this.refreshView();
      }
    });

    this.root.querySelectorAll('[data-lw-policy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (this.isBusy) return;
        const policy = btn.getAttribute('data-lw-policy') as
          | 'open'
          | 'heightened_security'
          | 'restricted_curfew';
        this.isBusy = true;
        this.render();
        try {
          const res = await this.engine.livingWorldEngine.applyInstitutionalPolicyChange({
            actorPlayerId: playerId,
            character: activeChar,
            newStatus: policy,
            summary: `Điều chỉnh quy chế Học viện sang "${ACADEMY_STATUS_LABELS[policy]}".`,
            triggerEventId: 'ui_council_policy',
          });
          this.statusBanner = res.ok
            ? {
                tone: 'info',
                text: `Đã cập nhật trạng thái Học viện: ${ACADEMY_STATUS_LABELS[policy]}.`,
              }
            : { tone: 'error', text: res.error || 'Không cập nhật được quy chế.' };
        } finally {
          this.isBusy = false;
          await this.refreshView();
        }
      });
    });

    this.root.querySelector('#lw-chr-filter')?.addEventListener('change', (ev) => {
      this.chronicleFilter = (ev.target as HTMLSelectElement).value as typeof this.chronicleFilter;
      this.chroniclePage = 1;
      void this.refreshView();
    });

    this.root.querySelector('#lw-chr-prev')?.addEventListener('click', () => {
      if (this.chroniclePage > 1) {
        this.chroniclePage -= 1;
        void this.refreshView();
      }
    });
    this.root.querySelector('#lw-chr-next')?.addEventListener('click', () => {
      this.chroniclePage += 1;
      void this.refreshView();
    });
    this.root.querySelector('#lw-prov-prev')?.addEventListener('click', () => {
      if (this.provenancePage > 1) {
        this.provenancePage -= 1;
        void this.refreshView();
      }
    });
    this.root.querySelector('#lw-prov-next')?.addEventListener('click', () => {
      this.provenancePage += 1;
      void this.refreshView();
    });
  }

  private async runAdvanceAndSim(
    playerId: string,
    character: WizardCharacter,
    minutes: number,
    bannerPrefix: string
  ): Promise<void> {
    if (this.isBusy) return;
    this.isBusy = true;
    this.render();
    try {
      await this.engine.worldManager.advanceWorldTimeMinutes(minutes);
      const simRes = await this.engine.livingWorldEngine.runWorldSimulationTick({
        actorPlayerId: playerId,
        character,
      });
      if (simRes.ok && simRes.data) {
        this.statusBanner = {
          tone: 'success',
          text: `${bannerPrefix} (${simRes.data.batchesExecuted} nhịp xử lý, ${simRes.data.changedLocationIds.length} địa điểm & ${simRes.data.changedGroupIds.length} nhóm cập nhật, ${simRes.data.relayedRumorsCount} lượt truyền tin).`,
        };
      } else {
        this.statusBanner = {
          tone: 'error',
          text: simRes.error || 'Không thể chạy mô phỏng Thế Giới Sống.',
        };
      }
    } finally {
      this.isBusy = false;
      await this.refreshView();
    }
  }
}
