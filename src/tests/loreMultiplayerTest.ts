import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { MpDatabase } from '../../server/mpDatabase';
import { attachMultiplayerServer } from '../../server/mpRouter';
import type { WsServerMessage } from '../types/multiplayer';
import type {
  HistoricalEra,
  LoreGraphSubgraph,
  PaginatedResult,
  PublicHistoricalEventView,
  PublicLoreEntryView,
} from '../types/lore';

interface CaseResult {
  id: string;
  name: string;
  status: 'PASS' | 'FAIL';
  detail: string;
  durationMs: number;
}

class WsLoreClient {
  readonly ws: WebSocket;
  readonly received: WsServerMessage[] = [];
  private waiters: Array<{
    predicate: (m: WsServerMessage) => boolean;
    resolve: (m: WsServerMessage) => void;
  }> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (buf) => {
      const msg = JSON.parse(buf.toString('utf8')) as WsServerMessage;
      this.received.push(msg);
      const pending: typeof this.waiters = [];
      for (const w of this.waiters) {
        if (w.predicate(msg)) {
          w.resolve(msg);
        } else {
          pending.push(w);
        }
      }
      this.waiters = pending;
    });
  }

  waitOpen(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('WS open timeout')), 4000);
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
    const hit = this.received.find(predicate);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('WS waitFor timeout')), timeoutMs);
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

async function api<T = Record<string, unknown>>(
  baseUrl: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; json: { ok: boolean; error?: string; token?: string; account?: { accountId: string }; data?: T } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const json = (await res.json()) as {
    ok: boolean;
    error?: string;
    token?: string;
    account?: { accountId: string };
    data?: T;
  };
  return { status: res.status, json };
}

