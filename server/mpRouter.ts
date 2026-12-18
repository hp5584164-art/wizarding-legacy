import express, { type Request, type Response } from 'express';
import type { Server as HttpServer } from 'node:http';
import { GoogleGenAI } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  HostingCapabilityReport,
  WsClientMessage,
  WsServerMessage,
} from '../src/types/multiplayer';
import { getAllZoneDefinitions } from '../src/multiplayer/mpWorldZones';
import { MpAuthService, type VerifiedSessionContext } from './mpAuth';
import type { MpDatabase } from './mpDatabase';
import { MpEngine } from './mpEngine';
import { MpLoreEngine } from './mpLoreEngine';
import { MpStoryEngine } from './mpStoryEngine';
import { MpTimelineEngine } from './mpTimelineEngine';
import { MpPastLivesEngine } from './mpPastLivesEngine';
import { MpChroniclesEngine } from './mpChroniclesEngine';

const MAX_WS_PAYLOAD_BYTES = 8192;
const WS_RATE_WINDOW_MS = 1000;
const WS_RATE_MAX_MSGS = 15;
const HEARTBEAT_INTERVAL_MS = 15000;
const HEARTBEAT_TIMEOUT_MS = 45000;
const MAX_WS_CONNECTIONS = 150;

interface SocketMeta {
  ws: WebSocket;
  accountId: string | null;
  sessionId: string | null;
  characterId: string | null;
  instanceId: string | null;
  lastHeartbeatMs: number;
  msgTimestamps: number[];
}

export interface AttachedMultiplayerRuntime {
  db: MpDatabase;
  auth: MpAuthService;
  engine: MpEngine;
  wss: WebSocketServer;
  getActiveSocketCount: () => number;
  shutdown: () => void;
}

