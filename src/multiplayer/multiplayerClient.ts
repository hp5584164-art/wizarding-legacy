import type { WizardCharacter } from '../types/character';
import type {
  AuthAccountSummary,
  ChatChannel,
  CoopQuestView,
  HostingCapabilityReport,
  MovementDirection,
  MpCharacterRecord,
  MultiplayerFullSnapshot,
  PlayerActivityState,
  PublicCharacterSummary,
  PublicPlayerPresence,
  SharedEventView,
  WsClientMessage,
  WsServerMessage,
  ZoneKind,
} from '../types/multiplayer';
import type { MultiplayerWorldAdapter, WorldEntityPresence } from '../types/worldMap';
import { getLocationById } from '../world/worldCatalog';

export type WsConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface MultiplayerClientState {
  connectionState: WsConnectionState;
  latencyMs: number | null;
  lastError: string | null;
  snapshot: MultiplayerFullSnapshot | null;
  hostingReport: HostingCapabilityReport | null;
}

function makeRequestId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export class MultiplayerClient implements MultiplayerWorldAdapter {
  readonly mode = 'local_single_client_ready' as const;

  private token: string | null = null; // Giữ hoàn toàn trong RAM JS (không lưu localStorage/sessionStorage)
  private connectionState: WsConnectionState = 'disconnected';
  private latencyMs: number | null = null;
  private lastError: string | null = null;
  private snapshot: MultiplayerFullSnapshot | null = null;
  private hostingReport: HostingCapabilityReport | null = null;

  private ws: WebSocket | null = null;
  private heartbeatTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private manualDisconnect = false;

  private readonly listeners = new Set<(state: MultiplayerClientState) => void>();

  subscribe(listener: (state: MultiplayerClientState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): MultiplayerClientState {
    return {
      connectionState: this.connectionState,
      latencyMs: this.latencyMs,
      lastError: this.lastError,
      snapshot: this.snapshot,
      hostingReport: this.hostingReport,
    };
  }

  private emit(): void {
    const st = this.getState();
    for (const fn of this.listeners) {
      try {
        fn(st);
      } catch {
        // Ignore UI subscriber errors
      }
    }
  }

  isAuthenticated(): boolean {
    return Boolean(this.token && this.snapshot?.account);
  }

  getAccessTokenForSync(): string | null {
    return this.token;
  }

  getClockSourceLabel(): string {
    return this.connectionState === 'connected'
      ? 'Đồng bộ Thời gian Thực WebSocket (Máy chủ Thế Giới Chung)'
      : 'Đồng hồ thế giới thống nhất cục bộ (Chưa bật phiên Multiplayer)';
  }

  listEntitiesAtLocation(locationId: string): WorldEntityPresence[] {
    const out: WorldEntityPresence[] = [];
    if (this.snapshot && this.connectionState === 'connected') {
      for (const p of this.snapshot.zonePlayers) {
        if (p.locationId === locationId && p.online) {
          out.push({
            entityId: `mp_${p.characterId}`,
            kind: 'player',
            displayName: `${p.displayName} (Online)`,
            locationId: p.locationId,
            regionId: getLocationById(p.locationId)?.regionId ?? 'reg_academy',
            activityNote: `Người chơi @${p.username} · Cấp ${p.overallLevel}`,
            updatedAt: p.updatedAt,
          });
        }
      }
    }
    return out;
  }

  async broadcastPlayerMove(_presence: WorldEntityPresence): Promise<void> {
    // Vị trí multiplayer luôn do server xác thực qua travelZone / moveCoords
  }

  private async apiRequest<T>(
    path: string,
    options: { method?: 'GET' | 'POST'; body?: unknown } = {}
  ): Promise<{ ok: boolean; error?: string; code?: string; data?: T }> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    try {
      const res = await fetch(path, {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
      const json = (await res.json()) as { ok: boolean; error?: string; code?: string; data?: T; token?: string; account?: AuthAccountSummary };
      return json as { ok: boolean; error?: string; code?: string; data?: T };
    } catch {
      return { ok: false, error: 'Không thể kết nối tới máy chủ multiplayer.' };
    }
  }

  async loadHostingCapabilities(): Promise<HostingCapabilityReport | null> {
    const res = await this.apiRequest<HostingCapabilityReport>('/api/mp/health');
    if (res.ok && res.data) {
      this.hostingReport = res.data;
      this.emit();
      return res.data;
    }
    return null;
  }

  async register(input: { username: string; password: string; displayName: string }): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch('/api/mp/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; token?: string };
      if (!json.ok || !json.token) {
        this.lastError = json.error || 'Đăng ký thất bại.';
        this.emit();
        return { ok: false, error: this.lastError };
      }
      this.token = json.token;
      this.lastError = null;
      await this.refreshSnapshot();
      this.connectWebSocket();
      return { ok: true };
    } catch {
      this.lastError = 'Lỗi kết nối máy chủ khi đăng ký.';
      this.emit();
      return { ok: false, error: this.lastError };
    }
  }

  async login(input: { username: string; password: string }): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch('/api/mp/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; token?: string };
      if (!json.ok || !json.token) {
        this.lastError = json.error || 'Đăng nhập thất bại.';
        this.emit();
        return { ok: false, error: this.lastError };
      }
      this.token = json.token;
      this.lastError = null;
      await this.refreshSnapshot();
      this.connectWebSocket();
      return { ok: true };
    } catch {
      this.lastError = 'Lỗi kết nối máy chủ khi đăng nhập.';
      this.emit();
      return { ok: false, error: this.lastError };
    }
  }

  async logout(): Promise<void> {
    this.manualDisconnect = true;
    this.stopWsTimers();
    if (this.token) {
      await this.apiRequest('/api/mp/auth/logout', { method: 'POST' });
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.token = null;
    this.snapshot = null;
    this.connectionState = 'disconnected';
    this.latencyMs = null;
    this.lastError = null;
    this.emit();
  }

  async refreshSnapshot(): Promise<MultiplayerFullSnapshot | null> {
    if (!this.token) return null;
    const res = await this.apiRequest<MultiplayerFullSnapshot>('/api/mp/snapshot');
    if (res.ok && res.data) {
      this.snapshot = res.data;
      this.emit();
      return res.data;
    }
    if (res.error) {
      this.lastError = res.error;
      this.emit();
    }
    return null;
  }

  connectWebSocket(): void {
    if (!this.token || typeof window === 'undefined' || typeof WebSocket === 'undefined') {
      return;
    }
    this.manualDisconnect = false;
    this.stopWsTimers();
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      this.ws.close();
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    this.connectionState = this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting';
    this.emit();

    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      const authMsg: WsClientMessage = {
        type: 'auth',
        token: this.token!,
        characterId: this.snapshot?.activeCharacter?.characterId ?? null,
      };
      ws.send(JSON.stringify(authMsg));
      this.startHeartbeat();
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as WsServerMessage;
        this.handleServerMessage(msg);
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      this.stopWsTimers();
      this.ws = null;
      if (this.manualDisconnect || !this.token) {
        this.connectionState = 'disconnected';
        this.emit();
        return;
      }
      this.connectionState = 'reconnecting';
      this.emit();
      const delayMs = Math.min(15000, 1000 * Math.pow(2, this.reconnectAttempt));
      this.reconnectAttempt += 1;
      this.reconnectTimer = window.setTimeout(() => {
        this.connectWebSocket();
      }, delayMs);
    };

    ws.onerror = () => {
      this.lastError = 'Kết nối thời gian thực gặp gián đoạn, đang thử lại...';
      this.emit();
    };
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
    }
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping', sentAt: Date.now() } satisfies WsClientMessage));
      }
    }, 15000);
  }

  private stopWsTimers(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private handleServerMessage(msg: WsServerMessage): void {
    if (msg.type === 'auth_ok') {
      this.connectionState = 'connected';
      this.lastError = null;
      void this.refreshSnapshot();
      return;
    }
    if (msg.type === 'auth_error') {
      this.lastError = msg.message;
      this.connectionState = 'disconnected';
      this.emit();
      return;
    }
    if (msg.type === 'pong') {
      this.latencyMs = Math.max(1, Date.now() - msg.sentAt);
      this.emit();
      return;
    }
    if (!this.snapshot) return;

    if (msg.type === 'zone_snapshot') {
      this.snapshot.currentInstance = msg.instance;
      this.snapshot.zonePlayers = msg.players;
      this.emit();
    } else if (msg.type === 'player_joined') {
      const idx = this.snapshot.zonePlayers.findIndex((p) => p.accountId === msg.player.accountId);
      if (idx >= 0) this.snapshot.zonePlayers[idx] = msg.player;
      else this.snapshot.zonePlayers.push(msg.player);
      this.emit();
    } else if (msg.type === 'player_left') {
      this.snapshot.zonePlayers = this.snapshot.zonePlayers.filter((p) => p.accountId !== msg.accountId);
      this.emit();
    } else if (msg.type === 'player_moved') {
      const idx = this.snapshot.zonePlayers.findIndex((p) => p.accountId === msg.player.accountId);
      if (idx >= 0) this.snapshot.zonePlayers[idx] = msg.player;
      else this.snapshot.zonePlayers.push(msg.player);
      if (this.snapshot.activeCharacter && msg.player.characterId === this.snapshot.activeCharacter.characterId) {
        this.snapshot.activeCharacter.posX = msg.player.posX;
        this.snapshot.activeCharacter.posY = msg.player.posY;
      }
      this.emit();
    } else if (msg.type === 'chat_message') {
      if (!this.snapshot.chatMessages.some((m) => m.messageId === msg.message.messageId)) {
        this.snapshot.chatMessages = [...this.snapshot.chatMessages.slice(-59), msg.message];
        this.emit();
      }
    } else if (msg.type === 'notification_new') {
      if (!this.snapshot.notifications.some((n) => n.notificationId === msg.notification.notificationId)) {
        this.snapshot.notifications = [msg.notification, ...this.snapshot.notifications].slice(0, 40);
        this.snapshot.unreadNotificationCount = this.snapshot.notifications.filter((n) => !n.isRead).length;
        this.emit();
      }
    } else if (msg.type === 'party_updated') {
      this.snapshot.party = msg.party;
      this.emit();
    } else if (msg.type === 'quest_updated') {
      const idx = this.snapshot.coopQuests.findIndex((q) => q.questId === msg.quest.questId);
      if (idx >= 0) this.snapshot.coopQuests[idx] = msg.quest;
      else this.snapshot.coopQuests.push(msg.quest);
      this.emit();
    } else if (msg.type === 'shared_event_updated') {
      const idx = this.snapshot.sharedEvents.findIndex((e) => e.eventId === msg.event.eventId);
      if (idx >= 0) this.snapshot.sharedEvents[idx] = msg.event;
      this.emit();
    } else if (msg.type === 'social_updated') {
      void this.refreshSnapshot();
    } else if (msg.type === 'error') {
      this.lastError = msg.message;
      this.emit();
    }
  }

  // ============================================================================
  // GAMEPLAY ACTIONS (SERVER-AUTHORITATIVE)
  // ============================================================================

  async syncLocalCharacterToServer(character: WizardCharacter, overallLevel = 1): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest<MpCharacterRecord>('/api/mp/characters', {
      method: 'POST',
      body: {
        characterId: character.identity.characterId,
        fullName: character.identity.fullName,
        nickname: character.identity.nickname,
        overallVibe: character.appearance.overallVibe,
        magicLineageLabel: character.background.magicLineage,
        overallLevel,
        // Lưu bản tóm tắt tính cách/bí mật ở privateData — server khóa hoàn toàn cho chủ sở hữu
        privateData: {
          secrets: character.secrets,
          past: character.past,
        },
      },
    });
    if (!res.ok) return { ok: false, error: res.error };
    await this.refreshSnapshot();
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.token) {
      this.ws.send(JSON.stringify({ type: 'auth', token: this.token, characterId: character.identity.characterId } satisfies WsClientMessage));
    }
    return { ok: true };
  }

  async createServerCharacter(fullName: string, overallVibe: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest<MpCharacterRecord>('/api/mp/characters', {
      method: 'POST',
      body: { fullName, overallVibe },
    });
    if (!res.ok) return { ok: false, error: res.error };
    await this.refreshSnapshot();
    return { ok: true };
  }

  async selectCharacter(characterId: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest<MpCharacterRecord>(`/api/mp/characters/${encodeURIComponent(characterId)}/select`, {
      method: 'POST',
    });
    if (!res.ok) return { ok: false, error: res.error };
    await this.refreshSnapshot();
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.token) {
      this.ws.send(JSON.stringify({ type: 'auth', token: this.token, characterId } satisfies WsClientMessage));
    }
    return { ok: true };
  }

  async moveCoords(x: number, y: number, direction?: MovementDirection, activityState?: PlayerActivityState): Promise<{ ok: boolean; error?: string }> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'move_coords', x, y, direction, activityState } satisfies WsClientMessage));
      return { ok: true };
    }
    const res = await this.apiRequest<PublicPlayerPresence>('/api/mp/zones/move', {
      method: 'POST',
      body: { x, y, direction, activityState },
    });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async travelZone(targetLocationId: string, zoneKind: ZoneKind = 'public'): Promise<{ ok: boolean; error?: string }> {
    const partyId = this.snapshot?.party?.partyId ?? null;
    const res = await this.apiRequest('/api/mp/zones/travel', {
      method: 'POST',
      body: { targetLocationId, zoneKind, partyId },
    });
    if (res.ok) {
      await this.refreshSnapshot();
      if (this.ws && this.ws.readyState === WebSocket.OPEN && this.token) {
        this.ws.send(JSON.stringify({ type: 'auth', token: this.token, characterId: this.snapshot?.activeCharacter?.characterId } satisfies WsClientMessage));
      }
    }
    return { ok: res.ok, error: res.error };
  }

  async sendChat(channel: ChatChannel, content: string, recipientAccountId?: string | null): Promise<{ ok: boolean; error?: string }> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'chat_send', channel, content, recipientAccountId } satisfies WsClientMessage));
      return { ok: true };
    }
    const res = await this.apiRequest('/api/mp/chat/send', {
      method: 'POST',
      body: { channel, content, recipientAccountId },
    });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async reportMessage(messageId: string, reason: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/chat/report', {
      method: 'POST',
      body: { messageId, reason },
    });
    return { ok: res.ok, error: res.error };
  }

  async getPlayerPublicProfile(accountId: string): Promise<{
    ok: boolean;
    error?: string;
    data?: { account: { accountId: string; username: string; displayName: string }; character: PublicCharacterSummary | null; online: boolean };
  }> {
    return this.apiRequest(`/api/mp/players/${encodeURIComponent(accountId)}/profile`);
  }

  async sendFriendRequest(target: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/friends/request', { method: 'POST', body: { target } });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async respondFriendRequest(otherAccountId: string, accept: boolean): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/friends/respond', { method: 'POST', body: { otherAccountId, accept } });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async removeFriend(otherAccountId: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/friends/remove', { method: 'POST', body: { otherAccountId } });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async blockPlayer(targetAccountId: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/friends/block', { method: 'POST', body: { targetAccountId } });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async unblockPlayer(targetAccountId: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/friends/unblock', { method: 'POST', body: { targetAccountId } });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async interactWithPlayer(targetAccountId: string, action: 'greet' | 'duel_challenge' | 'study_invite'): Promise<{ ok: boolean; error?: string; summary?: string }> {
    const res = await this.apiRequest<{ summary: string }>('/api/mp/players/interact', {
      method: 'POST',
      body: { targetAccountId, action },
    });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error, summary: res.data?.summary };
  }

  async createParty(name?: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/party/create', { method: 'POST', body: { name } });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async inviteToParty(target: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/party/invite', { method: 'POST', body: { target } });
    return { ok: res.ok, error: res.error };
  }

  async respondPartyInvite(inviteId: string, accept: boolean): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/party/respond', { method: 'POST', body: { inviteId, accept } });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async leaveParty(): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/party/leave', { method: 'POST' });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async transferPartyLeader(newLeaderAccountId: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/party/transfer', { method: 'POST', body: { newLeaderAccountId } });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async disbandParty(): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest('/api/mp/party/disband', { method: 'POST' });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async joinQuest(questId: string): Promise<{ ok: boolean; error?: string; data?: CoopQuestView }> {
    const res = await this.apiRequest<CoopQuestView>(`/api/mp/quests/${encodeURIComponent(questId)}/join`, { method: 'POST' });
    if (res.ok) await this.refreshSnapshot();
    return res;
  }

  async contributeQuest(questId: string, amount = 25): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest(`/api/mp/quests/${encodeURIComponent(questId)}/contribute`, {
      method: 'POST',
      body: { amount, requestId: makeRequestId('qc') },
    });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async claimQuestReward(questId: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest(`/api/mp/quests/${encodeURIComponent(questId)}/claim`, {
      method: 'POST',
      body: { requestId: makeRequestId('qclaim') },
    });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async leaveQuest(questId: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.apiRequest(`/api/mp/quests/${encodeURIComponent(questId)}/leave`, { method: 'POST' });
    if (res.ok) await this.refreshSnapshot();
    return { ok: res.ok, error: res.error };
  }

  async contributeSharedEvent(eventId: string, points = 25): Promise<{ ok: boolean; error?: string; data?: { event: SharedEventView } }> {
    const res = await this.apiRequest<{ event: SharedEventView }>(`/api/mp/events/${encodeURIComponent(eventId)}/contribute`, {
      method: 'POST',
      body: { points, requestId: makeRequestId('evc') },
    });
    if (res.ok) await this.refreshSnapshot();
    return res;
  }

  async markAllNotificationsRead(): Promise<void> {
    await this.apiRequest('/api/mp/notifications/read-all', { method: 'POST' });
    await this.refreshSnapshot();
  }
}