export async function runLoreMultiplayerSuite(): Promise<CaseResult[]> {
  const app = express();
  const httpServer = http.createServer(app);
  const db = new MpDatabase(':memory:');
  const runtime = attachMultiplayerServer(httpServer, app, db, {
    zoneCapacity: 10,
    maxConnections: 40,
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

  const outcomes: CaseResult[] = [];
  const check = async (id: string, name: string, fn: () => Promise<string>) => {
    const start = Date.now();
    try {
      const detail = await fn();
      outcomes.push({ id, name, status: 'PASS', detail, durationMs: Date.now() - start });
    } catch (err) {
      outcomes.push({
        id,
        name,
        status: 'FAIL',
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - start,
      });
    }
  };

  let tokenA = '';
  let charA = '';
  let tokenB = '';
  let charB = '';
  const socketsToClose: WsLoreClient[] = [];

  try {
    await check('MLP01', 'Schema SQLite v3 & Seed dữ liệu Harry Potter + Wizarding Legacy', async () => {
      const health = await api<{ schemaVersion: number }>(baseUrl, '/api/mp/health');
      if (!health.json.ok || (health.json.data?.schemaVersion ?? 0) < 3) {
        throw new Error(`Schema version phải >= 3, nhận ${health.json.data?.schemaVersion}`);
      }
      const eras = await api<HistoricalEra[]>(baseUrl, '/api/mp/lore/eras');
      if (!eras.json.ok || (eras.json.data?.length ?? 0) < 4) {
        throw new Error(`Thiếu dữ liệu lore_eras (${eras.json.data?.length})`);
      }
      return `Schema v${health.json.data?.schemaVersion}, nạp ${eras.json.data?.length} kỷ nguyên chuẩn.`;
    });

    await check('MLP02', 'Đăng ký 2 tài khoản & nhân vật thực để kiểm thử Lore Online', async () => {
      const regA = await api(baseUrl, '/api/mp/auth/register', {
        method: 'POST',
        body: { username: 'lore_wizard_a', displayName: 'Minh Thư', password: 'password123' },
      });
      if (!regA.json.ok || !regA.json.token) throw new Error('Đăng ký A thất bại');
      tokenA = regA.json.token;

      const cA = await api<{ characterId: string }>(baseUrl, '/api/mp/characters', {
        method: 'POST',
        token: tokenA,
        body: { fullName: 'Minh Thư', houseId: 'gryffindor', originRegion: 'loc_acad_courtyard' },
      });
      if (!cA.json.ok || !cA.json.data) throw new Error('Tạo nhân vật A thất bại');
      charA = cA.json.data.characterId;

      const regB = await api(baseUrl, '/api/mp/auth/register', {
        method: 'POST',
        body: { username: 'lore_wizard_b', displayName: 'Tuấn Kiệt', password: 'password123' },
      });
      if (!regB.json.ok || !regB.json.token) throw new Error('Đăng ký B thất bại');
      tokenB = regB.json.token;

      const cB = await api<{ characterId: string }>(baseUrl, '/api/mp/characters', {
        method: 'POST',
        token: tokenB,
        body: { fullName: 'Tuấn Kiệt', houseId: 'ravenclaw', originRegion: 'loc_acad_library' },
      });
      if (!cB.json.ok || !cB.json.data) throw new Error('Tạo nhân vật B thất bại');
      charB = cB.json.data.characterId;

      return `Tạo thành công ${charA} & ${charB}.`;
    });

    await check('MLP03', 'Ẩn bí mật tuyệt đối trên API công khai & phân trang SQLite', async () => {
      const detailAnon = await api<PublicLoreEntryView>(
        baseUrl,
        '/api/mp/lore/entries/lore_loc_sealed_archive'
      );
      if (!detailAnon.json.ok || !detailAnon.json.data) throw new Error('Lỗi API chi tiết');
      if (detailAnon.json.data.secretUnlocked || detailAnon.json.data.secretContent !== null) {
        throw new Error('LỖI BẢO MẬT API: Secret bị lộ cho người dùng ẩn danh!');
      }

      const eventsPage = await api<PaginatedResult<PublicHistoricalEventView>>(
        baseUrl,
        '/api/mp/lore/events?page=1&pageSize=4'
      );
      if (!eventsPage.json.ok || !eventsPage.json.data || eventsPage.json.data.items.length > 4) {
        throw new Error('Phân trang sự kiện trên server không đúng');
      }

      const graph = await api<LoreGraphSubgraph>(
        baseUrl,
        '/api/mp/lore/graph/lore_loc_academy_moonshadow?maxDepth=2&maxNodes=12'
      );
      if (!graph.json.ok || !graph.json.data || graph.json.data.nodes.length === 0) {
        throw new Error('Truy vấn đồ thị con trên server thất bại');
      }
      return `Secret ẩn chuẩn xác; phân trang ${eventsPage.json.data.items.length}/${eventsPage.json.data.totalItems}; đồ thị ${graph.json.data.nodes.length} nút.`;
    });

    await check('MLP04', 'RBAC máy chủ chặn player sửa nhánh shared_multiplayer trái phép (403)', async () => {
      const forbidden = await api(baseUrl, '/api/mp/lore/revisions', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          branchKind: 'shared_multiplayer',
          targetType: 'event',
          targetId: 'hevt_founders_charter',
          cause: 'Cố tình ghi đè',
          newOutcomeOrBody: 'Giả mạo lịch sử chung',
          impactScope: 'shared_world',
          directConsequence: 'Trái phép',
          longTermConsequence: 'Trái phép',
        },
      });
      if (forbidden.status !== 403) {
        throw new Error(`Kỳ vọng HTTP 403, nhận ${forbidden.status}`);
      }

      const allowed = await api(baseUrl, '/api/mp/lore/revisions', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          branchKind: 'personal',
          targetType: 'event',
          targetId: 'hevt_founders_charter',
          cause: 'Ghi chú cá nhân',
          newOutcomeOrBody: 'Minh Thư ghi nhận thêm góc nhìn nghiên cứu riêng.',
          impactScope: 'personal',
          directConsequence: 'Mở rộng sổ tay cá nhân',
          longTermConsequence: 'Giữ nguyên nguyên bản gốc',
        },
      });
      if (!allowed.json.ok) {
        throw new Error(`Ghi nhánh personal hợp lệ thất bại: ${allowed.json.error}`);
      }
      return 'HTTP 403 chặn ghi lậu thế giới chung; nhánh personal ghi thành công.';
    });

    await check('MLP05', 'Đồng bộ khám phá đa người chơi + phát sóng WebSocket thực tế + idempotency', async () => {
      const wsA = new WsLoreClient(wsUrl);
      const wsB = new WsLoreClient(wsUrl);
      socketsToClose.push(wsA, wsB);
      await Promise.all([wsA.waitOpen(), wsB.waitOpen()]);
      wsA.send({ type: 'auth', token: tokenA, characterId: charA });
      wsB.send({ type: 'auth', token: tokenB, characterId: charB });
      await Promise.all([
        wsA.waitFor((m) => m.type === 'auth_ok'),
        wsB.waitFor((m) => m.type === 'auth_ok'),
      ]);

      const disc = await api(baseUrl, '/api/mp/lore/discover', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          entityId: 'lore_art_mirror_of_echoes',
          method: 'complete_investigation',
          sourceId: 'Cuộc điều tra Hầm Gương',
          shareWithWorld: true,
          idempotencyKey: 'mlp_disc_01',
        },
      });
      if (!disc.json.ok) throw new Error(disc.json.error ?? 'Lỗi discover server');

      const wsNotice = await wsB.waitFor(
        (m) => m.type === 'lore_updated' && m.entityId === 'lore_art_mirror_of_echoes'
      );
      if (wsNotice.type !== 'lore_updated') {
        throw new Error('Client B không nhận được broadcast lore_updated qua WebSocket');
      }

      // Gọi lặp với cùng idempotencyKey không được lỗi hay tạo trùng
      const dupDisc = await api(baseUrl, '/api/mp/lore/discover', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          entityId: 'lore_art_mirror_of_echoes',
          method: 'complete_investigation',
          sourceId: 'Cuộc điều tra Hầm Gương',
          shareWithWorld: true,
          idempotencyKey: 'mlp_disc_01',
        },
      });
      if (!dupDisc.json.ok) throw new Error('Idempotency key lặp lại bị lỗi');

      // Kiểm tra cô lập bí mật của Char A với Char B
      const detailA = await api<PublicLoreEntryView>(
        baseUrl,
        `/api/mp/lore/entries/lore_art_mirror_of_echoes?characterId=${encodeURIComponent(charA)}`,
        { token: tokenA }
      );
      const detailB = await api<PublicLoreEntryView>(
        baseUrl,
        `/api/mp/lore/entries/lore_art_mirror_of_echoes?characterId=${encodeURIComponent(charB)}`,
        { token: tokenB }
      );
      if (!detailA.json.data?.secretUnlocked || detailB.json.data?.secretUnlocked) {
        throw new Error('Cô lập khám phá cá nhân giữa Char A và Char B trên server bị sai!');
      }

      const backup = await api<{ entryCount: number; checksum: string }>(
        baseUrl,
        '/api/mp/lore/backup',
        { token: tokenA }
      );
      if (!backup.json.ok || (backup.json.data?.entryCount ?? 0) < 15 || !backup.json.data?.checksum) {
        throw new Error('Endpoint backup không trả về thống kê hợp lệ');
      }
      return `WebSocket phát sóng lore_updated tới B, chống trùng idempotency và cô lập bí mật A/B chuẩn.`;
    });
  } finally {
    for (const sock of socketsToClose) {
      if (sock.ws.readyState === WebSocket.OPEN) {
        sock.ws.close();
      }
    }
    runtime.shutdown();
    db.close();
    httpServer.closeAllConnections?.();
    httpServer.close();
  }

  return outcomes;
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('loreMultiplayerTest');

if (isDirectEntry) {
  runLoreMultiplayerSuite()
    .then((outcomes) => {
      let failed = 0;
      for (const item of outcomes) {
        console.log(`[${item.status}] ${item.id} (${item.durationMs}ms): ${item.name} -> ${item.detail}`);
        if (item.status === 'FAIL') failed += 1;
      }
      console.log(`\nTổng kết Lore Multiplayer Test: ${outcomes.length - failed}/${outcomes.length} ĐẠT`);
      process.exit(failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Lỗi nghiêm trọng Lore Multiplayer Test:', err);
      process.exit(1);
    });
}
