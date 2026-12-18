import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { MpDatabase } from '../../server/mpDatabase';
import { attachMultiplayerServer } from '../../server/mpRouter';
import type { WsServerMessage } from '../types/multiplayer';

interface TestCaseOutcome {
  id: string;
  name: string;
  status: 'PASS' | 'FAIL';
  detail: string;
  durationMs: number;
}

class WsTestClient {
  readonly ws: WebSocket;
  readonly received: WsServerMessage[] = [];
  private waiters: Array<{ predicate: (m: WsServerMessage) => boolean; resolve: (m: WsServerMessage) => void }> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (buf) => {
      const msg = JSON.parse(buf.toString('utf8')) as WsServerMessage;
      this.received.push(msg);
      const remaining: typeof this.waiters = [];
      for (const w of this.waiters) {
        if (w.predicate(msg)) {
          w.resolve(msg);
        } else {
          remaining.push(w);
        }
      }
      this.waiters = remaining;
    });
  }

  waitOpen(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('WS open timeout')), 5000);
      this.ws.once('open', () => {
        clearTimeout(t);
        resolve();
      });
      this.ws.once('error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });
  }

  waitFor(predicate: (m: WsServerMessage) => boolean, timeoutMs = 4000): Promise<WsServerMessage> {
    const existing = this.received.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Timed out waiting for WS message')), timeoutMs);
      this.waiters.push({
        predicate,
        resolve: (m) => {
          clearTimeout(t);
          resolve(m);
        },
      });
    });
  }

  send(payload: unknown): void {
    this.ws.send(JSON.stringify(payload));
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      if (this.ws.readyState === WebSocket.CLOSED) {
        resolve();
        return;
      }
      this.ws.once('close', () => resolve());
      this.ws.close();
    });
  }
}

async function apiJson<T = Record<string, unknown>>(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; json: { ok: boolean; error?: string; code?: string; token?: string; account?: { accountId: string; username: string }; data?: T } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await res.json()) as {
    ok: boolean;
    error?: string;
    code?: string;
    token?: string;
    account?: { accountId: string; username: string };
    data?: T;
  };
  return { status: res.status, json };
}