export function attachMultiplayerServer(
  httpServer: HttpServer,
  app: express.Express,
  database: MpDatabase,
  options?: { zoneCapacity?: number; maxConnections?: number }
): AttachedMultiplayerRuntime {
  const auth = new MpAuthService(database);
  const engine = new MpEngine(database, auth, { zoneCapacity: options?.zoneCapacity });
  const loreEngine = new MpLoreEngine(database);
  const storyEngine = new MpStoryEngine(database);
  const timelineEngine = new MpTimelineEngine(database);
  const pastLivesEngine = new MpPastLivesEngine(database);
  const chroniclesEngine = new MpChroniclesEngine(database);
  const maxConnections = options?.maxConnections ?? MAX_WS_CONNECTIONS;

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  const socketsByWs = new Map<WebSocket, SocketMeta>();
  const socketsByAccount = new Map<string, Set<WebSocket>>();
  let shuttingDown = false;

  function sendWs(ws: WebSocket, msg: WsServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  function broadcastToAccount(accountId: string, msg: WsServerMessage): void {
    const set = socketsByAccount.get(accountId);
    if (!set) return;
    for (const ws of set) {
      sendWs(ws, msg);
    }
  }

  function broadcastToInstance(instanceId: string, msg: WsServerMessage, excludeAccountId?: string): void {
    for (const meta of socketsByWs.values()) {
      if (meta.accountId && meta.instanceId === instanceId && meta.accountId !== excludeAccountId) {
        sendWs(meta.ws, msg);
      }
    }
  }

  function broadcastAllAuthenticated(msg: WsServerMessage): void {
    for (const meta of socketsByWs.values()) {
      if (meta.accountId) {
        sendWs(meta.ws, msg);
      }
    }
  }

  engine.setBroadcastHooks({
    onZoneJoined: (accountId, instanceId, presence) => {
      const set = socketsByAccount.get(accountId);
      if (set) {
        for (const ws of set) {
          const meta = socketsByWs.get(ws);
          if (meta) meta.instanceId = instanceId;
        }
      }
      broadcastToInstance(instanceId, { type: 'player_joined', player: presence }, accountId);
    },
    onZoneLeft: (accountId, characterId, instanceId) => {
      broadcastToInstance(instanceId, { type: 'player_left', accountId, characterId, instanceId }, accountId);
    },
    onPlayerMoved: (instanceId, presence) => {
      broadcastToInstance(instanceId, { type: 'player_moved', player: presence });
    },
    onChatMessage: (message, recipientAccountIds) => {
      if (message.channel === 'global') {
        broadcastAllAuthenticated({ type: 'chat_message', message });
      } else if (message.channel === 'zone' || message.channel === 'system') {
        broadcastToInstance(message.scopeId, { type: 'chat_message', message });
      } else if (recipientAccountIds) {
        for (const accId of recipientAccountIds) {
          broadcastToAccount(accId, { type: 'chat_message', message });
        }
      }
    },
    onNotification: (notification) => {
      broadcastToAccount(notification.recipientAccountId, { type: 'notification_new', notification });
    },
    onPartyUpdated: (memberAccountIds, party) => {
      for (const accId of memberAccountIds) {
        broadcastToAccount(accId, { type: 'party_updated', party });
      }
    },
    onQuestUpdated: (quest) => {
      broadcastAllAuthenticated({ type: 'quest_updated', quest });
    },
    onSharedEventUpdated: (event) => {
      broadcastAllAuthenticated({ type: 'shared_event_updated', event });
    },
    onSocialUpdated: (accountIds) => {
      for (const accId of accountIds) {
        broadcastToAccount(accId, { type: 'social_updated' });
      }
    },
  });

  loreEngine.setBroadcastHooks({
    onLoreUpdated: (payload) => {
      broadcastAllAuthenticated({
        type: 'lore_updated',
        scope: payload.scope,
        entityId: payload.entityId,
        actorName: payload.actorName,
        summary: payload.summary,
      });
    },
  });

  storyEngine.setBroadcastHooks({
    onStoryUpdated: (payload) => {
      broadcastAllAuthenticated({
        type: 'story_updated',
        scope: payload.scope,
        storylineId: payload.storylineId,
        actorName: payload.actorName,
        summary: payload.summary,
        version: payload.version,
      });
    },
  });

  timelineEngine.setBroadcastHooks({
    onTimelineUpdated: (payload) => {
      broadcastAllAuthenticated({
        type: 'timeline_updated',
        ownershipScope: payload.ownershipScope,
        timelineId: payload.timelineId,
        timelineName: payload.timelineName,
        action: payload.action,
        actorName: payload.actorName,
        summary: payload.summary,
        version: payload.version,
      });
    },
  });

  pastLivesEngine.setBroadcastHooks({
    onPastLifeUpdated: (payload) => {
      broadcastAllAuthenticated({
        type: 'past_life_updated',
        privacyScope: payload.privacyScope,
        pastLifeId: payload.pastLifeId,
        action: payload.action,
        actorName: payload.actorName,
        summary: payload.summary,
        version: payload.version,
      });
    },
  });

  chroniclesEngine.setBroadcastHooks({
    onChroniclesUpdated: (payload) => {
      broadcastAllAuthenticated({
        type: 'chronicles_updated',
        scope: payload.scope,
        actorName: payload.actorName,
        summary: payload.summary,
        version: payload.version,
      });
    },
  });

  // HTTP Upgrade handler dành riêng cho /ws (không ảnh hưởng các route khác)
  httpServer.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname !== '/ws') {
      return;
    }
    if (socketsByWs.size >= maxConnections) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    const meta: SocketMeta = {
      ws,
      accountId: null,
      sessionId: null,
      characterId: null,
      instanceId: null,
      lastHeartbeatMs: Date.now(),
      msgTimestamps: [],
    };
    socketsByWs.set(ws, meta);

    ws.on('message', (rawBuf) => {
      const nowMs = Date.now();
      meta.lastHeartbeatMs = nowMs;

      // Rate limiting per socket
      meta.msgTimestamps = meta.msgTimestamps.filter((ts) => nowMs - ts < WS_RATE_WINDOW_MS);
      if (meta.msgTimestamps.length >= WS_RATE_MAX_MSGS) {
        sendWs(ws, { type: 'error', code: 'RATE_LIMITED', message: 'Tần suất thông điệp quá cao.' });
        return;
      }
      meta.msgTimestamps.push(nowMs);

      let msg: WsClientMessage;
      try {
        msg = JSON.parse(rawBuf.toString('utf8')) as WsClientMessage;
      } catch {
        sendWs(ws, { type: 'error', code: 'INVALID_JSON', message: 'Thông điệp WebSocket sai định dạng.' });
        return;
      }

      if (msg.type === 'ping') {
        if (meta.accountId) engine.touchHeartbeat(meta.accountId);
        sendWs(ws, { type: 'pong', sentAt: Number(msg.sentAt) || nowMs, serverTimeMs: nowMs });
        return;
      }

      if (msg.type === 'auth') {
        const verified = auth.verifyToken(msg.token);
        if (!verified) {
          sendWs(ws, { type: 'auth_error', code: 'UNAUTHORIZED', message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
          return;
        }

        // Remove old account association if re-authing
        if (meta.accountId) {
          socketsByAccount.get(meta.accountId)?.delete(ws);
        }

        meta.accountId = verified.account.accountId;
        meta.sessionId = verified.sessionId;

        let set = socketsByAccount.get(meta.accountId);
        if (!set) {
          set = new Set();
          socketsByAccount.set(meta.accountId, set);
        }
        set.add(ws);

        const targetCharId = msg.characterId ?? verified.activeCharacterId;
        if (targetCharId) {
          const selRes = engine.selectActiveCharacter(meta.accountId, verified.sessionId, targetCharId);
          if (selRes.ok && selRes.data) {
            meta.characterId = selRes.data.characterId;
            meta.instanceId = selRes.data.instanceId;
          }
        } else {
          const chars = engine.listMyCharacters(meta.accountId);
          if (chars[0]) {
            const selRes = engine.selectActiveCharacter(meta.accountId, verified.sessionId, chars[0].characterId);
            if (selRes.ok && selRes.data) {
              meta.characterId = selRes.data.characterId;
              meta.instanceId = selRes.data.instanceId;
            }
          }
        }

        const pres = engine.getAccountPresence(meta.accountId);
        meta.instanceId = pres?.instanceId ?? meta.instanceId;

        sendWs(ws, {
          type: 'auth_ok',
          accountId: meta.accountId,
          characterId: meta.characterId,
          instanceId: meta.instanceId,
          serverTime: new Date().toISOString(),
        });

        if (meta.instanceId) {
          const inst = engine.getInstanceById(meta.instanceId);
          if (inst) {
            sendWs(ws, {
              type: 'zone_snapshot',
              instance: inst,
              players: engine.getZonePlayers(meta.instanceId),
            });
          }
        }
        return;
      }

      if (!meta.accountId) {
        sendWs(ws, { type: 'auth_error', code: 'NOT_AUTHENTICATED', message: 'Cần xác thực phiên trước khi thao tác.' });
        return;
      }

      if (msg.type === 'move_coords') {
        const res = engine.moveCoordinates(meta.accountId, {
          x: msg.x,
          y: msg.y,
          direction: msg.direction,
          activityState: msg.activityState,
        });
        if (!res.ok) {
          sendWs(ws, { type: 'error', code: res.code || 'MOVE_REJECTED', message: res.error || 'Di chuyển bị từ chối.' });
        }
        return;
      }

      if (msg.type === 'travel_zone') {
        const res = engine.travelToZone(meta.accountId, {
          targetLocationId: msg.targetLocationId,
          zoneKind: msg.zoneKind,
          partyId: msg.partyId,
          specificInstanceId: msg.instanceId,
        });
        if (!res.ok || !res.data) {
          sendWs(ws, { type: 'error', code: res.code || 'TRAVEL_REJECTED', message: res.error || 'Không thể chuyển khu.' });
          return;
        }
        meta.instanceId = res.data.instance.instanceId;
        sendWs(ws, {
          type: 'zone_snapshot',
          instance: res.data.instance,
          players: res.data.players,
        });
        return;
      }

      if (msg.type === 'chat_send') {
        const res = engine.sendChatMessage(meta.accountId, {
          channel: msg.channel,
          content: msg.content,
          scopeId: msg.scopeId,
          recipientAccountId: msg.recipientAccountId,
        });
        if (!res.ok) {
          sendWs(ws, { type: 'error', code: res.code || 'CHAT_ERROR', message: res.error || 'Không gửi được tin nhắn.' });
        }
        return;
      }

      if (msg.type === 'player_interact') {
        const res = engine.interactWithPlayer(meta.accountId, msg.targetAccountId, msg.action);
        if (!res.ok) {
          sendWs(ws, { type: 'error', code: res.code || 'INTERACT_ERROR', message: res.error || 'Không thể tương tác.' });
        }
      }
    });

    ws.on('close', () => {
      socketsByWs.delete(ws);
      if (meta.accountId) {
        const set = socketsByAccount.get(meta.accountId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            socketsByAccount.delete(meta.accountId);
            if (!shuttingDown) {
              engine.markDisconnected(meta.accountId);
            }
          }
        }
      }
    });
  });

  const heartbeatTimer = setInterval(() => {
    const now = Date.now();
    for (const [ws, meta] of socketsByWs.entries()) {
      if (now - meta.lastHeartbeatMs > HEARTBEAT_TIMEOUT_MS) {
        ws.terminate();
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }

  // ============================================================================
  // REST API ROUTER (/api/mp/*)
  // ============================================================================
  const router = express.Router();
  router.use(express.json({ limit: '256kb' }));

  const optionalAuth = (req: Request): VerifiedSessionContext | null => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    return token ? auth.verifyToken(token) : null;
  };

  const requireAuth = (req: Request, res: Response): VerifiedSessionContext | null => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const ctx = auth.verifyToken(token);
    if (!ctx) {
      res.status(401).json({ ok: false, error: 'Chưa đăng nhập hoặc phiên đã hết hạn.' });
      return null;
    }
    return ctx;
  };

  router.get('/health', (_req, res) => {
    const report: HostingCapabilityReport = {
      realtimeTransport: 'websocket_ws',
      wsEndpointPath: '/ws',
      databaseEngine: `SQLite WAL (${database.dbPath})`,
      persistenceScope: 'Lưu bền vững trên đĩa máy chủ đơn (chưa cấu hình cluster nhiều node).',
      schemaVersion: database.appliedMigrations[database.appliedMigrations.length - 1]?.version ?? 1,
      appliedMigrations: database.appliedMigrations,
      activeConnections: socketsByWs.size,
      maxConnectionsPerInstance: maxConnections,
      rateLimitRule: `WS tối đa ${WS_RATE_MAX_MSGS} thông điệp/giây · Chat tối đa 5 tin/8 giây`,
      heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
      limitations: [
        'Máy chủ chạy trên một tiến trình Node.js + SQLite cục bộ trên container hiện tại (không tốn thêm chi phí hosting).',
        'Nếu triển khai đa máy chủ (horizontal scaling), cần nâng cấp sang Redis Pub/Sub và cơ sở dữ liệu tập trung như Cloud SQL / PostgreSQL.',
      ],
    };
    res.json({ ok: true, data: report });
  });

  router.get('/zones', (_req, res) => {
    res.json({ ok: true, data: getAllZoneDefinitions() });
  });

  router.post('/auth/register', (req, res) => {
    const out = auth.registerAccount({
      username: req.body?.username,
      password: req.body?.password,
      displayName: req.body?.displayName,
    });
    if (!out.ok) {
      res.status(400).json(out);
      return;
    }
    res.json(out);
  });

  router.post('/auth/login', (req, res) => {
    const out = auth.loginAccount({
      username: req.body?.username,
      password: req.body?.password,
    });
    if (!out.ok) {
      res.status(401).json(out);
      return;
    }
    res.json(out);
  });

  router.post('/auth/logout', (req, res) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const ctx = auth.verifyToken(token);
    if (ctx) {
      engine.markDisconnected(ctx.account.accountId);
      auth.logoutSession(token);
    }
    res.json({ ok: true });
  });

  router.get('/snapshot', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const snap = engine.getFullSnapshot(ctx.account.accountId, ctx.activeCharacterId);
    res.json({ ok: true, data: snap });
  });

  router.post('/characters', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.upsertCharacter(ctx.account.accountId, ctx.sessionId, req.body || {});
    res.status(out.status).json(out);
  });

  router.post('/characters/:characterId/select', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.selectActiveCharacter(ctx.account.accountId, ctx.sessionId, String(req.params.characterId));
    res.status(out.status).json(out);
  });

  router.get('/players/:accountId/profile', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.getPublicCharacterProfile(String(req.params.accountId));
    res.status(out.status).json(out);
  });

  router.get('/characters/:characterId/private', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.getPrivateCharacterData(ctx.account.accountId, String(req.params.characterId));
    res.status(out.status).json(out);
  });

  router.post('/zones/move', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.moveCoordinates(ctx.account.accountId, req.body || {});
    res.status(out.status).json(out);
  });

  router.post('/zones/travel', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.travelToZone(ctx.account.accountId, req.body || {});
    res.status(out.status).json(out);
  });

  router.post('/friends/request', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.sendFriendRequest(ctx.account.accountId, String(req.body?.target || ''));
    res.status(out.status).json(out);
  });

  router.post('/friends/respond', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.respondFriendRequest(ctx.account.accountId, String(req.body?.otherAccountId || ''), Boolean(req.body?.accept));
    res.status(out.status).json(out);
  });

  router.post('/friends/remove', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.removeFriend(ctx.account.accountId, String(req.body?.otherAccountId || ''));
    res.status(out.status).json(out);
  });

  router.post('/friends/block', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.blockPlayer(ctx.account.accountId, String(req.body?.targetAccountId || ''));
    res.status(out.status).json(out);
  });

  router.post('/friends/unblock', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.unblockPlayer(ctx.account.accountId, String(req.body?.targetAccountId || ''));
    res.status(out.status).json(out);
  });

  router.post('/players/interact', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.interactWithPlayer(
      ctx.account.accountId,
      String(req.body?.targetAccountId || ''),
      req.body?.action || 'greet'
    );
    res.status(out.status).json(out);
  });

  router.post('/chat/send', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.sendChatMessage(ctx.account.accountId, req.body || {});
    res.status(out.status).json(out);
  });

  router.post('/chat/report', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.reportChatMessage(ctx.account.accountId, String(req.body?.messageId || ''), String(req.body?.reason || ''));
    res.status(out.status).json(out);
  });

  router.post('/party/create', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.createParty(ctx.account.accountId, req.body?.name);
    res.status(out.status).json(out);
  });

  router.post('/party/invite', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.inviteToParty(ctx.account.accountId, String(req.body?.target || ''));
    res.status(out.status).json(out);
  });

  router.post('/party/respond', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.respondPartyInvite(ctx.account.accountId, String(req.body?.inviteId || ''), Boolean(req.body?.accept));
    res.status(out.status).json(out);
  });

  router.post('/party/leave', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.leaveParty(ctx.account.accountId);
    res.status(out.status).json(out);
  });

  router.post('/party/transfer', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.transferPartyLeader(ctx.account.accountId, String(req.body?.newLeaderAccountId || ''));
    res.status(out.status).json(out);
  });

  router.post('/party/disband', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.disbandParty(ctx.account.accountId);
    res.status(out.status).json(out);
  });

  router.post('/quests/:questId/join', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.joinCoopQuest(ctx.account.accountId, String(req.params.questId));
    res.status(out.status).json(out);
  });

  router.post('/quests/:questId/contribute', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.contributeCoopQuest(
      ctx.account.accountId,
      String(req.params.questId),
      Number(req.body?.amount ?? 20),
      String(req.body?.requestId || '')
    );
    res.status(out.status).json(out);
  });

  router.post('/quests/:questId/claim', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.claimCoopQuestReward(
      ctx.account.accountId,
      String(req.params.questId),
      String(req.body?.requestId || '')
    );
    res.status(out.status).json(out);
  });

  router.post('/quests/:questId/leave', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.leaveCoopQuest(ctx.account.accountId, String(req.params.questId));
    res.status(out.status).json(out);
  });

  router.post('/events/:eventId/contribute', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = engine.contributeSharedEvent(
      ctx.account.accountId,
      String(req.params.eventId),
      Number(req.body?.points ?? 25),
      String(req.body?.requestId || '')
    );
    res.status(out.status).json(out);
  });

  router.post('/notifications/:notificationId/read', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    engine.markNotificationRead(ctx.account.accountId, String(req.params.notificationId));
    res.json({ ok: true });
  });

  router.post('/notifications/read-all', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    engine.markAllNotificationsRead(ctx.account.accountId);
    res.json({ ok: true });
  });

  // ============================================================================
  // PROMPT 11 — WORLD LORE & TIMELINE REST ENDPOINTS
  // ============================================================================
  router.get('/lore/eras', (req, res) => {
    const ctx = optionalAuth(req);
    const charId =
      typeof req.query.characterId === 'string' ? req.query.characterId : (ctx?.activeCharacterId ?? null);
    res.json({ ok: true, data: loreEngine.listEras(ctx, charId) });
  });

  router.get('/lore/events', (req, res) => {
    const ctx = optionalAuth(req);
    const charId =
      typeof req.query.characterId === 'string' ? req.query.characterId : (ctx?.activeCharacterId ?? null);
    const out = loreEngine.queryTimelineEvents({
      ctx,
      characterId: charId,
      eraId: typeof req.query.eraId === 'string' ? req.query.eraId : undefined,
      verificationStatus:
        typeof req.query.verificationStatus === 'string' ? req.query.verificationStatus : undefined,
      searchQuery: typeof req.query.q === 'string' ? req.query.q : undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 6,
    });
    res.json({ ok: true, data: out });
  });

  router.get('/lore/entries', (req, res) => {
    const ctx = optionalAuth(req);
    const charId =
      typeof req.query.characterId === 'string' ? req.query.characterId : (ctx?.activeCharacterId ?? null);
    const out = loreEngine.queryEncyclopedia({
      ctx,
      characterId: charId,
      category:
        typeof req.query.category === 'string'
          ? (req.query.category as import('../src/types/lore').LoreEntityCategory | 'all')
          : 'all',
      eraId: typeof req.query.eraId === 'string' ? req.query.eraId : 'all',
      verificationStatus:
        typeof req.query.verificationStatus === 'string' ? req.query.verificationStatus : 'all',
      searchQuery: typeof req.query.q === 'string' ? req.query.q : undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 6,
    });
    res.json({ ok: true, data: out });
  });

  router.get('/lore/entries/:entityId', (req, res) => {
    const ctx = optionalAuth(req);
    const charId =
      typeof req.query.characterId === 'string' ? req.query.characterId : (ctx?.activeCharacterId ?? null);
    const out = loreEngine.getEntryDetail(ctx, charId, String(req.params.entityId));
    res.status(out.status).json(out);
  });

  router.get('/lore/graph/:entityId', (req, res) => {
    const ctx = optionalAuth(req);
    const charId =
      typeof req.query.characterId === 'string' ? req.query.characterId : (ctx?.activeCharacterId ?? null);
    const subgraph = loreEngine.queryGraphNeighbors({
      ctx,
      characterId: charId,
      rootEntityId: String(req.params.entityId),
      maxDepth: req.query.maxDepth ? Number(req.query.maxDepth) : 2,
      maxNodes: req.query.maxNodes ? Number(req.query.maxNodes) : 16,
    });
    res.json({ ok: true, data: subgraph });
  });

  router.post('/lore/discover', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = loreEngine.discoverLore(ctx, {
      characterId: String(req.body?.characterId || ctx.activeCharacterId || ''),
      entityId: String(req.body?.entityId || ''),
      method: req.body?.method || 'research_doc',
      sourceId: String(req.body?.sourceId || 'Máy chủ Thế Giới Chung'),
      note: typeof req.body?.note === 'string' ? req.body.note : undefined,
      idempotencyKey:
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      shareWithWorld: Boolean(req.body?.shareWithWorld),
    });
    res.status(out.status).json(out);
  });

  router.get('/lore/revisions', (req, res) => {
    const ctx = optionalAuth(req);
    const targetId = typeof req.query.targetId === 'string' ? req.query.targetId : '';
    if (!targetId) {
      res.status(400).json({ ok: false, error: 'Thiếu tham số targetId.' });
      return;
    }
    res.json({ ok: true, data: loreEngine.listRevisionsForTarget(ctx, targetId) });
  });

  router.post('/lore/revisions', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = loreEngine.applyDynamicHistoryRevision(ctx, {
      characterId: String(req.body?.characterId || ctx.activeCharacterId || ''),
      branchKind: req.body?.branchKind || 'personal',
      targetType: req.body?.targetType || 'event',
      targetId: String(req.body?.targetId || ''),
      cause: String(req.body?.cause || ''),
      newOutcomeOrBody: String(req.body?.newOutcomeOrBody || ''),
      impactScope: req.body?.impactScope || 'personal',
      directConsequence: String(req.body?.directConsequence || ''),
      longTermConsequence: String(req.body?.longTermConsequence || ''),
      linkedStoryEventId:
        typeof req.body?.linkedStoryEventId === 'string'
          ? req.body.linkedStoryEventId
          : undefined,
      idempotencyKey:
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
    });
    res.status(out.status).json(out);
  });

  router.get('/lore/backup', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    res.json({ ok: true, data: loreEngine.exportBackupSummary(ctx) });
  });

  // ============================================================================
  // PROMPT 12 — CANON STORYLINE, BRANCHING CHOICES & CONSEQUENCE ENDPOINTS
  // ============================================================================
  router.get('/story/overview', (req, res) => {
    const ctx = optionalAuth(req);
    const charId =
      typeof req.query.characterId === 'string' ? req.query.characterId : (ctx?.activeCharacterId ?? null);
    res.json({ ok: true, data: storyEngine.listStorylinesOverview(ctx, charId) });
  });

  router.post('/story/choice', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = storyEngine.submitStoryChoice(ctx, {
      characterId: String(req.body?.characterId || ctx.activeCharacterId || ''),
      storylineId: String(req.body?.storylineId || ''),
      sceneId: String(req.body?.sceneId || ''),
      choiceId: String(req.body?.choiceId || ''),
      confirmedByPlayer: Boolean(req.body?.confirmedByPlayer),
      expectedVersion:
        typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined,
      idempotencyKey:
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      clientCustomConsequences: req.body?.clientCustomConsequences,
      characterOwnedSkillLevels:
        req.body?.characterOwnedSkillLevels && typeof req.body.characterOwnedSkillLevels === 'object'
          ? (req.body.characterOwnedSkillLevels as Record<string, number>)
          : undefined,
      characterInventoryItems: Array.isArray(req.body?.characterInventoryItems)
        ? (req.body.characterInventoryItems as string[])
        : undefined,
    });
    res.status(out.status).json(out);
  });

  router.get('/story/journal', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const charId =
      typeof req.query.characterId === 'string' ? req.query.characterId : (ctx.activeCharacterId ?? '');
    const page = req.query.page ? Number(req.query.page) : 1;
    const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 10;
    const out = storyEngine.listCharacterChoiceJournal(ctx, charId, page, pageSize);
    res.status(out.status).json(out);
  });

  // ============================================================================
  // PROMPT 13 — DESTINY & ALTERNATE TIMELINE MULTIVERSE ENDPOINTS
  // ============================================================================
  router.get('/timeline/overview', (req, res) => {
    const ctx = optionalAuth(req);
    const charId =
      typeof req.query.characterId === 'string' ? req.query.characterId : (ctx?.activeCharacterId ?? null);
    res.json({ ok: true, data: timelineEngine.getOverview(ctx, charId) });
  });

  router.post('/timeline/branch', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = timelineEngine.createBranch(ctx, {
      characterId: String(req.body?.characterId || ctx.activeCharacterId || ''),
      parentTimelineId: String(req.body?.parentTimelineId || 'tl_root_canon_1991'),
      timelineName: String(req.body?.timelineName || ''),
      timelineDescription:
        typeof req.body?.timelineDescription === 'string' ? req.body.timelineDescription : undefined,
      originEventId: String(req.body?.originEventId || 'hevt_philosophers_stone'),
      originDecisionId:
        typeof req.body?.originDecisionId === 'string' ? req.body.originDecisionId : undefined,
      divergencePointSummary: String(req.body?.divergencePointSummary || ''),
      compatibilityMode: req.body?.compatibilityMode,
      ownershipScope: req.body?.ownershipScope,
      sharedGroupId: typeof req.body?.sharedGroupId === 'string' ? req.body.sharedGroupId : undefined,
      participantAccountIds: Array.isArray(req.body?.participantAccountIds)
        ? (req.body.participantAccountIds as string[])
        : undefined,
      divergenceLevel:
        typeof req.body?.divergenceLevel === 'number'
          ? (req.body.divergenceLevel as import('../src/types/destinyTimeline').DivergenceSeverityLevel)
          : undefined,
      initialDelta: req.body?.initialDelta,
      idempotencyKey:
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      clientForgeOverride: req.body?.clientForgeOverride,
      bypassCanonLock: req.body?.bypassCanonLock,
    });
    res.status(out.status).json(out);
  });

  router.post('/timeline/decision', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = timelineEngine.recordDecision(ctx, {
      characterId: String(req.body?.characterId || ctx.activeCharacterId || ''),
      timelineId: String(req.body?.timelineId || ''),
      storyId: String(req.body?.storyId || 'stl_hp_philosopher_mirror'),
      tier: req.body?.tier || 'MAJOR_DECISION',
      choiceId: String(req.body?.choiceId || ''),
      choiceLabel: String(req.body?.choiceLabel || ''),
      impactScope: typeof req.body?.impactScope === 'string' ? req.body.impactScope : undefined,
      entityType: req.body?.entityType,
      entityId: typeof req.body?.entityId === 'string' ? req.body.entityId : undefined,
      newValueSummary:
        typeof req.body?.newValueSummary === 'string' ? req.body.newValueSummary : undefined,
      reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      expectedVersion:
        typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined,
      idempotencyKey:
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      clientForgeOverride: req.body?.clientForgeOverride,
      bypassCanonLock: req.body?.bypassCanonLock,
    });
    res.status(out.status).json(out);
  });

  router.get('/timeline/compare', (req, res) => {
    const ctx = optionalAuth(req);
    const leftId = typeof req.query.leftId === 'string' ? req.query.leftId : '';
    const rightId = typeof req.query.rightId === 'string' ? req.query.rightId : '';
    const page = req.query.page ? Number(req.query.page) : 1;
    const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 6;
    if (!leftId || !rightId) {
      res.status(400).json({ ok: false, error: 'Thiếu leftId hoặc rightId.' });
      return;
    }
    const out = timelineEngine.compareTimelines(ctx, leftId, rightId, page, pageSize);
    res.status(out.status).json(out);
  });

  router.post('/timeline/archive', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = timelineEngine.archiveOrRestore(ctx, {
      timelineId: String(req.body?.timelineId || ''),
      archive: Boolean(req.body?.archive),
    });
    res.status(out.status).json(out);
  });

  router.post('/timeline/recover', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = timelineEngine.recoverFromSnapshot(ctx, {
      snapshotId: String(req.body?.snapshotId || ''),
    });
    res.status(out.status).json(out);
  });

  // ============================================================================
  // PROMPT 14 — PAST LIVES JOURNAL & REINCARNATION LEGACY ENDPOINTS
  // ============================================================================
  router.get('/past-lives/overview', (req, res) => {
    const ctx = optionalAuth(req);
    const charId =
      typeof req.query.characterId === 'string' ? req.query.characterId : (ctx?.activeCharacterId ?? null);
    res.json({ ok: true, data: pastLivesEngine.getOverview(ctx, charId) });
  });

  router.post('/past-lives/discover', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = pastLivesEngine.discoverCanonLead(ctx, {
      characterId: String(req.body?.characterId || ctx.activeCharacterId || ''),
      timelineId: typeof req.body?.timelineId === 'string' ? req.body.timelineId : undefined,
      idempotencyKey:
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
    });
    res.status(out.status).json(out);
  });

  router.post('/past-lives/reincarnate', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = pastLivesEngine.confirmReincarnation(ctx, {
      previousCharacterId: String(req.body?.previousCharacterId || ctx.activeCharacterId || ''),
      previousCharacterName: String(req.body?.previousCharacterName || ''),
      newCharacterName: String(req.body?.newCharacterName || ''),
      continuityModel: req.body?.continuityModel || 'REINCARNATION',
      triggerType: req.body?.triggerType || 'PLAYER_CONFIRMED_REBIRTH',
      timelineId: String(req.body?.timelineId || 'tl_root_canon_1991'),
      playerConfirmed: Boolean(req.body?.playerConfirmed),
      finalLifeNotes: String(req.body?.finalLifeNotes || ''),
      idempotencyKey:
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      aiBypassAttempt: req.body?.aiBypassAttempt,
    });
    res.status(out.status).json(out);
  });

  router.get('/past-lives/journal', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = pastLivesEngine.queryJournal(ctx, {
      pastLifeId: typeof req.query.pastLifeId === 'string' ? req.query.pastLifeId : 'all',
      eraId: typeof req.query.eraId === 'string' ? req.query.eraId : 'all',
      timelineId: typeof req.query.timelineId === 'string' ? req.query.timelineId : 'all',
      searchQuery: typeof req.query.q === 'string' ? req.query.q : undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 5,
    });
    res.status(out.status).json(out);
  });

  router.post('/past-lives/legacy', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = pastLivesEngine.respondLegacy(ctx, {
      legacyId: String(req.body?.legacyId || ''),
      characterId: String(req.body?.characterId || ctx.activeCharacterId || ''),
      decision:
        req.body?.decision === 'DECLINE_LEGACY' ? 'DECLINE_LEGACY' : 'ACCEPT_INHERITANCE',
      expectedVersion:
        typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined,
    });
    res.status(out.status).json(out);
  });

  router.post('/past-lives/privacy', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = pastLivesEngine.updatePrivacy(ctx, {
      pastLifeId: String(req.body?.pastLifeId || ''),
      privacyScope: req.body?.privacyScope || 'PRIVATE_OWNER',
      expectedVersion:
        typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined,
    });
    res.status(out.status).json(out);
  });

  router.post('/past-lives/backup', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const charId = String(req.body?.characterId || ctx.activeCharacterId || '');
    const out = pastLivesEngine.createAndListBackups(
      ctx,
      charId,
      typeof req.body?.label === 'string' ? req.body.label : undefined
    );
    res.status(out.status).json(out);
  });

  router.get('/past-lives/backup/verify', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const backupId = typeof req.query.backupId === 'string' ? req.query.backupId : '';
    const out = pastLivesEngine.verifyBackup(ctx, backupId);
    res.status(out.status).json(out);
  });

  // ============================================================================
  // PROMPT 15 — HOGWARTS 1991 CHRONICLES & DYNAMIC CANON ENDPOINTS
  // ============================================================================
  router.get('/chronicles/overview', (req, res) => {
    const ctx = optionalAuth(req);
    res.json({ ok: true, data: chroniclesEngine.getOverview(ctx) });
  });

  router.post('/chronicles/save', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = chroniclesEngine.syncSaveSlot(ctx, {
      save: req.body?.save,
      expectedVersion:
        typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined,
    });
    res.status(out.status).json(out);
  });

  router.get('/chronicles/load', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const saveId = typeof req.query.saveId === 'string' ? req.query.saveId : '';
    const out = chroniclesEngine.loadSaveSlot(ctx, saveId);
    res.status(out.status).json(out);
  });

  router.post('/chronicles/diverge', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = chroniclesEngine.divergeCanonEvent(ctx, {
      canonEventId: String(req.body?.canonEventId || ''),
      interventionType: req.body?.interventionType || 'MODIFIED',
      cause: String(req.body?.cause || ''),
      consequence: String(req.body?.consequence || ''),
      divergenceLevel: Number(req.body?.divergenceLevel ?? 3),
      timelineId: typeof req.body?.timelineId === 'string' ? req.body.timelineId : undefined,
      expectedVersion:
        typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined,
      idempotencyKey:
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
    });
    res.status(out.status).json(out);
  });

  router.post('/chronicles/house-points', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const out = chroniclesEngine.awardHousePoints(ctx, {
      houseId: req.body?.houseId,
      delta: Number(req.body?.delta ?? 0),
      reason: String(req.body?.reason || ''),
      awardedBy: String(req.body?.awardedBy || ''),
      validEventId: String(req.body?.validEventId || ''),
      worldTimestamp:
        typeof req.body?.worldTimestamp === 'string' ? req.body.worldTimestamp : undefined,
      idempotencyKey:
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
    });
    res.status(out.status).json(out);
  });

  app.use('/api/mp', router);

  // Server-side optional Gemini Interactions narrative proxy (không bao giờ lộ key ra client)
  const narrativeRateMap = new Map<string, number[]>();
  app.post('/api/chronicles/ai-narrative', express.json({ limit: '16kb' }), async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const nowMs = Date.now();
    const recent = (narrativeRateMap.get(clientIp) ?? []).filter((ts) => nowMs - ts < 60_000);
    if (recent.length >= 15) {
      res.status(429).json({
        ok: false,
        fallbackUsed: true,
        error: 'Quá giới hạn tần suất gọi AI dẫn chuyện, tạm chuyển sang tường thuật cục bộ.',
      });
      return;
    }
    recent.push(nowMs);
    narrativeRateMap.set(clientIp, recent);

    const playerInput = typeof req.body?.playerInput === 'string' ? req.body.playerInput.trim() : '';
    const locationName = typeof req.body?.locationName === 'string' ? req.body.locationName.trim() : 'Hogwarts (1991)';
    const studentName = typeof req.body?.studentName === 'string' ? req.body.studentName.trim() : 'Tân sinh viên';
    const houseId = typeof req.body?.houseId === 'string' ? req.body.houseId.trim() : 'Chưa phân loại';
    const presentNpcs = Array.isArray(req.body?.presentNpcs)
      ? req.body.presentNpcs.filter((x: unknown): x is string => typeof x === 'string').slice(0, 8)
      : [];

    if (!playerInput || playerInput.length > 500) {
      res.status(400).json({ ok: false, error: 'Hành động nhập vào không hợp lệ.' });
      return;
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        ok: false,
        fallbackUsed: true,
        error: 'Máy chủ chưa gắn GEMINI_API_KEY; dùng tường thuật cục bộ.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt = [
        `Bạn là Narrator cho RPG WIZARDING LEGACY năm học 1991–1992 tại ${locationName}.`,
        `Học sinh người chơi: ${studentName} (Nhà: ${houseId || 'Chưa phân loại'}).`,
        `NPC hiện diện tại chỗ: ${presentNpcs.join('; ') || 'Không có ai'}.`,
        `Hành động tự do: "${playerInput}".`,
        `QUY TẮC BẮT BUỘC: Chỉ miêu tả bối cảnh và phản ứng phù hợp của NPC trong 2-3 câu tiếng Việt tự nhiên. TUYỆT ĐỐI KHÔNG viết thay lời nói, suy nghĩ, tình cảm, chọn Nhà hay tha thứ thay cho người chơi. Không bịa điểm Nhà hay phép thuật chưa học.`,
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        store: false,
      });

      const typedInteraction = interaction as {
        output_text?: string;
        outputs?: Array<{ type?: string; text?: string }>;
      };
      const text =
        (typeof typedInteraction.output_text === 'string' && typedInteraction.output_text.trim()) ||
        (typedInteraction.outputs ?? [])
          .map((o) => (typeof o.text === 'string' ? o.text : ''))
          .join('\n')
          .trim();

      if (!text) {
        res.status(502).json({ ok: false, fallbackUsed: true, error: 'Gemini trả về rỗng.' });
        return;
      }
      res.json({ ok: true, data: { text } });
    } catch {
      res.status(502).json({
        ok: false,
        fallbackUsed: true,
        error: 'Không thể nhận phản hồi Gemini từ máy chủ, hệ thống dùng tường thuật cục bộ.',
      });
    }
  });

  return {
    db: database,
    auth,
    engine,
    wss,
    getActiveSocketCount: () => socketsByWs.size,
    shutdown: () => {
      shuttingDown = true;
      clearInterval(heartbeatTimer);
      for (const ws of socketsByWs.keys()) {
        ws.close();
      }
      wss.close();
    },
  };
}
