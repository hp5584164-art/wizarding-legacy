import type { WorldEngine } from '../engine/worldEngine';
import { NPC_GROUP_LABELS } from '../npc/npcCatalog';
import type { WizardCharacter } from '../types/character';
import {
  RELATIONSHIP_TYPE_LABELS,
  ROMANCE_STAGE_LABELS,
  type PromiseKind,
  type PublicRelationshipJournalEntry,
  type RelationshipType,
  type SocialActionKind,
  type SocialGraphQuerySummary,
} from '../types/relationship';
import type { WorldTimeSnapshot } from '../types/worldMap';
import { getLocationById } from '../world/worldCatalog';
import { renderCharacterPortraitHtml } from './characterPortrait';

type JournalFilterMode = 'all' | 'met' | 'friends' | 'rivals' | 'romance' | 'promises';

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PROMISE_STATUS_LABEL: Record<string, string> = {
  pending: 'Đang chờ',
  completed: 'Đã giữ lời',
  broken: 'Đã thất hứa',
  failed: 'Thất bại',
  expired: 'Quá hạn',
};

const PROMISE_KIND_LABEL: Record<PromiseKind, string> = {
  help_npc: 'Giúp đỡ việc riêng',
  keep_secret: 'Giữ bí mật',
  meet_again: 'Hẹn gặp lại',
  joint_quest: 'Đồng hành nhiệm vụ',
};

const STATUS_LABEL_VI: Record<string, string> = {
  active: 'Bình ổn',
  strained: 'Căng thẳng',
  estranged: 'Rạn nứt / Né tránh',
  ended: 'Đã chấm dứt',
  archived_npc: 'Nhân vật không còn hoạt động',
};

