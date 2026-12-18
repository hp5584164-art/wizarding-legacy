import type { WorldEngine } from '../engine/worldEngine';
import type { MultiplayerClientState } from '../multiplayer/multiplayerClient';
import { getAllZoneDefinitions, getZoneDefinitionByLocationId } from '../multiplayer/mpWorldZones';
import type { WizardCharacter } from '../types/character';
import type {
  ChatChannel,
  PublicCharacterSummary,
  PublicPlayerPresence,
  ZoneKind,
} from '../types/multiplayer';
import { getConnectionsForLocation, getLocationById } from '../world/worldCatalog';

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CONNECTION_LABELS: Record<MultiplayerClientState['connectionState'], string> = {
  disconnected: 'Chưa kết nối',
  connecting: 'Đang kết nối...',
  connected: 'Trực tuyến (WebSocket)',
  reconnecting: 'Đang kết nối lại...',
};

export class MultiplayerView {
  private readonly root: HTMLElement;
  private readonly engine: WorldEngine;
  private readonly onNavigateToCreator: () => void;

  private clientState: MultiplayerClientState;
  private authMode: 'login' | 'register' = 'login';
  private activeSubTab: 'world' | 'social' | 'party' | 'quests' | 'notifications' = 'world';
  private activeChatChannel: ChatChannel = 'zone';
  private dmTargetAccountId: string | null = null;
  private dmTargetName: string | null = null;
  private inspectedProfile: {
    account: { accountId: string; username: string; displayName: string };
    character: PublicCharacterSummary | null;
    online: boolean;
  } | null = null;

  private localCharacters: WizardCharacter[] = [];
  private statusMessage: { tone: 'info' | 'success' | 'error'; text: string } | null = null;
  private busyAction = false;

  constructor(
    root: HTMLElement,
    engine: WorldEngine,
    options: { onNavigateToCreator: () => void }
  ) {
    this.root = root;
    this.engine = engine;
    this.onNavigateToCreator = options.onNavigateToCreator;
    this.clientState = engine.multiplayerClient.getState();

    engine.multiplayerClient.subscribe((next) => {
      this.clientState = next;
      this.render();
    });
  }

  async refreshView(): Promise<void> {
    const pid = this.engine.dataManager.getActivePlayerId();
    const listRes = await this.engine.characterManager.listCharacters(pid, pid);
    this.localCharacters = listRes.ok && listRes.data ? listRes.data : [];

    if (!this.clientState.hostingReport) {
      await this.engine.multiplayerClient.loadHostingCapabilities();
    }
    if (this.engine.multiplayerClient.isAuthenticated()) {
      await this.engine.multiplayerClient.refreshSnapshot();
    }
    this.render();
  }

  private render(): void {
    const snap = this.clientState.snapshot;
    if (!snap) {
      this.renderAuthScreen();
      return;
    }
    this.renderAuthenticatedWorld(snap);
  }