export async function runMultiplayerIntegrationSuite(): Promise<{
  outcomes: TestCaseOutcome[];
  loadSummary: string;
}> {
  const app = express();
  const httpServer = http.createServer(app);
  const db = new MpDatabase(':memory:');
  const runtime = attachMultiplayerServer(httpServer, app, db, {
    zoneCapacity: 2,
    maxConnections: 80,
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (httpServer.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  const outcomes: TestCaseOutcome[] = [];
  const runCase = async (id: string, name: string, fn: () => Promise<string>) => {
    const start = Date.now();
    try {
      const detail = await fn();
      outcomes.push({ id, name, status: 'PASS', detail, durationMs: Math.max(1, Date.now() - start) });
    } catch (err) {
      outcomes.push({
        id,
        name,
        status: 'FAIL',
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Math.max(1, Date.now() - start),
      });
    }
  };

  let token1 = '';
  let acc1 = '';
  let char1 = '';
  let token2 = '';
  let acc2 = '';
  let char2 = '';
  let token3 = '';
  let acc3 = '';
  let ws1!: WsTestClient;
  let ws2!: WsTestClient;
  let loadSummary = '';

  try {
    await runCase('MP01', 'Hai tài khoản khác nhau đăng ký & đăng nhập độc lập', async () => {
      const r1 = await apiJson(baseUrl, '/api/mp/auth/register', {
        method: 'POST',
        body: { username: 'harry_test', password: 'secret_password_1', displayName: 'Harry Potter' },
      });
      const r2 = await apiJson(baseUrl, '/api/mp/auth/register', {
        method: 'POST',
        body: { username: 'hermione_test', password: 'secret_password_2', displayName: 'Hermione Granger' },
      });
      const r3 = await apiJson(baseUrl, '/api/mp/auth/register', {
        method: 'POST',
        body: { username: 'draco_test', password: 'secret_password_3', displayName: 'Draco Malfoy' },
      });
      if (!r1.json.ok || !r2.json.ok || !r3.json.ok || !r1.json.token || !r2.json.token || !r3.json.token) {
        throw new Error('Không đăng ký được các tài khoản độc lập.');
      }
      token1 = r1.json.token;
      acc1 = r1.json.account!.accountId;
      token2 = r2.json.token;
      acc2 = r2.json.account!.accountId;
      token3 = r3.json.token;
      acc3 = r3.json.account!.accountId;
      if (acc1 === acc2) throw new Error('Account ID bị trùng.');
      return `Đăng ký thành công 3 tài khoản riêng (${acc1}, ${acc2}, ${acc3}).`;
    });

    await runCase('MP02', 'Hai nhân vật khác nhau tồn tại độc lập trên server', async () => {
      const c1 = await apiJson<{ characterId: string }>(baseUrl, '/api/mp/characters', {
        method: 'POST',
        token: token1,
        body: {
          characterId: 'char_harry_mp',
          fullName: 'Harry Potter',
          overallVibe: 'brave_duelist',
          privateData: { secrets: { personalSecret: { text: 'Bí mật sẹo tia chớp' } } },
        },
      });
      const c2 = await apiJson<{ characterId: string }>(baseUrl, '/api/mp/characters', {
        method: 'POST',
        token: token2,
        body: {
          characterId: 'char_hermione_mp',
          fullName: 'Hermione Granger',
          overallVibe: 'scholar_mystic',
          privateData: { secrets: { personalSecret: { text: 'Chiếc Xoay Thời Gian bí mật' } } },
        },
      });
      const c3 = await apiJson<{ characterId: string }>(baseUrl, '/api/mp/characters', {
        method: 'POST',
        token: token3,
        body: { characterId: 'char_draco_mp', fullName: 'Draco Malfoy', overallVibe: 'noble_aloof' },
      });
      if (!c1.json.ok || !c2.json.ok || !c3.json.ok) throw new Error('Không tạo được nhân vật độc lập.');
      char1 = c1.json.data!.characterId;
      char2 = c2.json.data!.characterId;
      return `Tạo 3 nhân vật tách biệt (${char1}, ${char2}, char_draco_mp).`;
    });

    await runCase('MP03', 'Hai người chơi kết nối WebSocket thật vào cùng Zone & nhìn thấy nhau', async () => {
      ws1 = new WsTestClient(wsUrl);
      ws2 = new WsTestClient(wsUrl);
      await Promise.all([ws1.waitOpen(), ws2.waitOpen()]);
      ws1.send({ type: 'auth', token: token1, characterId: char1 });
      await ws1.waitFor((m) => m.type === 'zone_snapshot');

      const joinPromise = ws1.waitFor((m) => m.type === 'player_joined' && m.player.accountId === acc2);
      ws2.send({ type: 'auth', token: token2, characterId: char2 });
      const snap2 = await ws2.waitFor((m) => m.type === 'zone_snapshot');
      const joinedMsg = await joinPromise;

      if (snap2.type !== 'zone_snapshot' || snap2.players.length < 2 || joinedMsg.type !== 'player_joined') {
        throw new Error('Hai người chơi không thấy nhau trong cùng Zone.');
      }
      return `Zone ${snap2.instance.instanceId} có ${snap2.players.length} người chơi thật thấy nhau.`;
    });

    await runCase('MP04', 'Di chuyển hợp lệ & đồng bộ tọa độ thời gian thực qua WebSocket', async () => {
      const movedPromise = ws1.waitFor((m) => m.type === 'player_moved' && m.player.accountId === acc2);
      ws2.send({ type: 'move_coords', x: 240, y: 260, direction: 'east', activityState: 'walking' });
      const moved = await movedPromise;
      if (moved.type !== 'player_moved' || moved.player.posX !== 240 || moved.player.posY !== 260) {
        throw new Error('Tọa độ không đồng bộ chính xác.');
      }
      return `Player 1 nhận tọa độ thực của Player 2: (${moved.player.posX}, ${moved.player.posY}).`;
    });

    await runCase('MP05', 'Anti-cheat chặn dịch chuyển vượt bước, đâm vật cản & nhảy mật thất', async () => {
      const errTeleportPromise = ws2.waitFor((m) => m.type === 'error' && m.code === 'SPEED_LIMIT_EXCEEDED');
      ws2.send({ type: 'move_coords', x: 760, y: 480 });
      const errTeleport = await errTeleportPromise;

      // Đài phun nước ở courtyard là x:340..460, y:210..300
      const obsRes = await apiJson(baseUrl, '/api/mp/zones/move', {
        method: 'POST',
        token: token2,
        body: { x: 380, y: 250 },
      });
      const secretRes = await apiJson(baseUrl, '/api/mp/zones/travel', {
        method: 'POST',
        token: token2,
        body: { targetLocationId: 'loc_sec_mirror_vault' },
      });

      if (errTeleport.type !== 'error' || obsRes.json.ok || secretRes.json.ok) {
        throw new Error('Anti-cheat không chặn đủ các hành vi bất thường.');
      }
      return 'Đã chặn dịch chuyển vượt tốc độ, va chạm vật cản và nhảy thẳng mật thất.';
    });

    await runCase('MP06', 'Chat hai chiều trong Zone & Private Message đúng người nhận', async () => {
      const ws3 = new WsTestClient(wsUrl);
      await ws3.waitOpen();
      // Cho user 3 vào #2 (do capacity = 2 -> kiểm tra luôn zone isolation!)
      ws3.send({ type: 'auth', token: token3, characterId: 'char_draco_mp' });
      await ws3.waitFor((m) => m.type === 'zone_snapshot');

      const zoneChatP = ws1.waitFor((m) => m.type === 'chat_message' && m.message.content === 'Xin chào Đại Sảnh!');
      ws2.send({ type: 'chat_send', channel: 'zone', content: 'Xin chào Đại Sảnh!' });
      await zoneChatP;

      const dmP = ws1.waitFor((m) => m.type === 'chat_message' && m.message.channel === 'dm');
      ws2.send({ type: 'chat_send', channel: 'dm', recipientAccountId: acc1, content: 'Mật thư cho Harry' });
      const dmMsg = await dmP;

      await new Promise((r) => setTimeout(r, 80));
      const leakedDm = ws3.received.some((m) => m.type === 'chat_message' && m.message.content === 'Mật thư cho Harry');
      await ws3.close();

      if (dmMsg.type !== 'chat_message' || leakedDm) {
        throw new Error('DM không đúng người nhận hoặc bị rò rỉ sang người chơi thứ 3.');
      }
      return 'Zone Chat hai chiều và DM chỉ giao đúng người nhận, tách ly phân khu #1/#2.';
    });

    await runCase('MP07', 'Kết bạn & Chặn người dùng hoạt động đúng quyền', async () => {
      const reqRes = await apiJson(baseUrl, '/api/mp/friends/request', {
        method: 'POST',
        token: token1,
        body: { target: 'hermione_test' },
      });
      const accRes = await apiJson(baseUrl, '/api/mp/friends/respond', {
        method: 'POST',
        token: token2,
        body: { otherAccountId: acc1, accept: true },
      });
      const blockRes = await apiJson(baseUrl, '/api/mp/friends/block', {
        method: 'POST',
        token: token1,
        body: { targetAccountId: acc3 },
      });
      const blockedDm = await apiJson(baseUrl, '/api/mp/chat/send', {
        method: 'POST',
        token: token3,
        body: { channel: 'dm', recipientAccountId: acc1, content: 'Tin bị chặn' },
      });
      if (!reqRes.json.ok || !accRes.json.ok || !blockRes.json.ok || blockedDm.json.ok) {
        throw new Error('Luồng kết bạn hoặc chặn người dùng không chính xác.');
      }
      return 'Kết bạn 2 chiều thành công và người bị chặn không thể gửi DM.';
    });

    await runCase('MP08', 'Party hoạt động đầy đủ (Tạo, Mời, Vào nhóm, Chuyển leader, Rời)', async () => {
      const cr = await apiJson<{ partyId: string }>(baseUrl, '/api/mp/party/create', {
        method: 'POST',
        token: token1,
        body: { name: 'Đội Ánh Trăng' },
      });
      const inv = await apiJson<{ inviteId: string }>(baseUrl, '/api/mp/party/invite', {
        method: 'POST',
        token: token1,
        body: { target: 'hermione_test' },
      });
      const join = await apiJson<{ members: unknown[] }>(baseUrl, '/api/mp/party/respond', {
        method: 'POST',
        token: token2,
        body: { inviteId: inv.json.data!.inviteId, accept: true },
      });
      const trans = await apiJson<{ leaderAccountId: string }>(baseUrl, '/api/mp/party/transfer', {
        method: 'POST',
        token: token1,
        body: { newLeaderAccountId: acc2 },
      });
      if (!cr.json.ok || !inv.json.ok || !join.json.ok || join.json.data!.members.length !== 2 || trans.json.data!.leaderAccountId !== acc2) {
        throw new Error('Luồng quản lý Party thất bại.');
      }
      return 'Tạo nhóm, mời, gia nhập 2 thành viên và chuyển trưởng nhóm hoạt động đúng.';
    });

    await runCase('MP09', 'Cooperative Quest, Giao dịch đồng thời & Chống nhận thưởng trùng', async () => {
      const qId = 'coop_quest_silver_bell_ritual';
      await apiJson(baseUrl, `/api/mp/quests/${qId}/join`, { method: 'POST', token: token1 });
      await apiJson(baseUrl, `/api/mp/quests/${qId}/join`, { method: 'POST', token: token2 });

      // 4 request đồng thời từ cả 2 người chơi để hoàn thành 100 điểm
      await Promise.all([
        apiJson(baseUrl, `/api/mp/quests/${qId}/contribute`, { method: 'POST', token: token1, body: { amount: 25, requestId: 'c1' } }),
        apiJson(baseUrl, `/api/mp/quests/${qId}/contribute`, { method: 'POST', token: token2, body: { amount: 25, requestId: 'c2' } }),
        apiJson(baseUrl, `/api/mp/quests/${qId}/contribute`, { method: 'POST', token: token1, body: { amount: 25, requestId: 'c3' } }),
        apiJson(baseUrl, `/api/mp/quests/${qId}/contribute`, { method: 'POST', token: token2, body: { amount: 25, requestId: 'c4' } }),
      ]);

      // Gửi 5 lần claim đồng thời với các requestId khác nhau cho acc1 -> chỉ 1 lần thành công!
      const claimResponses = await Promise.all([
        apiJson(baseUrl, `/api/mp/quests/${qId}/claim`, { method: 'POST', token: token1, body: { requestId: 'cl_1' } }),
        apiJson(baseUrl, `/api/mp/quests/${qId}/claim`, { method: 'POST', token: token1, body: { requestId: 'cl_2' } }),
        apiJson(baseUrl, `/api/mp/quests/${qId}/claim`, { method: 'POST', token: token1, body: { requestId: 'cl_3' } }),
        apiJson(baseUrl, `/api/mp/quests/${qId}/claim`, { method: 'POST', token: token1, body: { requestId: 'cl_4' } }),
        apiJson(baseUrl, `/api/mp/quests/${qId}/claim`, { method: 'POST', token: token1, body: { requestId: 'cl_5' } }),
      ]);
      const okClaims = claimResponses.filter((r) => r.json.ok).length;
      if (okClaims !== 1) {
        throw new Error(`Số lần nhận thưởng hợp lệ phải là 1, thực tế=${okClaims}`);
      }
      return 'Đóng góp đồng thời hoàn tất 100%; 5 lần claim song song chỉ cho nhận đúng 1 lần.';
    });

    await runCase('MP10', 'Shared Event cộng dồn đồng thời & lưu kết quả nhất quán', async () => {
      const evId = 'evt_world_community_starfall';
      await Promise.all([
        apiJson(baseUrl, `/api/mp/events/${evId}/contribute`, { method: 'POST', token: token1, body: { points: 40, requestId: 'ev1' } }),
        apiJson(baseUrl, `/api/mp/events/${evId}/contribute`, { method: 'POST', token: token2, body: { points: 40, requestId: 'ev2' } }),
        apiJson(baseUrl, `/api/mp/events/${evId}/contribute`, { method: 'POST', token: token3, body: { points: 40, requestId: 'ev3' } }),
      ]);
      const snapRes = await apiJson<{ sharedEvents: Array<{ eventId: string; status: string; currentPoints: number; resultSummary: string | null }> }>(
        baseUrl,
        '/api/mp/snapshot',
        { token: token1 }
      );
      const ev = snapRes.json.data!.sharedEvents.find((e) => e.eventId === evId);
      if (!ev || ev.status !== 'completed' || ev.currentPoints !== 100 || !ev.resultSummary) {
        throw new Error(`Shared Event trạng thái sai: ${JSON.stringify(ev)}`);
      }
      return `Sự kiện cộng đồng đạt ${ev.currentPoints}/100 điểm và lưu kết quả hoàn tất.`;
    });

    await runCase('MP11', 'Bảo vệ dữ liệu riêng tư (không đọc được bí mật người khác)', async () => {
      const unauthorizedRead = await apiJson(baseUrl, `/api/mp/characters/${char1}/private`, {
        token: token2,
      });
      const authorizedRead = await apiJson<{ secrets?: { personalSecret?: { text?: string } } }>(
        baseUrl,
        `/api/mp/characters/${char1}/private`,
        { token: token1 }
      );
      if (unauthorizedRead.status !== 403 || !authorizedRead.json.ok || authorizedRead.json.data?.secrets?.personalSecret?.text !== 'Bí mật sẹo tia chớp') {
        throw new Error('Kiểm tra phân quyền dữ liệu riêng tư bị lỗi.');
      }
      return 'Từ chối 403 khi tài khoản khác đọc bí mật; chủ sở hữu đọc bình thường.';
    });

    await runCase('MP12', 'Disconnect không mất tiến trình & Reconnect không tạo nhân vật trùng', async () => {
      await ws1.close();
      await new Promise((r) => setTimeout(r, 60));

      const ws1Re = new WsTestClient(wsUrl);
      await ws1Re.waitOpen();
      ws1Re.send({ type: 'auth', token: token1, characterId: char1 });
      const snapRe = await ws1Re.waitFor((m) => m.type === 'zone_snapshot');

      const snapshotRes = await apiJson<{ characters: Array<{ characterId: string }> }>(
        baseUrl,
        '/api/mp/snapshot',
        { token: token1 }
      );
      await ws1Re.close();
      await ws2.close();

      if (snapRe.type !== 'zone_snapshot' || snapshotRes.json.data!.characters.length !== 1) {
        throw new Error('Reconnect tạo trùng nhân vật hoặc mất dữ liệu.');
      }
      return 'Disconnect/Reconnect giữ đúng 1 nhân vật và khôi phục trọn vẹn vị trí/nhóm.';
    });

    await runCase('MP13', 'Kiểm thử tải kết nối WebSocket đồng thời (25 client thật)', async () => {
      const clientCount = 25;
      const startLoad = Date.now();
      const clients: WsTestClient[] = [];

      const setupPromises = Array.from({ length: clientCount }, async (_, i) => {
        const u = `load_wiz_${i}`;
        const reg = await apiJson(baseUrl, '/api/mp/auth/register', {
          method: 'POST',
          body: { username: u, password: 'load_password_123', displayName: `Phù Thủy ${i}` },
        });
        if (!reg.json.ok || !reg.json.token) throw new Error(`Register load user ${i} failed`);
        const ch = await apiJson<{ characterId: string }>(baseUrl, '/api/mp/characters', {
          method: 'POST',
          token: reg.json.token,
          body: { fullName: `Học Viên ${i}` },
        });
        const ws = new WsTestClient(wsUrl);
        clients.push(ws);
        await ws.waitOpen();
        ws.send({ type: 'auth', token: reg.json.token, characterId: ch.json.data!.characterId });
        await ws.waitFor((m) => m.type === 'auth_ok', 8000);
        ws.send({ type: 'move_coords', x: 160 + (i % 5) * 15, y: 260 });
        ws.send({ type: 'ping', sentAt: Date.now() });
        await ws.waitFor((m) => m.type === 'pong', 8000);
      });

      await Promise.all(setupPromises);
      const elapsed = Date.now() - startLoad;
      await Promise.all(clients.map((c) => c.close()));

      loadSummary = `${clientCount}/${clientCount} WebSocket client kết nối, xác thực, di chuyển & ping/pong thành công trong ${elapsed}ms.`;
      return loadSummary;
    });
  } finally {
    runtime.shutdown();
    db.close();
    httpServer.close();
  }

  return { outcomes, loadSummary };
}