export class RelationshipView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly onNavigateToCreator: () => void;

  private characters: WizardCharacter[] = [];
  private activeCharacterId: string | null = null;
  private entries: PublicRelationshipJournalEntry[] = [];
  private socialGraph: SocialGraphQuerySummary | null = null;
  private worldTime: WorldTimeSnapshot | null = null;

  private selectedNpcId: string | null = null;
  private filterMode: JournalFilterMode = 'all';
  private searchQuery = '';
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

    this.worldTime = await this.engine.worldManager.getWorldTime();
    const activeChar = this.getActiveCharacter();

    if (activeChar && this.worldTime) {
      const profiles = await this.engine.npcManager.listStaticProfiles();
      await this.engine.relationshipManager.stepRelationshipWorldTick({
        actorPlayerId: playerId,
        ownerPlayerId: activeChar.identity.ownerPlayerId,
        character: activeChar,
        npcs: profiles,
        currentGameMinutes: this.worldTime.totalGameMinutes,
      });

      const stateMap = new Map<string, { locationId: string; locationName: string; emotion: import('../types/npc').NPCEmotionType }>();
      for (const p of profiles) {
        const st = await this.engine.npcManager.getDynamicState(p.npcId);
        const locationId = st?.currentLocationId ?? p.homeLocationId;
        stateMap.set(p.npcId, {
          locationId,
          locationName: getLocationById(locationId)?.name || locationId,
          emotion: st?.emotion.currentEmotion ?? 'Bình tĩnh',
        });
      }

      const journalRes = await this.engine.relationshipManager.getPublicRelationshipJournal({
        actorPlayerId: playerId,
        ownerPlayerId: activeChar.identity.ownerPlayerId,
        character: activeChar,
        npcProfiles: profiles,
        npcLocationResolver: (npcId) =>
          stateMap.get(npcId) ?? {
            locationId: 'unknown',
            locationName: 'Không xác định',
            emotion: 'Bình tĩnh',
          },
        currentGameMinutes: this.worldTime.totalGameMinutes,
      });

      this.entries = journalRes.ok && journalRes.data ? journalRes.data : [];

      this.socialGraph = await this.engine.relationshipManager.querySocialGraph(
        playerId,
        activeChar.identity.ownerPlayerId,
        activeChar.identity.characterId,
        profiles,
        undefined,
        this.worldTime.totalGameMinutes
      );

      if (focusNpcId && this.entries.some((e) => e.npcId === focusNpcId)) {
        this.selectedNpcId = focusNpcId;
      } else if (
        !this.selectedNpcId ||
        !this.entries.some((e) => e.npcId === this.selectedNpcId)
      ) {
        this.selectedNpcId = this.entries[0]?.npcId ?? null;
      }
    } else {
      this.entries = [];
      this.socialGraph = null;
      this.selectedNpcId = null;
    }

    this.render();
  }

  private getActiveCharacter(): WizardCharacter | null {
    if (!this.activeCharacterId) return null;
    return (
      this.characters.find((c) => c.identity.characterId === this.activeCharacterId) ?? null
    );
  }

  private getFilteredEntries(): PublicRelationshipJournalEntry[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.entries.filter((item) => {
      if (this.filterMode === 'met' && !item.met) return false;
      if (
        this.filterMode === 'friends' &&
        !['friend', 'close_friend', 'soulmate', 'ally', 'mentor', 'patron'].includes(
          item.perceivedNpcType
        )
      ) {
        return false;
      }
      if (
        this.filterMode === 'rivals' &&
        item.perceivedNpcType !== 'rival' &&
        item.perceivedNpcType !== 'enemy' &&
        !item.perceivedNpcTags.includes('rival')
      ) {
        return false;
      }
      if (
        this.filterMode === 'romance' &&
        item.perceivedRomanceStage === 'none' &&
        item.perceivedNpcType !== 'romantic_partner' &&
        item.perceivedNpcType !== 'fiance'
      ) {
        return false;
      }
      if (this.filterMode === 'promises' && item.promisesWithNpc.length === 0) return false;

      if (q) {
        const hay = `${item.fullName} ${item.nickname} ${item.houseOrAffiliation} ${RELATIONSHIP_TYPE_LABELS[item.perceivedNpcType]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  private renderDetail(entry: PublicRelationshipJournalEntry, activeChar: WizardCharacter): string {
    const portraitHtml = renderCharacterPortraitHtml(entry.appearance, entry.fullName);
    const pMetrics = entry.playerToNpc.metrics;
    const allTags = [
      RELATIONSHIP_TYPE_LABELS[entry.perceivedNpcType],
      ...entry.perceivedNpcTags.map((t) => RELATIONSHIP_TYPE_LABELS[t]),
    ];

    return `
      <div class="profile-detail-card">
        <div class="profile-hero">
          <div class="portrait-frame small">${portraitHtml}</div>
          <div style="flex:1; min-width:0;">
            <div class="stat-row-head">
              <h3 class="profile-name" style="margin-bottom:0;">${escapeHtml(entry.fullName)}</h3>
              <span class="field-hint">${escapeHtml(STATUS_LABEL_VI[entry.perceivedStatus] || entry.perceivedStatus)}</span>
            </div>
            <p class="field-hint" style="margin-top:4px;">
              ${escapeHtml(entry.roleTitle)} · ${escapeHtml(entry.houseOrAffiliation)} · ${entry.age} tuổi
            </p>
            <div class="npc-live-status-row">
              <span><strong>Vị trí:</strong> ${escapeHtml(entry.currentLocationName)}</span>
              <span><strong>Tâm trạng:</strong> ${escapeHtml(entry.currentEmotion)}</span>
              <span><strong>Đã trò chuyện:</strong> ${entry.playerToNpc.interactionCount} lần</span>
            </div>
          </div>
        </div>

        ${
          entry.proactiveOutreachNote
            ? `<div class="notification-box" data-tone="info" style="margin-bottom:12px;">
                <strong>Tín hiệu chủ động từ ${escapeHtml(entry.nickname)}:</strong> ${escapeHtml(entry.proactiveOutreachNote)}
              </div>`
            : ''
        }

        ${
          entry.hasPendingNpcConfession
            ? `<div class="ai-proposal-box" style="margin-bottom:12px;">
                <div class="ai-proposal-header">
                  <strong>${escapeHtml(entry.nickname)} đã ngỏ lời bày tỏ tình cảm!</strong>
                  <span class="field-hint">Quyền quyết định hoàn toàn thuộc về bạn</span>
                </div>
                <div class="ai-proposal-actions">
                  <button type="button" class="btn btn-primary btn-sm" data-rel-action="accept_confession"${this.isBusy ? ' disabled' : ''}>
                    Đồng ý tìm hiểu
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" data-rel-action="reject_feelings"${this.isBusy ? ' disabled' : ''}>
                    Nhẹ nhàng từ chối
                  </button>
                </div>
              </div>`
            : ''
        }

        <div class="profile-sections">
          <div class="rel-two-way-grid">
            <div class="profile-section-box">
              <div class="stat-row-head">
                <h4 style="margin-bottom:0;">Góc nhìn của bạn (${escapeHtml(activeChar.identity.nickname)} → ${escapeHtml(entry.nickname)})</h4>
              </div>
              <p style="margin-top:6px;">
                <strong>Định vị hiện tại:</strong>
                <span style="color:var(--gold-bright);">${escapeHtml(RELATIONSHIP_TYPE_LABELS[entry.playerToNpc.primaryType])}</span>
              </p>
              <div style="display:flex; gap:8px; align-items:center; margin-top:8px; flex-wrap:wrap;">
                <label class="field-hint" for="rel-subjective-select">Điều chỉnh góc nhìn của bạn:</label>
                <select id="rel-subjective-select" class="creator-select" style="width:auto; min-width:160px;">
                  ${(Object.keys(RELATIONSHIP_TYPE_LABELS) as RelationshipType[])
                    .map(
                      (t) =>
                        `<option value="${t}"${t === entry.playerToNpc.primaryType ? ' selected' : ''}>${escapeHtml(RELATIONSHIP_TYPE_LABELS[t])}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="rel-metrics-grid" style="margin-top:10px;">
                <div><span>Thiện cảm:</span> <strong>${pMetrics.affection}</strong></div>
                <div><span>Tin cậy:</span> <strong>${pMetrics.trust}</strong></div>
                <div><span>Tôn trọng:</span> <strong>${pMetrics.respect}</strong></div>
                <div><span>Quen thuộc:</span> <strong>${pMetrics.familiarity}/100</strong></div>
                <div><span>Thân mật:</span> <strong>${pMetrics.intimacy}/100</strong></div>
                <div><span>Cạnh tranh:</span> <strong>${pMetrics.rivalry}/100</strong></div>
                <div><span>Căng thẳng:</span> <strong>${pMetrics.tension}/100</strong></div>
                <div><span>Biết ơn:</span> <strong>${pMetrics.gratitude}/100</strong></div>
              </div>
            </div>

            <div class="profile-section-box">
              <h4>Thái độ cảm nhận từ ${escapeHtml(entry.nickname)} (Bất đối xứng)</h4>
              <p style="margin-top:6px;">
                <strong>Nhận định:</strong>
                <span style="color:var(--gold-bright);">${escapeHtml(allTags.join(' · '))}</span>
              </p>
              <p class="field-hint" style="margin-top:6px;">
                ${escapeHtml(entry.perceivedNpcAttitudeLabel)}
              </p>
              <p class="field-hint" style="margin-top:6px;">
                <strong>Tình cảm:</strong> ${escapeHtml(ROMANCE_STAGE_LABELS[entry.perceivedRomanceStage])}
              </p>
              <p class="field-hint" style="margin-top:4px;">
                <strong>Ranh giới tình cảm:</strong> ${escapeHtml(entry.romanceEligibility.reason)}
              </p>
              <p class="field-hint" style="margin-top:6px; font-style:italic;">
                * Chỉ số nội tâm chi tiết và bí mật chưa mở của NPC được bảo vệ để tránh lộ dữ liệu ẩn.
              </p>
            </div>
          </div>

          <div class="profile-section-box" aria-label="Hành động xây dựng và thử thách quan hệ">
            <h4>Tương tác &amp; Định hình Quan hệ với ${escapeHtml(entry.nickname)}</h4>
            <div class="rel-action-grid">
              <button type="button" class="btn btn-secondary btn-sm" data-rel-action="study_together"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Học tập cùng
              </button>
              <button type="button" class="btn btn-secondary btn-sm" data-rel-action="practice_magic"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Luyện phép cùng
              </button>
              <button type="button" class="btn btn-secondary btn-sm" data-rel-action="explore_together"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Thám hiểm cùng
              </button>
              <button type="button" class="btn btn-primary btn-sm" data-rel-action="offer_help"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Giúp đỡ thực tế
              </button>
              <button type="button" class="btn btn-secondary btn-sm" data-rel-action="give_gift"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Tặng quà hợp gu
              </button>
              <button type="button" class="btn btn-secondary btn-sm" data-rel-action="fair_challenge"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Thách đấu công bằng
              </button>
              <button type="button" class="btn btn-secondary btn-sm" data-rel-action="share_secret"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Tâm sự bí mật
              </button>
              <button type="button" class="btn btn-primary btn-sm" data-rel-action="protect_from_danger"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Che chở trước hiểm nguy
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-rel-action="intrusive_pry"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Hỏi dò chuyện riêng
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-rel-action="tell_lie_caught"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Nói dối (Bị phát hiện)
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-rel-action="apologize"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                Chân thành xin lỗi
              </button>
              ${
                entry.romanceEligibility.eligible
                  ? `<button type="button" class="btn btn-secondary btn-sm" data-rel-action="confess_feelings"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                      Bày tỏ tình cảm
                    </button>`
                  : ''
              }
              ${
                entry.perceivedRomanceStage === 'dating' || entry.perceivedRomanceStage === 'committed'
                  ? `<button type="button" class="btn btn-danger btn-sm" data-rel-action="break_up"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                      Chia tay
                    </button>`
                  : ''
              }
            </div>
          </div>

          <div class="npc-two-col-meta">
            <div class="profile-section-box">
              <h4>Lời hứa &amp; Bí mật giao phó (${entry.promisesWithNpc.length})</h4>
              <form id="rel-promise-form" class="rel-promise-form">
                <select id="rel-promise-kind" class="creator-select">
                  <option value="help_npc">Hứa giúp việc</option>
                  <option value="keep_secret">Hứa giữ bí mật</option>
                  <option value="meet_again">Hẹn gặp lại</option>
                  <option value="joint_quest">Hứa đồng hành</option>
                </select>
                <input
                  type="text"
                  id="rel-promise-desc"
                  class="creator-input"
                  placeholder="Nội dung lời hứa..."
                  maxlength="120"
                />
                <button type="submit" class="btn btn-secondary btn-sm"${this.isBusy || entry.isNpcArchived ? ' disabled' : ''}>
                  Lập lời hứa
                </button>
              </form>
              <ul class="history-list" style="margin-top:10px;">
                ${
                  entry.promisesWithNpc.length > 0
                    ? entry.promisesWithNpc
                        .slice()
                        .reverse()
                        .map(
                          (p) => `
                        <li>
                          <span>[${escapeHtml(PROMISE_KIND_LABEL[p.kind])} · ${escapeHtml(PROMISE_STATUS_LABEL[p.status] || p.status)}]</span>
                          ${escapeHtml(p.description)} — <em>${escapeHtml(p.consequenceNote)}</em>
                          ${
                            p.status === 'pending'
                              ? `<div style="display:flex; gap:6px; margin-top:4px;">
                                  <button type="button" class="btn btn-primary btn-sm" style="padding:3px 8px; min-height:28px; width:auto;" data-resolve-promise="${escapeHtml(p.promiseId)}" data-outcome="completed">Hoàn thành</button>
                                  <button type="button" class="btn btn-danger btn-sm" style="padding:3px 8px; min-height:28px; width:auto;" data-resolve-promise="${escapeHtml(p.promiseId)}" data-outcome="broken">Thất hứa / Làm lộ</button>
                                </div>`
                              : ''
                          }
                        </li>
                      `
                        )
                        .join('')
                    : '<li>Chưa có lời hứa nào được ghi nhận.</li>'
                }
              </ul>
            </div>

            <div class="profile-section-box">
              <h4>Ký ức quan hệ &amp; Sự kiện (${entry.sharedMemories.length})</h4>
              <ul class="history-list">
                ${
                  entry.sharedMemories.length > 0
                    ? entry.sharedMemories
                        .slice(0, 6)
                        .map(
                          (m) =>
                            `<li><span>[${escapeHtml(m.importance)}]</span> ${escapeHtml(m.summary)}</li>`
                        )
                        .join('')
                    : '<li>Chưa có ký ức chung nào — hãy tương tác để tạo dấu ấn đầu tiên.</li>'
                }
              </ul>
              ${
                entry.recentEvents.length > 0
                  ? `<h4 style="margin-top:10px;">Cột mốc sự kiện</h4>
                     <ul class="history-list">
                       ${entry.recentEvents
                         .slice(0, 4)
                         .map((ev) => `<li><span>${escapeHtml(ev.title)}:</span> ${escapeHtml(ev.summary)}</li>`)
                         .join('')}
                     </ul>`
                  : ''
              }
            </div>
          </div>

          <div class="profile-section-box">
            <h4>Liên kết xã hội quanh ${escapeHtml(entry.nickname)} (${entry.npcPeerLinks.length})</h4>
            <p class="field-hint" style="margin-bottom:6px;">
              Tin đồn NPC này từng nghe: <strong>${entry.rumorsKnownByNpcCount}</strong>
            </p>
            <div class="connected-chips">
              ${
                entry.npcPeerLinks.length > 0
                  ? entry.npcPeerLinks
                      .map(
                        (link) =>
                          `<span class="step-pill">${escapeHtml(link.peerName)}: ${escapeHtml(RELATIONSHIP_TYPE_LABELS[link.relationType])}</span>`
                      )
                      .join('')
                  : '<span class="field-hint">Chưa có liên kết xã hội nổi bật nào được ghi nhận.</span>'
              }
            </div>
          </div>
        </div>
      </div>
    `;
  }

  render(): void {
    const activeChar = this.getActiveCharacter();
    const recoveryNotice = this.engine.relationshipManager.getRecoveryNotice();

    if (!activeChar || !this.worldTime) {
      this.root.innerHTML = `
        <section class="grimoire-card">
          <div class="card-inner" style="text-align:center; padding:28px 16px;">
            <h2 class="panel-heading">Sổ Tay Quan Hệ &amp; Gắn Kết Xã Hội</h2>
            <p class="panel-subtitle">
              Hãy tạo ít nhất một nhân vật phù thủy để bắt đầu xây dựng tình bạn, đối thủ, đồng minh và câu chuyện tình cảm trong thế giới phép thuật.
            </p>
            <button type="button" id="rel-go-create-btn" class="btn btn-primary btn-sm" style="max-width:260px;">
              Tạo Nhân Vật Đầu Tiên
            </button>
          </div>
        </section>
      `;
      this.root.querySelector('#rel-go-create-btn')?.addEventListener('click', () => {
        this.onNavigateToCreator();
      });
      return;
    }

    const filtered = this.getFilteredEntries();
    const selected =
      this.entries.find((e) => e.npcId === this.selectedNpcId) ??
      filtered[0] ??
      this.entries[0] ??
      null;
    if (selected) {
      this.selectedNpcId = selected.npcId;
    }

    const metCount = this.entries.filter((e) => e.met).length;

    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="relationship-journal-heading">
        <div class="card-inner">
          <div class="world-hud-bar">
            <div>
              <h2 class="panel-heading" id="relationship-journal-heading">Sổ Tay Quan Hệ &amp; Gắn Kết (${metCount}/${this.entries.length} đã gặp)</h2>
              <p class="field-hint">
                Đồng hồ thế giới: <strong>${escapeHtml(this.worldTime.formattedTime)}</strong> · ${escapeHtml(this.worldTime.formattedDate)} · Nhân vật: <strong>${escapeHtml(activeChar.identity.fullName)}</strong>
              </p>
            </div>
            <div class="world-hud-controls">
              <select id="rel-char-select" class="creator-select" aria-label="Chọn nhân vật" style="min-width:165px;">
                ${this.characters
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.identity.characterId)}"${c.identity.characterId === activeChar.identity.characterId ? ' selected' : ''}>${escapeHtml(c.identity.fullName)}</option>`
                  )
                  .join('')}
              </select>
              <button type="button" id="rel-advance-day-btn" class="btn btn-secondary btn-sm" style="width:auto;"${this.isBusy ? ' disabled' : ''}>
                +1 Ngày Mô Phỏng Quan Hệ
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
              id="rel-search-input"
              class="creator-input"
              value="${escapeHtml(this.searchQuery)}"
              placeholder="Tìm tên nhân vật hoặc loại quan hệ..."
              aria-label="Tìm kiếm trong Sổ Tay Quan Hệ"
            />
            <div class="branch-filter-bar" role="group" aria-label="Lọc quan hệ" style="margin-bottom:0;">
              ${(
                [
                  ['all', `Tất cả (${this.entries.length})`],
                  ['met', `Đã gặp (${metCount})`],
                  ['friends', 'Bạn bè & Đồng minh'],
                  ['rivals', 'Đối thủ'],
                  ['romance', 'Tình cảm'],
                  ['promises', 'Có lời hứa'],
                ] as Array<[JournalFilterMode, string]>
              )
                .map(
                  ([key, label]) => `
                <button type="button" class="step-pill${this.filterMode === key ? ' is-active' : ''}" data-rel-filter="${key}">
                  ${escapeHtml(label)}
                </button>
              `
                )
                .join('')}
            </div>
          </div>

          <div class="roster-layout" style="margin-top:14px;">
            <aside class="roster-sidebar npc-list-scroll" aria-label="Danh sách quan hệ NPC">
              ${
                filtered.length > 0
                  ? filtered
                      .map((entry) => {
                        const isSelected = selected && entry.npcId === selected.npcId;
                        const flag = entry.hasPendingNpcConfession
                          ? ' · Có lời tỏ tình!'
                          : entry.proactiveOutreachNote
                            ? ' · Có tín hiệu mới'
                            : '';
                        return `
                          <button type="button" class="roster-item-btn${isSelected ? ' is-selected' : ''}" data-select-rel-npc="${escapeHtml(entry.npcId)}">
                            <span class="roster-item-name">${escapeHtml(entry.fullName)}</span>
                            <span class="roster-item-meta">${escapeHtml(RELATIONSHIP_TYPE_LABELS[entry.perceivedNpcType])} · ${escapeHtml(NPC_GROUP_LABELS[entry.group])}${flag}</span>
                            <span class="roster-item-meta">${escapeHtml(entry.met ? entry.perceivedNpcAttitudeLabel : 'Chưa tiếp xúc')}</span>
                          </button>
                        `;
                      })
                      .join('')
                  : '<p class="field-hint">Không có mối quan hệ nào khớp bộ lọc.</p>'
              }
            </aside>

            <div>
              ${selected ? this.renderDetail(selected, activeChar) : '<p class="field-hint">Chọn một nhân vật để xem hồ sơ quan hệ chi tiết.</p>'}

              ${
                this.socialGraph && this.socialGraph.twoHopBridges.length > 0
                  ? `<div class="profile-section-box" style="margin-top:14px;">
                      <h4>Mạng Lưới Ảnh Hưởng Xã Hội (Cầu nối 2 bước)</h4>
                      <ul class="history-list">
                        ${this.socialGraph.twoHopBridges
                          .map((b) => `<li>${escapeHtml(b.explanation)}</li>`)
                          .join('')}
                      </ul>
                    </div>`
                  : ''
              }
            </div>
          </div>
        </div>
      </section>
    `;

    this.attachEvents(activeChar, selected);
  }

  private async runSocialAction(
    activeChar: WizardCharacter,
    entry: PublicRelationshipJournalEntry,
    action: SocialActionKind
  ): Promise<void> {
    if (this.isBusy || entry.isNpcArchived) return;
    this.isBusy = true;
    this.render();

    const playerId = this.engine.dataManager.getActivePlayerId();
    const profiles = await this.engine.npcManager.listStaticProfiles();
    const npc = profiles.find((n) => n.npcId === entry.npcId);
    const worldTime = await this.engine.worldManager.getWorldTime();

    if (!npc) {
      this.isBusy = false;
      this.statusBanner = { tone: 'error', text: 'Nhân vật này không còn hoạt động trong thế giới.' };
      this.render();
      return;
    }

    // Tìm các NPC đang thực sự ở cùng địa điểm để làm nhân chứng không toàn tri
    const witnessIds: string[] = [];
    for (const p of profiles) {
      if (p.npcId === npc.npcId) continue;
      const st = await this.engine.npcManager.getDynamicState(p.npcId);
      if (st && st.currentLocationId === entry.currentLocationId) {
        witnessIds.push(p.npcId);
      }
    }

    const res = await this.engine.relationshipManager.performSocialAction({
      actorPlayerId: playerId,
      ownerPlayerId: activeChar.identity.ownerPlayerId,
      character: activeChar,
      npc,
      action,
      locationId: entry.currentLocationId,
      gameMinutes: worldTime.totalGameMinutes,
      giftMatchesLike: action === 'give_gift',
      witnessNpcIds: witnessIds,
      allNpcProfiles: profiles,
    });

    if (res.ok) {
      await this.engine.npcManager.syncSocialActionToNpcState({
        npcId: npc.npcId,
        playerId,
        characterId: activeChar.identity.characterId,
        characterName: activeChar.identity.fullName,
        emotionAfter: res.npcEmotionAfter,
        emotionIntensity: res.emotionIntensity,
        valenceDelta: res.valenceDelta,
        summary: res.playerFacingNote,
        locationId: entry.currentLocationId,
        gameMinutes: worldTime.totalGameMinutes,
        npcToPlayerTrust: res.npcToPlayer.metrics.trust,
        npcToPlayerFamiliarity: res.npcToPlayer.metrics.familiarity,
        npcToPlayerAffection: res.npcToPlayer.metrics.affection,
        npcToPlayerRivalry: res.npcToPlayer.metrics.rivalry,
        importantMemory: action === 'protect_from_danger' || action === 'tell_lie_caught',
      });
      this.statusBanner = {
        tone: res.npcRejectedRomance ? 'info' : 'success',
        text: res.playerFacingNote,
      };
    } else {
      this.statusBanner = {
        tone: 'error',
        text: res.error || 'Không thể thực hiện hành động xã hội.',
      };
    }

    this.isBusy = false;
    await this.refreshView(activeChar.identity.characterId, npc.npcId);
  }

  private attachEvents(
    activeChar: WizardCharacter,
    selected: PublicRelationshipJournalEntry | null
  ): void {
    this.root.querySelector('#rel-char-select')?.addEventListener('change', async (e) => {
      const id = (e.target as HTMLSelectElement).value;
      this.statusBanner = null;
      await this.refreshView(id);
    });

    this.root.querySelector('#rel-advance-day-btn')?.addEventListener('click', async () => {
      if (this.isBusy) return;
      this.isBusy = true;
      this.render();
      await this.engine.worldManager.advanceWorldTimeMinutes(1440);
      await this.engine.npcManager.simulateWorldTick({});
      this.statusBanner = {
        tone: 'info',
        text: 'Đã mô phỏng trôi qua 1 ngày thế giới (kiểm tra lời hứa quá hạn, suy giảm tự nhiên & phản hồi chủ động của NPC).',
      };
      this.isBusy = false;
      await this.refreshView(activeChar.identity.characterId, this.selectedNpcId ?? undefined);
    });

    this.root.querySelector('#rel-search-input')?.addEventListener('input', (e) => {
      this.searchQuery = (e.target as HTMLInputElement).value;
      this.render();
      const inp = this.root.querySelector('#rel-search-input') as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-rel-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-rel-filter') as JournalFilterMode | null;
        if (mode) {
          this.filterMode = mode;
          this.render();
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-select-rel-npc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-select-rel-npc');
        if (id) {
          this.selectedNpcId = id;
          this.render();
        }
      });
    });

    if (selected) {
      this.root.querySelector('#rel-subjective-select')?.addEventListener('change', async (e) => {
        const val = (e.target as HTMLSelectElement).value as RelationshipType;
        const playerId = this.engine.dataManager.getActivePlayerId();
        const wt = await this.engine.worldManager.getWorldTime();
        await this.engine.relationshipManager.setPlayerPerceptionOverride({
          actorPlayerId: playerId,
          ownerPlayerId: activeChar.identity.ownerPlayerId,
          characterId: activeChar.identity.characterId,
          npcId: selected.npcId,
          playerPrimaryType: val,
          gameMinutes: wt.totalGameMinutes,
        });
        this.statusBanner = {
          tone: 'info',
          text: `Đã cập nhật góc nhìn của bạn với ${selected.nickname} thành "${RELATIONSHIP_TYPE_LABELS[val]}". Thái độ của NPC vẫn độc lập theo trải nghiệm riêng.`,
        };
        await this.refreshView(activeChar.identity.characterId, selected.npcId);
      });

      this.root.querySelectorAll<HTMLButtonElement>('[data-rel-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const action = btn.getAttribute('data-rel-action') as SocialActionKind | null;
          if (action) {
            void this.runSocialAction(activeChar, selected, action);
          }
        });
      });

      this.root.querySelector('#rel-promise-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (this.isBusy || selected.isNpcArchived) return;
        const kind = (this.root.querySelector('#rel-promise-kind') as HTMLSelectElement)
          .value as PromiseKind;
        const desc = (
          this.root.querySelector('#rel-promise-desc') as HTMLInputElement
        ).value.trim();
        if (!desc) return;

        const profiles = await this.engine.npcManager.listStaticProfiles();
        const npc = profiles.find((n) => n.npcId === selected.npcId);
        if (!npc) return;

        const wt = await this.engine.worldManager.getWorldTime();
        const playerId = this.engine.dataManager.getActivePlayerId();
        await this.engine.relationshipManager.createPromise({
          actorPlayerId: playerId,
          ownerPlayerId: activeChar.identity.ownerPlayerId,
          character: activeChar,
          npc,
          kind,
          description: desc,
          deadlineGameMinutes: wt.totalGameMinutes + 2880,
          currentGameMinutes: wt.totalGameMinutes,
        });
        this.statusBanner = {
          tone: 'success',
          text: `Đã lập lời hứa với ${selected.nickname}: "${desc}" (hạn 2 ngày).`,
        };
        await this.refreshView(activeChar.identity.characterId, selected.npcId);
      });

      this.root.querySelectorAll<HTMLButtonElement>('[data-resolve-promise]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (this.isBusy) return;
          const promiseId = btn.getAttribute('data-resolve-promise');
          const outcome = btn.getAttribute('data-outcome') as 'completed' | 'broken';
          if (!promiseId || !outcome) return;

          const profiles = await this.engine.npcManager.listStaticProfiles();
          const npc = profiles.find((n) => n.npcId === selected.npcId);
          if (!npc) return;

          const wt = await this.engine.worldManager.getWorldTime();
          const playerId = this.engine.dataManager.getActivePlayerId();
          const res = await this.engine.relationshipManager.resolvePromise({
            actorPlayerId: playerId,
            ownerPlayerId: activeChar.identity.ownerPlayerId,
            characterId: activeChar.identity.characterId,
            promiseId,
            outcome,
            npc,
            currentGameMinutes: wt.totalGameMinutes,
            playerAge: activeChar.identity.startingAge,
          });
          if (res.ok && res.data) {
            this.statusBanner = {
              tone: outcome === 'completed' ? 'success' : 'error',
              text: res.data.promise.consequenceNote,
            };
          }
          await this.refreshView(activeChar.identity.characterId, selected.npcId);
        });
      });
    }
  }
}