  private renderAuthScreen(): void {
    const report = this.clientState.hostingReport;
    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="mp-auth-heading">
        <div class="card-inner">
          <div class="mp-header-row">
            <div>
              <h2 class="panel-heading" id="mp-auth-heading">Thế Giới Chung Trực Tuyến (Multiplayer)</h2>
              <p class="panel-subtitle" style="margin-bottom:0;">
                Đăng nhập hoặc đăng ký tài khoản thật để gặp gỡ các phù thủy khác tại Học Viện Ánh Trăng Đen, trò chuyện thời gian thực, lập nhóm và cùng làm nhiệm vụ.
              </p>
            </div>
          </div>

          ${
            this.statusMessage
              ? `<div class="notification-box" data-tone="${this.statusMessage.tone}" style="margin:14px 0;">${escapeHtml(this.statusMessage.text)}</div>`
              : ''
          }
          ${
            this.clientState.lastError
              ? `<div class="notification-box" data-tone="error" style="margin:14px 0;">${escapeHtml(this.clientState.lastError)}</div>`
              : ''
          }

          <div class="mp-auth-grid">
            <div class="mp-auth-box">
              <div class="tab-bar" role="tablist" style="margin-bottom:14px;">
                <button type="button" class="tab-btn" id="mp-mode-login" aria-selected="${this.authMode === 'login' ? 'true' : 'false'}">
                  Đăng nhập
                </button>
                <button type="button" class="tab-btn" id="mp-mode-register" aria-selected="${this.authMode === 'register' ? 'true' : 'false'}">
                  Đăng ký tài khoản mới
                </button>
              </div>

              <form id="mp-auth-form" class="mp-form-stack">
                <label class="field-label" for="mp-username">Tên tài khoản (3–24 ký tự không dấu)</label>
                <input id="mp-username" type="text" class="key-input" style="font-family:var(--font-sans);" placeholder="vd: harry_vn" required autocomplete="username" />

                ${
                  this.authMode === 'register'
                    ? `
                  <label class="field-label" for="mp-display-name">Tên hiển thị</label>
                  <input id="mp-display-name" type="text" class="key-input" style="font-family:var(--font-sans);" placeholder="vd: Minh Nhật" required />
                `
                    : ''
                }

                <label class="field-label" for="mp-password">Mật khẩu (tối thiểu 6 ký tự)</label>
                <input id="mp-password" type="password" class="key-input" style="font-family:var(--font-sans);" placeholder="Nhập mật khẩu" required autocomplete="${this.authMode === 'login' ? 'current-password' : 'new-password'}" />

                <button type="submit" class="btn btn-primary" ${this.busyAction ? 'disabled' : ''}>
                  ${this.authMode === 'login' ? 'Đăng nhập vào Thế Giới Chung' : 'Tạo tài khoản & Vào thế giới'}
                </button>
              </form>
              <p class="field-hint" style="margin-top:10px;">
                Phiên đăng nhập được xác thực trên máy chủ bằng token phiên lưu trong bộ nhớ tạm (không lưu mật khẩu hay Gemini API Key lên máy chủ).
              </p>
            </div>

            <div class="mp-infra-box">
              <h3 class="section-subtitle">Khả năng Hạ tầng &amp; Realtime Hiện Tại</h3>
              ${
                report
                  ? `
                <dl class="mp-spec-list">
                  <div><dt>Giao thức Realtime</dt><dd>WebSocket (${escapeHtml(report.wsEndpointPath)}) · ${report.realtimeTransport === 'websocket_ws' ? 'Hoạt động thật' : 'Chưa hỗ trợ'}</dd></div>
                  <div><dt>Cơ sở dữ liệu</dt><dd>${escapeHtml(report.databaseEngine)} (Schema v${report.schemaVersion})</dd></div>
                  <div><dt>Giới hạn bảo vệ</dt><dd>${escapeHtml(report.rateLimitRule)} · Tối đa ${report.maxConnectionsPerInstance} kết nối/node</dd></div>
                  <div><dt>Kết nối đang mở</dt><dd class="tabular-nums">${report.activeConnections}</dd></div>
                </dl>
                <div class="field-hint" style="margin-top:10px;">
                  <strong>Lưu ý vận hành:</strong>
                  <ul style="padding-left:18px; margin-top:4px;">
                    ${report.limitations.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}
                  </ul>
                </div>
              `
                  : `<p class="field-hint">Đang kiểm tra trạng thái máy chủ WebSocket &amp; cơ sở dữ liệu...</p>`
              }
            </div>
          </div>
        </div>
      </section>
    `;

    this.root.querySelector('#mp-mode-login')?.addEventListener('click', () => {
      this.authMode = 'login';
      this.statusMessage = null;
      this.render();
    });
    this.root.querySelector('#mp-mode-register')?.addEventListener('click', () => {
      this.authMode = 'register';
      this.statusMessage = null;
      this.render();
    });
    this.root.querySelector('#mp-auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busyAction) return;
      const username = (this.root.querySelector('#mp-username') as HTMLInputElement).value;
      const password = (this.root.querySelector('#mp-password') as HTMLInputElement).value;
      const displayNameEl = this.root.querySelector('#mp-display-name') as HTMLInputElement | null;
      this.busyAction = true;
      this.statusMessage = null;
      this.render();

      const res =
        this.authMode === 'register'
          ? await this.engine.multiplayerClient.register({
              username,
              password,
              displayName: displayNameEl?.value || username,
            })
          : await this.engine.multiplayerClient.login({ username, password });

      this.busyAction = false;
      if (!res.ok) {
        this.statusMessage = { tone: 'error', text: res.error || 'Xác thực thất bại.' };
      } else {
        this.statusMessage = { tone: 'success', text: 'Đã kết nối Thế Giới Chung thành công!' };
      }
      this.render();
    });
  }

  private renderAuthenticatedWorld(snap: NonNullable<MultiplayerClientState['snapshot']>): void {
    const activeChar = snap.activeCharacter;
    const zone = snap.currentZone;
    const inst = snap.currentInstance;
    const connLabel = CONNECTION_LABELS[this.clientState.connectionState];
    const isConnected = this.clientState.connectionState === 'connected';

    this.root.innerHTML = `
      <section class="grimoire-card" aria-labelledby="mp-world-heading">
        <div class="card-inner">
          <div class="mp-topbar">
            <div>
              <h2 class="panel-heading" id="mp-world-heading">Thế Giới Chung · @${escapeHtml(snap.account.username)}</h2>
              <p class="field-hint">
                <span class="mp-conn-status" data-online="${isConnected ? 'true' : 'false'}">${escapeHtml(connLabel)}</span>
                ${this.clientState.latencyMs !== null ? ` · Độ trễ: <strong class="tabular-nums">${this.clientState.latencyMs}ms</strong>` : ''}
                · Phiên bản thế giới: <strong class="tabular-nums">v${snap.sharedWorldVersion}</strong>
              </p>
            </div>
            <div class="mp-topbar-actions">
              <button type="button" id="mp-reconnect-btn" class="btn btn-secondary btn-sm" style="width:auto;">
                ${isConnected ? 'Làm mới đồng bộ' : 'Kết nối lại WS'}
              </button>
              <button type="button" id="mp-logout-btn" class="btn btn-ghost btn-sm" style="width:auto;">
                Đăng xuất
              </button>
            </div>
          </div>

          ${
            this.statusMessage
              ? `<div class="notification-box" data-tone="${this.statusMessage.tone}" style="margin-bottom:12px;">${escapeHtml(this.statusMessage.text)}</div>`
              : ''
          }
          ${
            this.clientState.lastError
              ? `<div class="notification-box" data-tone="error" style="margin-bottom:12px;">${escapeHtml(this.clientState.lastError)}</div>`
              : ''
          }

          <div class="mp-char-strip">
            <div class="mp-char-controls">
              <label class="field-hint" for="mp-active-char-select">Nhân vật trực tuyến:</label>
              <select id="mp-active-char-select" class="creator-select" style="min-width:190px;">
                ${
                  snap.characters.length === 0
                    ? '<option value="">Chưa có nhân vật trên máy chủ</option>'
                    : snap.characters
                        .map(
                          (c) =>
                            `<option value="${escapeHtml(c.characterId)}"${activeChar?.characterId === c.characterId ? ' selected' : ''}>${escapeHtml(c.fullName)} (Cấp ${c.overallLevel})</option>`
                        )
                        .join('')
                }
              </select>
              ${
                this.localCharacters.length > 0
                  ? `
                <select id="mp-sync-local-select" class="creator-select" style="min-width:190px;">
                  ${this.localCharacters
                    .map(
                      (lc) =>
                        `<option value="${escapeHtml(lc.identity.characterId)}">Đồng bộ: ${escapeHtml(lc.identity.fullName)}</option>`
                    )
                    .join('')}
                </select>
                <button type="button" id="mp-sync-local-btn" class="btn btn-secondary btn-sm" style="width:auto;">
                  Đưa nhân vật lên Online
                </button>
              `
                  : `
                <button type="button" id="mp-goto-creator-btn" class="btn btn-secondary btn-sm" style="width:auto;">
                  Tạo nhân vật mới
                </button>
              `
              }
            </div>
            <div class="mp-quick-create">
              <input id="mp-quick-char-name" type="text" class="key-input" style="font-family:var(--font-sans); min-height:44px; padding:8px 12px;" placeholder="Tên phù thủy mới..." />
              <button type="button" id="mp-quick-char-btn" class="btn btn-primary btn-sm" style="width:auto;">
                Tạo nhanh
              </button>
            </div>
          </div>

          <div class="tab-bar" role="tablist" style="margin:14px 0;">
            <button type="button" class="tab-btn" data-mp-subtab="world" aria-selected="${this.activeSubTab === 'world' ? 'true' : 'false'}">
              Khu Vực &amp; Chat (${snap.zonePlayers.length})
            </button>
            <button type="button" class="tab-btn" data-mp-subtab="social" aria-selected="${this.activeSubTab === 'social' ? 'true' : 'false'}">
              Bạn Bè (${snap.friends.filter((f) => f.status === 'accepted').length})
            </button>
            <button type="button" class="tab-btn" data-mp-subtab="party" aria-selected="${this.activeSubTab === 'party' ? 'true' : 'false'}">
              Nhóm / Party ${snap.party ? `(${snap.party.members.length})` : ''}
            </button>
            <button type="button" class="tab-btn" data-mp-subtab="quests" aria-selected="${this.activeSubTab === 'quests' ? 'true' : 'false'}">
              Nhiệm Vụ &amp; Sự Kiện Chung
            </button>
            <button type="button" class="tab-btn" data-mp-subtab="notifications" aria-selected="${this.activeSubTab === 'notifications' ? 'true' : 'false'}">
              Thông Báo (${snap.unreadNotificationCount})
            </button>
          </div>

          ${
            !activeChar
              ? `<div class="notification-box" data-tone="info">Hãy tạo nhanh nhân vật hoặc đồng bộ nhân vật từ Hồ sơ Phù Thủy để xuất hiện trong Thế Giới Chung.</div>`
              : this.renderSubTabContent(snap, activeChar, zone, inst)
          }
        </div>
      </section>
    `;

    this.attachAuthenticatedEvents(snap);
  }

  private renderSubTabContent(
    snap: NonNullable<MultiplayerClientState['snapshot']>,
    activeChar: NonNullable<NonNullable<MultiplayerClientState['snapshot']>['activeCharacter']>,
    zone: NonNullable<MultiplayerClientState['snapshot']>['currentZone'],
    inst: NonNullable<MultiplayerClientState['snapshot']>['currentInstance']
  ): string {
    if (this.activeSubTab === 'social') {
      return this.renderSocialTab(snap);
    }
    if (this.activeSubTab === 'party') {
      return this.renderPartyTab(snap);
    }
    if (this.activeSubTab === 'quests') {
      return this.renderQuestsAndEventsTab(snap);
    }
    if (this.activeSubTab === 'notifications') {
      return this.renderNotificationsTab(snap);
    }

    // Default: Zone Canvas + Connected Locations + Players + Chat
    const neighbors = getConnectionsForLocation(activeChar.currentLocationId)
      .map((e) => {
        const targetId = e.fromId === activeChar.currentLocationId ? e.toId : e.fromId;
        return getLocationById(targetId);
      })
      .filter((loc): loc is NonNullable<typeof loc> => Boolean(loc && !loc.hiddenOnDefaultMap));

    const allPublicZones = getAllZoneDefinitions().filter((z) => !z.isSecret);
    const filteredChat = snap.chatMessages.filter((m) => {
      if (this.activeChatChannel === 'global') return m.channel === 'global' || m.channel === 'system';
      if (this.activeChatChannel === 'zone') return m.channel === 'zone' || m.channel === 'system';
      if (this.activeChatChannel === 'party') return m.channel === 'party';
      if (this.activeChatChannel === 'dm') return m.channel === 'dm';
      return m.channel === 'system';
    });

    return `
      <div class="mp-world-grid">
        <div class="mp-zone-column">
          <div class="mp-zone-banner">
            <div>
              <strong>${escapeHtml(inst?.title || zone?.name || activeChar.currentLocationId)}</strong>
              <p class="field-hint">
                Phân khu: <span class="tabular-nums">${escapeHtml(inst?.instanceId || activeChar.instanceId)}</span> ·
                Sức chứa: <span class="tabular-nums">${snap.zonePlayers.length}/${inst?.maxCapacity ?? 12}</span> ·
                NPC tại đây: ${escapeHtml((zone?.canonNpcHighlights ?? []).join(', ') || 'Không có')}
              </p>
            </div>
            <div class="mp-zone-travel-row">
              <select id="mp-travel-select" class="creator-select" aria-label="Chọn khu vực di chuyển">
                <optgroup label="Liền kề trên bản đồ">
                  ${neighbors
                    .map(
                      (n) =>
                        `<option value="${escapeHtml(n.locationId)}"${n.locationId === activeChar.currentLocationId ? ' selected' : ''}>${escapeHtml(n.name)}</option>`
                    )
                    .join('')}
                </optgroup>
                <optgroup label="Địa điểm công cộng khác">
                  ${allPublicZones
                    .map(
                      (z) =>
                        `<option value="${escapeHtml(z.locationId)}"${z.locationId === activeChar.currentLocationId ? ' selected' : ''}>${escapeHtml(z.name)}</option>`
                    )
                    .join('')}
                </optgroup>
              </select>
              <select id="mp-zone-kind-select" class="creator-select" aria-label="Loại phân khu">
                <option value="public">Khu công cộng</option>
                <option value="private">Phòng riêng</option>
                ${snap.party ? '<option value="party">Phân khu nhóm (Party)</option>' : ''}
              </select>
              <button type="button" id="mp-travel-btn" class="btn btn-primary btn-sm" style="width:auto;">
                Đi tới khu vực
              </button>
            </div>
          </div>

          <div class="mp-canvas-wrap">
            <svg id="mp-zone-svg" viewBox="0 0 800 520" class="mp-zone-svg" role="img" aria-label="Bản đồ khu vực trực tuyến">
              <rect x="0" y="0" width="800" height="520" fill="#120d0a" stroke="rgba(212,175,55,0.35)" stroke-width="2" />
              <g opacity="0.14" stroke="#dfb858" stroke-width="1">
                <line x1="200" y1="0" x2="200" y2="520" />
                <line x1="400" y1="0" x2="400" y2="520" />
                <line x1="600" y1="0" x2="600" y2="520" />
                <line x1="0" y1="173" x2="800" y2="173" />
                <line x1="0" y1="346" x2="800" y2="346" />
              </g>
              ${(zone?.obstacles ?? [])
                .map(
                  (obs) => `
                <g>
                  <rect x="${obs.x}" y="${obs.y}" width="${obs.width}" height="${obs.height}" rx="8" fill="#2a1f16" stroke="#9c7224" stroke-width="1.5" />
                  <text x="${obs.x + obs.width / 2}" y="${obs.y + obs.height / 2}" fill="#cbbba0" font-size="12" text-anchor="middle" dominant-baseline="middle">${escapeHtml(obs.label)}</text>
                </g>
              `
                )
                .join('')}
              ${(zone?.canonNpcHighlights ?? [])
                .slice(0, 3)
                .map((npcName, i) => {
                  const nx = 680;
                  const ny = 95 + i * 70;
                  return `
                    <g>
                      <circle cx="${nx}" cy="${ny}" r="12" fill="#261f33" stroke="#b78ce2" stroke-width="1.8" />
                      <text x="${nx}" y="${ny + 24}" fill="#d6c2f0" font-size="11" text-anchor="middle">${escapeHtml(npcName)} (NPC)</text>
                    </g>
                  `;
                })
                .join('')}
              ${snap.zonePlayers
                .map((p) => {
                  const isMe = p.accountId === snap.account.accountId;
                  return `
                    <g class="mp-player-token" data-inspect-account="${escapeHtml(p.accountId)}" style="cursor:pointer;">
                      <circle cx="${p.posX}" cy="${p.posY}" r="16" fill="${isMe ? '#dfb858' : '#3a6b5c'}" stroke="${isMe ? '#fff6d6' : '#8ef0ce'}" stroke-width="2.5" />
                      <text x="${p.posX}" y="${p.posY + 4}" fill="${isMe ? '#1a1207' : '#f3ead8'}" font-size="11" font-weight="700" text-anchor="middle">${escapeHtml(p.displayName.slice(0, 2).toUpperCase())}</text>
                      <text x="${p.posX}" y="${p.posY + 30}" fill="${isMe ? '#f2d485' : '#cbbba0'}" font-size="12" font-weight="600" text-anchor="middle">${escapeHtml(p.displayName)}${isMe ? ' (Bạn)' : ''}</text>
                    </g>
                  `;
                })
                .join('')}
            </svg>
            <p class="field-hint" style="margin-top:6px;">
              Chạm lên khoảng trống trên bản đồ để di chuyển (bước di chuyển tối đa 260px/lần, máy chủ tự kiểm tra va chạm &amp; chống dịch chuyển trái phép).
            </p>
          </div>

          <div class="mp-players-panel">
            <h3 class="section-subtitle">Người Chơi Đang Có Mặt (${snap.zonePlayers.length})</h3>
            ${
              snap.zonePlayers.length === 0
                ? '<p class="field-hint">Chưa có người chơi nào trực tuyến trong phân khu này.</p>'
                : `<ul class="mp-player-list">
                  ${snap.zonePlayers.map((p) => this.renderPlayerRow(p, snap.account.accountId)).join('')}
                </ul>`
            }
            ${this.inspectedProfile ? this.renderInspectedProfileCard() : ''}
          </div>
        </div>

        <div class="mp-chat-column">
          <div class="mp-chat-box">
            <h3 class="section-subtitle">Trò Chuyện Thời Gian Thực</h3>
            <div class="tab-bar" style="margin-bottom:10px;">
              <button type="button" class="tab-btn" data-chat-ch="zone" aria-selected="${this.activeChatChannel === 'zone' ? 'true' : 'false'}">Khu vực</button>
              <button type="button" class="tab-btn" data-chat-ch="global" aria-selected="${this.activeChatChannel === 'global' ? 'true' : 'false'}">Thế giới</button>
              <button type="button" class="tab-btn" data-chat-ch="party" aria-selected="${this.activeChatChannel === 'party' ? 'true' : 'false'}">Nhóm</button>
              <button type="button" class="tab-btn" data-chat-ch="dm" aria-selected="${this.activeChatChannel === 'dm' ? 'true' : 'false'}">Tin riêng</button>
            </div>
            ${
              this.activeChatChannel === 'dm'
                ? `<p class="field-hint" style="margin-bottom:8px;">Người nhận tin riêng: <strong>${escapeHtml(this.dmTargetName || 'Chưa chọn (hãy bấm "Nhắn riêng" ở danh sách người chơi hoặc bạn bè)')}</strong></p>`
                : ''
            }
            <div class="mp-chat-log" id="mp-chat-log">
              ${
                filteredChat.length === 0
                  ? '<p class="field-hint">Chưa có tin nhắn nào trong kênh này.</p>'
                  : filteredChat
                      .map(
                        (m) => `
                      <div class="mp-chat-item">
                        <div class="mp-chat-meta">
                          <strong>${escapeHtml(m.senderName)}</strong>
                          <span class="field-hint">${escapeHtml(m.channel)} · ${new Date(m.createdAt).toLocaleTimeString('vi-VN')}</span>
                          ${
                            m.senderAccountId !== 'system' && m.senderAccountId !== snap.account.accountId
                              ? `<button type="button" class="mp-link-btn" data-report-msg="${escapeHtml(m.messageId)}">Báo cáo</button>`
                              : ''
                          }
                        </div>
                        <p class="mp-chat-text">${escapeHtml(m.content)}</p>
                      </div>
                    `
                      )
                      .join('')
              }
            </div>
            <form id="mp-chat-form" class="mp-chat-form">
              <input id="mp-chat-input" type="text" class="key-input" style="font-family:var(--font-sans); min-height:44px;" placeholder="Nhập tin nhắn..." maxlength="350" />
              <button type="submit" class="btn btn-primary btn-sm" style="width:auto; min-width:96px;">Gửi</button>
            </form>
          </div>
        </div>
      </div>
    `;
  }

  private renderPlayerRow(p: PublicPlayerPresence, myAccountId: string): string {
    const isMe = p.accountId === myAccountId;
    return `
      <li class="mp-player-item">
        <div>
          <strong>${escapeHtml(p.displayName)}</strong> <span class="field-hint">@${escapeHtml(p.username)} · Cấp <span class="tabular-nums">${p.overallLevel}</span></span>
          <div class="field-hint">Tọa độ (<span class="tabular-nums">${Math.round(p.posX)}, ${Math.round(p.posY)}</span>)</div>
        </div>
        <div class="mp-row-actions">
          <button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-inspect-account="${escapeHtml(p.accountId)}">Hồ sơ</button>
          ${
            !isMe
              ? `
            <button type="button" class="btn btn-secondary btn-sm" style="width:auto;" data-interact-account="${escapeHtml(p.accountId)}" data-interact-kind="greet">Chào</button>
            <button type="button" class="btn btn-secondary btn-sm" style="width:auto;" data-interact-account="${escapeHtml(p.accountId)}" data-interact-kind="duel_challenge">Tỉ thí</button>
            <button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-dm-account="${escapeHtml(p.accountId)}" data-dm-name="${escapeHtml(p.displayName)}">Nhắn riêng</button>
            <button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-add-friend="${escapeHtml(p.username)}">Kết bạn</button>
            <button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-invite-party="${escapeHtml(p.username)}">Mời nhóm</button>
          `
              : ''
          }
        </div>
      </li>
    `;
  }

  private renderInspectedProfileCard(): string {
    const prof = this.inspectedProfile!;
    return `
      <div class="mp-profile-card">
        <div class="mp-header-row">
          <strong>Hồ sơ công khai: ${escapeHtml(prof.account.displayName)} (@${escapeHtml(prof.account.username)})</strong>
          <button type="button" id="mp-close-profile-btn" class="btn btn-ghost btn-sm" style="width:auto;">Đóng</button>
        </div>
        ${
          prof.character
            ? `
          <p class="field-hint">
            Nhân vật: <strong>${escapeHtml(prof.character.fullName)}</strong> · Cấp ${prof.character.overallLevel} · Dòng dõi: ${escapeHtml(prof.character.magicLineageLabel)}
          </p>
          <p class="field-hint">Khu vực: ${escapeHtml(getLocationById(prof.character.currentLocationId)?.name || prof.character.currentLocationId)} · Trạng thái: ${prof.online ? 'Trực tuyến' : 'Ngoại tuyến'}</p>
        `
            : '<p class="field-hint">Người chơi chưa kích hoạt nhân vật công khai.</p>'
        }
        <p class="field-hint" style="margin-top:4px;">Bí mật cá nhân, ký ức riêng và nhật ký nội tâm luôn được máy chủ ẩn hoàn toàn.</p>
      </div>
    `;
  }

  private renderSocialTab(snap: NonNullable<MultiplayerClientState['snapshot']>): string {
    const accepted = snap.friends.filter((f) => f.status === 'accepted');
    const incoming = snap.friends.filter((f) => f.status === 'pending' && f.requesterId !== snap.account.accountId);
    const outgoing = snap.friends.filter((f) => f.status === 'pending' && f.requesterId === snap.account.accountId);
    const blocked = snap.friends.filter((f) => f.status === 'blocked' && f.blockedById === snap.account.accountId);

    return `
      <div class="mp-two-col">
        <div class="mp-panel-block">
          <h3 class="section-subtitle">Gửi Lời Mời Kết Bạn</h3>
          <form id="mp-friend-add-form" class="mp-chat-form" style="margin-bottom:14px;">
            <input id="mp-friend-username" type="text" class="key-input" style="font-family:var(--font-sans); min-height:44px;" placeholder="Nhập @username (vd: hermione_vn)" required />
            <button type="submit" class="btn btn-primary btn-sm" style="width:auto;">Gửi lời mời</button>
          </form>

          <h3 class="section-subtitle">Lời Mời Đang Chờ (${incoming.length})</h3>
          ${
            incoming.length === 0
              ? '<p class="field-hint">Không có lời mời kết bạn nào.</p>'
              : incoming
                  .map(
                    (f) => `
                <div class="mp-list-row">
                  <span><strong>${escapeHtml(f.otherDisplayName)}</strong> (@${escapeHtml(f.otherUsername)})</span>
                  <div class="mp-row-actions">
                    <button type="button" class="btn btn-primary btn-sm" style="width:auto;" data-friend-accept="${escapeHtml(f.otherAccountId)}">Đồng ý</button>
                    <button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-friend-decline="${escapeHtml(f.otherAccountId)}">Từ chối</button>
                  </div>
                </div>
              `
                  )
                  .join('')
          }

          ${
            outgoing.length > 0
              ? `<p class="field-hint" style="margin-top:10px;">Đã gửi lời mời tới: ${outgoing.map((o) => `@${escapeHtml(o.otherUsername)}`).join(', ')}</p>`
              : ''
          }
        </div>

        <div class="mp-panel-block">
          <h3 class="section-subtitle">Danh Sách Bạn Bè (${accepted.length})</h3>
          ${
            accepted.length === 0
              ? '<p class="field-hint">Chưa có bạn bè nào. Hãy kết bạn trong khu vực hoặc tìm theo username.</p>'
              : accepted
                  .map(
                    (f) => `
                <div class="mp-list-row">
                  <div>
                    <strong>${escapeHtml(f.otherDisplayName)}</strong> (@${escapeHtml(f.otherUsername)})
                    <div class="field-hint">
                      ${f.online ? `Đang online · ${escapeHtml(getLocationById(f.currentLocationId || '')?.name || 'Đang khám phá')}` : 'Ngoại tuyến'}
                    </div>
                  </div>
                  <div class="mp-row-actions">
                    <button type="button" class="btn btn-secondary btn-sm" style="width:auto;" data-dm-account="${escapeHtml(f.otherAccountId)}" data-dm-name="${escapeHtml(f.otherDisplayName)}">Nhắn riêng</button>
                    <button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-invite-party="${escapeHtml(f.otherUsername)}">Mời nhóm</button>
                    <button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-friend-remove="${escapeHtml(f.otherAccountId)}">Hủy bạn</button>
                    <button type="button" class="btn btn-danger btn-sm" style="width:auto;" data-block-account="${escapeHtml(f.otherAccountId)}">Chặn</button>
                  </div>
                </div>
              `
                  )
                  .join('')
          }

          <h3 class="section-subtitle" style="margin-top:16px;">Danh Sách Đã Chặn (${blocked.length})</h3>
          ${
            blocked.length === 0
              ? '<p class="field-hint">Không có tài khoản nào bị chặn.</p>'
              : blocked
                  .map(
                    (b) => `
                <div class="mp-list-row">
                  <span>${escapeHtml(b.otherDisplayName)} (@${escapeHtml(b.otherUsername)})</span>
                  <button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-unblock-account="${escapeHtml(b.otherAccountId)}">Gỡ chặn</button>
                </div>
              `
                  )
                  .join('')
          }
        </div>
      </div>
    `;
  }

  private renderPartyTab(snap: NonNullable<MultiplayerClientState['snapshot']>): string {
    const party = snap.party;
    return `
      <div class="mp-two-col">
        <div class="mp-panel-block">
          <h3 class="section-subtitle">Nhóm Hiện Tại (Party)</h3>
          ${
            !party
              ? `
            <p class="field-hint" style="margin-bottom:10px;">Bạn chưa thuộc nhóm nào. Tạo nhóm để cùng khám phá phân khu riêng và làm nhiệm vụ phối hợp.</p>
            <form id="mp-create-party-form" class="mp-chat-form">
              <input id="mp-party-name-input" type="text" class="key-input" style="font-family:var(--font-sans); min-height:44px;" placeholder="Tên nhóm (vd: Đội Chuông Bạc)" />
              <button type="submit" class="btn btn-primary btn-sm" style="width:auto;">Tạo nhóm</button>
            </form>
          `
              : `
            <p><strong>${escapeHtml(party.name)}</strong> · ${party.members.length}/${party.maxMembers} thành viên</p>
            <p class="field-hint" style="margin-bottom:10px;">Hoạt động: ${escapeHtml(party.currentActivity)}</p>
            <div style="margin-bottom:12px;">
              ${party.members
                .map(
                  (m) => `
                <div class="mp-list-row">
                  <span>
                    <strong>${escapeHtml(m.characterName)}</strong> (@${escapeHtml(m.username)}) ·
                    ${m.role === 'leader' ? 'Trưởng nhóm' : 'Thành viên'} ·
                    ${m.online ? 'Online' : 'Offline'}
                  </span>
                  ${
                    party.leaderAccountId === snap.account.accountId && m.accountId !== snap.account.accountId
                      ? `<button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-party-transfer="${escapeHtml(m.accountId)}">Chuyển trưởng nhóm</button>`
                      : ''
                  }
                </div>
              `
                )
                .join('')}
            </div>
            ${
              party.leaderAccountId === snap.account.accountId
                ? `
              <form id="mp-invite-party-form" class="mp-chat-form" style="margin-bottom:10px;">
                <input id="mp-party-invite-input" type="text" class="key-input" style="font-family:var(--font-sans); min-height:44px;" placeholder="Nhập @username để mời vào nhóm..." required />
                <button type="submit" class="btn btn-secondary btn-sm" style="width:auto;">Mời thành viên</button>
              </form>
            `
                : ''
            }
            <div class="mp-row-actions">
              <button type="button" id="mp-leave-party-btn" class="btn btn-ghost btn-sm" style="width:auto;">Rời nhóm</button>
              ${
                party.leaderAccountId === snap.account.accountId
                  ? `<button type="button" id="mp-disband-party-btn" class="btn btn-danger btn-sm" style="width:auto;">Giải tán nhóm</button>`
                  : ''
              }
            </div>
          `
          }
        </div>

        <div class="mp-panel-block">
          <h3 class="section-subtitle">Lời Mời Vào Nhóm (${snap.partyInvites.length})</h3>
          ${
            snap.partyInvites.length === 0
              ? '<p class="field-hint">Chưa có lời mời vào nhóm nào.</p>'
              : snap.partyInvites
                  .map(
                    (inv) => `
                <div class="mp-list-row">
                  <div>
                    <strong>${escapeHtml(inv.partyName)}</strong>
                    <div class="field-hint">Từ ${escapeHtml(inv.fromName)}</div>
                  </div>
                  <div class="mp-row-actions">
                    <button type="button" class="btn btn-primary btn-sm" style="width:auto;" data-party-accept="${escapeHtml(inv.inviteId)}">Tham gia</button>
                    <button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-party-decline="${escapeHtml(inv.inviteId)}">Từ chối</button>
                  </div>
                </div>
              `
                  )
                  .join('')
          }
        </div>
      </div>
    `;
  }

  private renderQuestsAndEventsTab(snap: NonNullable<MultiplayerClientState['snapshot']>): string {
    return `
      <div class="mp-two-col">
        <div class="mp-panel-block">
          <h3 class="section-subtitle">Nhiệm Vụ Phối Hợp (Multiplayer Quests)</h3>
          ${snap.coopQuests
            .map((q) => {
              const myPart = q.participants.find((p) => p.accountId === snap.account.accountId && p.status !== 'left');
              const pct = Math.min(100, Math.round((q.currentProgress / q.targetProgress) * 100));
              return `
                <div class="mp-quest-card">
                  <div class="mp-header-row">
                    <strong>${escapeHtml(q.title)}</strong>
                    <span class="field-hint">${escapeHtml(q.status)} · ${q.participants.filter((p) => p.status !== 'left').length}/${q.maxPlayers} người (tối thiểu ${q.minPlayers})</span>
                  </div>
                  <p class="field-hint" style="margin:6px 0;">${escapeHtml(q.description)}</p>
                  <div class="stat-bar-track" style="margin:6px 0;">
                    <div class="stat-bar-fill is-gold" style="width:${pct}%"></div>
                  </div>
                  <p class="field-hint">Tiến độ: <span class="tabular-nums">${q.currentProgress}/${q.targetProgress}</span> · Phần thưởng: ${escapeHtml(q.rewardSummary)}</p>
                  <div class="mp-row-actions" style="margin-top:8px;">
                    ${
                      !myPart && q.status !== 'completed'
                        ? `<button type="button" class="btn btn-primary btn-sm" style="width:auto;" data-quest-join="${escapeHtml(q.questId)}">Tham gia nhiệm vụ</button>`
                        : ''
                    }
                    ${
                      myPart && q.status !== 'completed'
                        ? `
                      <button type="button" class="btn btn-secondary btn-sm" style="width:auto;" data-quest-contrib="${escapeHtml(q.questId)}">Đóng góp (+25)</button>
                      <button type="button" class="btn btn-ghost btn-sm" style="width:auto;" data-quest-leave="${escapeHtml(q.questId)}">Rời nhiệm vụ</button>
                    `
                        : ''
                    }
                    ${
                      myPart && q.status === 'completed' && !myPart.rewardClaimed
                        ? `<button type="button" class="btn btn-primary btn-sm" style="width:auto;" data-quest-claim="${escapeHtml(q.questId)}">Nhận thưởng (1 lần)</button>`
                        : myPart?.rewardClaimed
                        ? `<span class="field-hint">Đã nhận phần thưởng</span>`
                        : ''
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="mp-panel-block">
          <h3 class="section-subtitle">Sự Kiện Cộng Đồng Toàn Thế Giới</h3>
          ${snap.sharedEvents
            .map((ev) => {
              const pct = Math.min(100, Math.round((ev.currentPoints / ev.goalPoints) * 100));
              return `
                <div class="mp-quest-card">
                  <div class="mp-header-row">
                    <strong>${escapeHtml(ev.title)}</strong>
                    <span class="field-hint">${ev.status === 'completed' ? 'Đã hoàn tất' : 'Đang diễn ra'}</span>
                  </div>
                  <p class="field-hint" style="margin:6px 0;">${escapeHtml(ev.description)}</p>
                  <div class="stat-bar-track" style="margin:6px 0;">
                    <div class="stat-bar-fill is-gold" style="width:${pct}%"></div>
                  </div>
                  <p class="field-hint">
                    Điểm cộng đồng: <span class="tabular-nums">${ev.currentPoints}/${ev.goalPoints}</span> ·
                    Người đóng góp: <span class="tabular-nums">${ev.contributorCount}</span> ·
                    Bạn đã góp: <span class="tabular-nums">${ev.myPoints}</span>
                  </p>
                  ${
                    ev.resultSummary
                      ? `<p class="field-hint" style="color:var(--ok-text); margin-top:4px;">${escapeHtml(ev.resultSummary)}</p>`
                      : `<button type="button" class="btn btn-primary btn-sm" style="width:auto; margin-top:8px;" data-event-contrib="${escapeHtml(ev.eventId)}">Truyền ma lực đóng góp (+25)</button>`
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  private renderNotificationsTab(snap: NonNullable<MultiplayerClientState['snapshot']>): string {
    return `
      <div class="mp-panel-block">
        <div class="mp-header-row" style="margin-bottom:10px;">
          <h3 class="section-subtitle" style="margin-bottom:0;">Trung Tâm Thông Báo (${snap.unreadNotificationCount} chưa đọc)</h3>
          <button type="button" id="mp-read-all-ntf-btn" class="btn btn-secondary btn-sm" style="width:auto;">
            Đánh dấu tất cả đã đọc
          </button>
        </div>
        ${
          snap.notifications.length === 0
            ? '<p class="field-hint">Chưa có thông báo nào.</p>'
            : snap.notifications
                .map(
                  (n) => `
              <div class="mp-list-row" style="opacity:${n.isRead ? '0.7' : '1'};">
                <div>
                  <strong>${escapeHtml(n.title)}</strong> ${n.isRead ? '' : '<span style="color:var(--gold-bright);">· Mới</span>'}
                  <div class="field-hint">${escapeHtml(n.body)}</div>
                </div>
                <span class="field-hint">${new Date(n.createdAt).toLocaleTimeString('vi-VN')}</span>
              </div>
            `
                )
                .join('')
        }
      </div>
    `;
  }

  private attachAuthenticatedEvents(snap: NonNullable<MultiplayerClientState['snapshot']>): void {
    this.root.querySelector('#mp-reconnect-btn')?.addEventListener('click', () => {
      if (this.clientState.connectionState === 'connected') {
        void this.engine.multiplayerClient.refreshSnapshot();
      } else {
        this.engine.multiplayerClient.connectWebSocket();
      }
    });

    this.root.querySelector('#mp-logout-btn')?.addEventListener('click', async () => {
      this.statusMessage = null;
      await this.engine.multiplayerClient.logout();
    });

    this.root.querySelector('#mp-goto-creator-btn')?.addEventListener('click', () => {
      this.onNavigateToCreator();
    });

    this.root.querySelector('#mp-active-char-select')?.addEventListener('change', async (e) => {
      const charId = (e.target as HTMLSelectElement).value;
      if (charId) {
        await this.engine.multiplayerClient.selectCharacter(charId);
      }
    });

    this.root.querySelector('#mp-sync-local-btn')?.addEventListener('click', async () => {
      const sel = this.root.querySelector('#mp-sync-local-select') as HTMLSelectElement | null;
      const char = this.localCharacters.find((c) => c.identity.characterId === sel?.value);
      if (!char) return;
      const progRes = await this.engine.ensureCharacterProgression(char);
      const res = await this.engine.multiplayerClient.syncLocalCharacterToServer(
        char,
        progRes.data?.overallLevel ?? 1
      );
      this.statusMessage = res.ok
        ? { tone: 'success', text: `Đã đồng bộ "${char.identity.fullName}" lên Thế Giới Chung.` }
        : { tone: 'error', text: res.error || 'Không thể đồng bộ nhân vật.' };
      this.render();
    });

    this.root.querySelector('#mp-quick-char-btn')?.addEventListener('click', async () => {
      const inp = this.root.querySelector('#mp-quick-char-name') as HTMLInputElement | null;
      const name = inp?.value.trim() || '';
      if (!name) return;
      const res = await this.engine.multiplayerClient.createServerCharacter(name, 'scholar_mystic');
      this.statusMessage = res.ok
        ? { tone: 'success', text: `Đã tạo nhân vật trực tuyến "${name}".` }
        : { tone: 'error', text: res.error || 'Không thể tạo nhân vật.' };
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mp-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = btn.getAttribute('data-mp-subtab') as typeof this.activeSubTab | null;
        if (sub) {
          this.activeSubTab = sub;
          this.render();
        }
      });
    });

    this.root.querySelector('#mp-travel-btn')?.addEventListener('click', async () => {
      const locSel = this.root.querySelector('#mp-travel-select') as HTMLSelectElement | null;
      const kindSel = this.root.querySelector('#mp-zone-kind-select') as HTMLSelectElement | null;
      if (!locSel?.value) return;
      const res = await this.engine.multiplayerClient.travelZone(
        locSel.value,
        (kindSel?.value as ZoneKind) || 'public'
      );
      if (!res.ok) {
        this.statusMessage = { tone: 'error', text: res.error || 'Không thể chuyển khu vực.' };
        this.render();
      }
    });

    const svgEl = this.root.querySelector('#mp-zone-svg') as SVGSVGElement | null;
    svgEl?.addEventListener('click', async (ev) => {
      if ((ev.target as HTMLElement).closest('[data-inspect-account]')) return;
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = Math.round(((ev.clientX - rect.left) / rect.width) * 800);
      const y = Math.round(((ev.clientY - rect.top) / rect.height) * 520);
      await this.engine.multiplayerClient.moveCoords(x, y);
    });

    this.root.querySelectorAll<HTMLElement>('[data-inspect-account]').forEach((el) => {
      el.addEventListener('click', async () => {
        const accId = el.getAttribute('data-inspect-account');
        if (!accId) return;
        const res = await this.engine.multiplayerClient.getPlayerPublicProfile(accId);
        if (res.ok && res.data) {
          this.inspectedProfile = res.data;
          this.render();
        }
      });
    });

    this.root.querySelector('#mp-close-profile-btn')?.addEventListener('click', () => {
      this.inspectedProfile = null;
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-interact-account]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const targetId = btn.getAttribute('data-interact-account');
        const kind = btn.getAttribute('data-interact-kind') as 'greet' | 'duel_challenge' | 'study_invite';
        if (!targetId) return;
        const res = await this.engine.multiplayerClient.interactWithPlayer(targetId, kind);
        this.statusMessage = res.ok
          ? { tone: 'success', text: res.summary || 'Đã thực hiện tương tác.' }
          : { tone: 'error', text: res.error || 'Không thể tương tác.' };
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-dm-account]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.dmTargetAccountId = btn.getAttribute('data-dm-account');
        this.dmTargetName = btn.getAttribute('data-dm-name');
        this.activeSubTab = 'world';
        this.activeChatChannel = 'dm';
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-add-friend]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = btn.getAttribute('data-add-friend');
        if (!target) return;
        const res = await this.engine.multiplayerClient.sendFriendRequest(target);
        this.statusMessage = res.ok
          ? { tone: 'success', text: `Đã gửi lời mời kết bạn tới @${target}.` }
          : { tone: 'error', text: res.error || 'Không thể gửi lời mời.' };
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-invite-party]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = btn.getAttribute('data-invite-party');
        if (!target) return;
        const res = await this.engine.multiplayerClient.inviteToParty(target);
        this.statusMessage = res.ok
          ? { tone: 'success', text: `Đã mời @${target} vào nhóm.` }
          : { tone: 'error', text: res.error || 'Không thể mời vào nhóm.' };
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-chat-ch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = btn.getAttribute('data-chat-ch') as ChatChannel | null;
        if (ch) {
          this.activeChatChannel = ch;
          this.render();
        }
      });
    });

    this.root.querySelector('#mp-chat-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = this.root.querySelector('#mp-chat-input') as HTMLInputElement | null;
      const content = inp?.value.trim() || '';
      if (!content) return;
      const res = await this.engine.multiplayerClient.sendChat(
        this.activeChatChannel,
        content,
        this.activeChatChannel === 'dm' ? this.dmTargetAccountId : null
      );
      if (res.ok && inp) inp.value = '';
      if (!res.ok) {
        this.statusMessage = { tone: 'error', text: res.error || 'Không thể gửi tin.' };
        this.render();
      }
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-report-msg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const msgId = btn.getAttribute('data-report-msg');
        if (!msgId) return;
        const res = await this.engine.multiplayerClient.reportMessage(msgId, 'Nội dung không phù hợp');
        this.statusMessage = res.ok
          ? { tone: 'info', text: 'Đã ghi nhận báo cáo tin nhắn lên hệ thống kiểm duyệt.' }
          : { tone: 'error', text: res.error || 'Không thể báo cáo.' };
        this.render();
      });
    });

    this.root.querySelector('#mp-friend-add-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = this.root.querySelector('#mp-friend-username') as HTMLInputElement | null;
      const target = inp?.value.trim().replace(/^@/, '') || '';
      if (!target) return;
      const res = await this.engine.multiplayerClient.sendFriendRequest(target);
      this.statusMessage = res.ok
        ? { tone: 'success', text: `Đã gửi lời mời kết bạn tới @${target}.` }
        : { tone: 'error', text: res.error || 'Không thể kết bạn.' };
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-friend-accept]').forEach((btn) => {
      btn.addEventListener('click', () => void this.engine.multiplayerClient.respondFriendRequest(btn.getAttribute('data-friend-accept')!, true));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-friend-decline]').forEach((btn) => {
      btn.addEventListener('click', () => void this.engine.multiplayerClient.respondFriendRequest(btn.getAttribute('data-friend-decline')!, false));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-friend-remove]').forEach((btn) => {
      btn.addEventListener('click', () => void this.engine.multiplayerClient.removeFriend(btn.getAttribute('data-friend-remove')!));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-block-account]').forEach((btn) => {
      btn.addEventListener('click', () => void this.engine.multiplayerClient.blockPlayer(btn.getAttribute('data-block-account')!));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-unblock-account]').forEach((btn) => {
      btn.addEventListener('click', () => void this.engine.multiplayerClient.unblockPlayer(btn.getAttribute('data-unblock-account')!));
    });

    this.root.querySelector('#mp-create-party-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = this.root.querySelector('#mp-party-name-input') as HTMLInputElement | null;
      const res = await this.engine.multiplayerClient.createParty(inp?.value.trim() || undefined);
      if (!res.ok) this.statusMessage = { tone: 'error', text: res.error || 'Không thể tạo nhóm.' };
      this.render();
    });

    this.root.querySelector('#mp-invite-party-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = this.root.querySelector('#mp-party-invite-input') as HTMLInputElement | null;
      const target = inp?.value.trim().replace(/^@/, '') || '';
      if (!target) return;
      const res = await this.engine.multiplayerClient.inviteToParty(target);
      this.statusMessage = res.ok
        ? { tone: 'success', text: `Đã gửi lời mời vào nhóm tới @${target}.` }
        : { tone: 'error', text: res.error || 'Không thể mời.' };
      this.render();
    });

    this.root.querySelector('#mp-leave-party-btn')?.addEventListener('click', () => void this.engine.multiplayerClient.leaveParty());
    this.root.querySelector('#mp-disband-party-btn')?.addEventListener('click', () => void this.engine.multiplayerClient.disbandParty());
    this.root.querySelectorAll<HTMLButtonElement>('[data-party-transfer]').forEach((btn) => {
      btn.addEventListener('click', () => void this.engine.multiplayerClient.transferPartyLeader(btn.getAttribute('data-party-transfer')!));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-party-accept]').forEach((btn) => {
      btn.addEventListener('click', () => void this.engine.multiplayerClient.respondPartyInvite(btn.getAttribute('data-party-accept')!, true));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-party-decline]').forEach((btn) => {
      btn.addEventListener('click', () => void this.engine.multiplayerClient.respondPartyInvite(btn.getAttribute('data-party-decline')!, false));
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-quest-join]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await this.engine.multiplayerClient.joinQuest(btn.getAttribute('data-quest-join')!);
        if (!res.ok) this.statusMessage = { tone: 'error', text: res.error || 'Lỗi tham gia nhiệm vụ.' };
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-quest-contrib]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await this.engine.multiplayerClient.contributeQuest(btn.getAttribute('data-quest-contrib')!, 25);
        if (!res.ok) this.statusMessage = { tone: 'error', text: res.error || 'Không thể đóng góp.' };
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-quest-claim]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await this.engine.multiplayerClient.claimQuestReward(btn.getAttribute('data-quest-claim')!);
        this.statusMessage = res.ok
          ? { tone: 'success', text: 'Đã nhận phần thưởng nhiệm vụ phối hợp!' }
          : { tone: 'error', text: res.error || 'Không thể nhận thưởng.' };
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-quest-leave]').forEach((btn) => {
      btn.addEventListener('click', () => void this.engine.multiplayerClient.leaveQuest(btn.getAttribute('data-quest-leave')!));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-event-contrib]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await this.engine.multiplayerClient.contributeSharedEvent(btn.getAttribute('data-event-contrib')!, 25);
        this.statusMessage = res.ok
          ? { tone: 'success', text: 'Đã đóng góp vào sự kiện cộng đồng Thế Giới Chung!' }
          : { tone: 'error', text: res.error || 'Không thể đóng góp sự kiện.' };
        this.render();
      });
    });

    this.root.querySelector('#mp-read-all-ntf-btn')?.addEventListener('click', () => {
      void this.engine.multiplayerClient.markAllNotificationsRead();
    });

    // Giữ thanh cuộn chat ở cuối
    const chatLog = this.root.querySelector('#mp-chat-log');
    if (chatLog && snap.chatMessages.length > 0) {
      chatLog.scrollTop = chatLog.scrollHeight;
    }
  }
}
