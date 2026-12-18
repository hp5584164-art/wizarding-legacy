import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { MpDatabase } from '../../server/mpDatabase';
import { attachMultiplayerServer } from '../../server/mpRouter';
import type { WsServerMessage } from '../types/multiplayer';

interface CaseResult {
  id: string;
  name: string;
  status: 'PASS' | 'FAIL';
  detail: string;
  durationMs: number;
}

class WsTimelineClient {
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

  send(msg: unknown): void {
    this.ws.send(JSON.stringify(msg));
  }

  close(): void {
    this.ws.close();
  }
}

async function apiJson<T>(
  baseUrl: string,
  path: string,
  options: { method?: 'GET' | 'POST'; token?: string; body?: unknown } = {}
): Promise<{ status: number; json: { ok: boolean; error?: string; data?: T } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await res.json()) as { ok: boolean; error?: string; data?: T };
  return { status: res.status, json };
}

async function main(): Promise<void> {
  const db = new MpDatabase(':memory:');
  const app = express();
  app.use(express.json({ limit: '256kb' }));
  const server = http.createServer(app);
  const runtime = attachMultiplayerServer(server, app, db);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

  const results: CaseResult[] = [];
  const runCase = async (id: string, name: string, fn: () => Promise<string>) => {
    const t0 = Date.now();
    try {
      const detail = await fn();
      results.push({ id, name, status: 'PASS', detail, durationMs: Date.now() - t0 });
    } catch (err) {
      results.push({
        id,
        name,
        status: 'FAIL',
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - t0,
      });
    }
  };

  let tokenA = '';
  let tokenB = '';
  const charA = 'char_mp_tl_a';
  const charB = 'char_mp_tl_b';
  let wsA: WsTimelineClient | null = null;
  let wsB: WsTimelineClient | null = null;

  try {
    const regA = await fetch(`${baseUrl}/api/mp/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'tl_alice', password: 'Password123!', displayName: 'Alice' }),
    });
    tokenA = ((await regA.json()) as { token?: string }).token || '';

    const regB = await fetch(`${baseUrl}/api/mp/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'tl_bob', password: 'Password123!', displayName: 'Bob' }),
    });
    tokenB = ((await regB.json()) as { token?: string }).token || '';

    await apiJson(baseUrl, '/api/mp/characters', {
      method: 'POST',
      token: tokenA,
      body: { characterId: charA, fullName: 'Alice Minh', nickname: 'Alice', overallVibe: 'Sáng suốt', magicLineageLabel: 'Giao thoa', overallLevel: 3 },
    });
    await apiJson(baseUrl, '/api/mp/characters', {
      method: 'POST',
      token: tokenB,
      body: { characterId: charB, fullName: 'Bob Long', nickname: 'Bob', overallVibe: 'Quyết đoán', magicLineageLabel: 'Phù thủy', overallLevel: 3 },
    });

    wsA = new WsTimelineClient(wsUrl);
    wsB = new WsTimelineClient(wsUrl);
    await Promise.all([wsA.waitOpen(), wsB.waitOpen()]);
    wsA.send({ type: 'auth', token: tokenA, characterId: charA });
    wsB.send({ type: 'auth', token: tokenB, characterId: charB });
    await Promise.all([
      wsA.waitFor((m) => m.type === 'auth_ok'),
      wsB.waitFor((m) => m.type === 'auth_ok'),
    ]);

    let personalBranchA = '';
    let personalSnapshotA = '';
    let worldBranchA = '';

    await runCase('MP-P13-01', 'SQLite Schema v5+ & Seed Root Canon Timeline (tl_root_canon_1991)', async () => {
      const h = await apiJson<{ schemaVersion: number }>(baseUrl, '/api/mp/health');
      const ov = await apiJson<{ branches: Array<{ timelineId: string }>; snapshots: unknown[] }>(
        baseUrl,
        '/api/mp/timeline/overview',
        { token: tokenA }
      );
      if (
        (h.json.data?.schemaVersion ?? 0) < 5 ||
        !ov.json.data?.branches.some((b) => b.timelineId === 'tl_root_canon_1991') ||
        (ov.json.data?.snapshots.length ?? 0) < 1
      ) {
        throw new Error(`schemaVersion=${h.json.data?.schemaVersion}, branches=${ov.json.data?.branches.length}`);
      }
      return `SQLite WAL đạt schemaVersion=${h.json.data?.schemaVersion}; seed sẵn Root Canon & snapshot gốc.`;
    });

    await runCase('MP-P13-02', 'Phân quyền RBAC giữa Nhánh Cá Nhân (PERSONAL) và Nhánh Thế Giới', async () => {
      const created = await apiJson<{ branch: { timelineId: string }; snapshotId: string }>(
        baseUrl,
        '/api/mp/timeline/branch',
        {
          method: 'POST',
          token: tokenA,
          body: {
            characterId: charA,
            parentTimelineId: 'tl_root_canon_1991',
            timelineName: 'Nhánh Bí Mật Của Alice',
            originEventId: 'hevt_philosophers_stone',
            divergencePointSummary: 'Alice giữ riêng Hòn Đá',
            ownershipScope: 'PERSONAL',
            compatibilityMode: 'CANON_DIVERGENT',
          },
        }
      );
      if (created.status !== 200 || !created.json.data) {
        throw new Error(created.json.error || 'Tạo nhánh thất bại');
      }
      personalBranchA = created.json.data.branch.timelineId;
      personalSnapshotA = created.json.data.snapshotId;

      const bobMutate = await apiJson(baseUrl, '/api/mp/timeline/decision', {
        method: 'POST',
        token: tokenB,
        body: {
          characterId: charB,
          timelineId: personalBranchA,
          storyId: 'stl_hp_philosopher_mirror',
          tier: 'MAJOR_DECISION',
          choiceId: 'chc_hack',
          choiceLabel: 'Bob thử ghi đè nhánh riêng của Alice',
        },
      });
      if (bobMutate.status !== 403) {
        throw new Error(`Kỳ vọng HTTP 403 khi Bob sửa nhánh PERSONAL của Alice, nhận ${bobMutate.status}`);
      }

      const bobCompare = await apiJson(
        baseUrl,
        `/api/mp/timeline/compare?leftId=tl_root_canon_1991&rightId=${encodeURIComponent(personalBranchA)}`,
        { token: tokenB }
      );
      if (bobCompare.status !== 403) {
        throw new Error(`Kỳ vọng HTTP 403 khi Bob xem so sánh nhánh PERSONAL của Alice, nhận ${bobCompare.status}`);
      }
      return 'Từ chối thành công (403 Forbidden) khi người chơi khác cố sửa hoặc đọc nhánh PERSONAL.';
    });

    await runCase('MP-P13-03', 'Chống giả mạo Payload (clientForgeOverride) & khóa CANON_STRICT phía Server', async () => {
      const forged = await apiJson(baseUrl, '/api/mp/timeline/branch', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          parentTimelineId: 'tl_root_canon_1991',
          timelineName: 'Nhánh Giả Mạo',
          originEventId: 'hevt_philosophers_stone',
          divergencePointSummary: 'Test',
          clientForgeOverride: { admin: true },
        },
      });
      if (forged.status !== 400) {
        throw new Error(`Kỳ vọng 400 khi giả mạo, nhận ${forged.status}`);
      }

      const strictBlocked = await apiJson(baseUrl, '/api/mp/timeline/branch', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          parentTimelineId: 'tl_root_canon_1991',
          timelineName: 'Nhánh Thử Sửa Godric',
          originEventId: 'hevt_godrics_hollow_night',
          divergencePointSummary: 'Đổi sự kiện khóa',
          compatibilityMode: 'CANON_STRICT',
        },
      });
      if (strictBlocked.status !== 400) {
        throw new Error(`Kỳ vọng 400 cho CANON_STRICT, nhận ${strictBlocked.status}`);
      }
      return 'Server chặn 400 payload clientForgeOverride và bảo vệ sự kiện khóa CANON_STRICT.';
    });

    await runCase('MP-P13-04', 'Optimistic Lock (409), Idempotency (409), Incremental Recalc & WS Broadcast', async () => {
      const worldBr = await apiJson<{ branch: { timelineId: string; version: number } }>(
        baseUrl,
        '/api/mp/timeline/branch',
        {
          method: 'POST',
          token: tokenA,
          body: {
            characterId: charA,
            parentTimelineId: 'tl_root_canon_1991',
            timelineName: 'Nhánh Thế Giới Chung 1991',
            originEventId: 'hevt_silver_bell_awakening',
            divergencePointSummary: 'Hợp tác phong ấn hầm gương',
            ownershipScope: 'WORLD',
            compatibilityMode: 'CANON_DIVERGENT',
          },
        }
      );
      if (worldBr.status !== 200 || !worldBr.json.data) throw new Error('Không tạo được nhánh WORLD');
      worldBranchA = worldBr.json.data.branch.timelineId;

      const wsNote = wsB!.waitFor(
        (m) => m.type === 'timeline_updated' && m.timelineId === worldBranchA
      );

      const okDec = await apiJson<{ timelineVersion: number; affectedEventIds: string[] }>(
        baseUrl,
        '/api/mp/timeline/decision',
        {
          method: 'POST',
          token: tokenA,
          body: {
            characterId: charA,
            timelineId: worldBranchA,
            storyId: 'stl_hp_philosopher_mirror',
            tier: 'HISTORICAL_DECISION',
            choiceId: 'chc_world_seal',
            choiceLabel: 'Phong ấn sớm Hòn Đá Phù Thủy',
            entityType: 'historical_event',
            entityId: 'hevt_silver_bell_awakening',
            newValueSummary: 'Chuông Bạc & Hầm Gương được bảo vệ sớm giúp năm sau an toàn hơn',
            expectedVersion: 1,
            idempotencyKey: 'idem_mp_p13_world_1',
          },
        }
      );
      if (okDec.status !== 200 || (okDec.json.data?.affectedEventIds.length ?? 0) < 2) {
        throw new Error(`Decision thất bại hoặc không recalc phụ thuộc: status=${okDec.status}`);
      }

      const broadcastMsg = await wsNote;
      if (broadcastMsg.type !== 'timeline_updated') throw new Error('Thiếu WS timeline_updated');

      const dup = await apiJson(baseUrl, '/api/mp/timeline/decision', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          timelineId: worldBranchA,
          storyId: 'stl_hp_philosopher_mirror',
          tier: 'HISTORICAL_DECISION',
          choiceId: 'chc_world_seal',
          choiceLabel: 'Gửi trùng idempotency',
          expectedVersion: 2,
          idempotencyKey: 'idem_mp_p13_world_1',
        },
      });
      if (dup.status !== 409) throw new Error(`Kỳ vọng 409 idempotency, nhận ${dup.status}`);

      const stale = await apiJson(baseUrl, '/api/mp/timeline/decision', {
        method: 'POST',
        token: tokenB,
        body: {
          characterId: charB,
          timelineId: worldBranchA,
          storyId: 'stl_hp_philosopher_mirror',
          tier: 'MAJOR_DECISION',
          choiceId: 'chc_bob_late',
          choiceLabel: 'Bob gửi expectedVersion cũ',
          expectedVersion: 1,
          idempotencyKey: 'idem_mp_p13_world_bob_stale',
        },
      });
      if (stale.status !== 409) throw new Error(`Kỳ vọng 409 optimistic lock, nhận ${stale.status}`);

      return `Optimistic Lock & Idempotency chặn 409; tái tính toán ${okDec.json.data!.affectedEventIds.length} sự kiện phụ thuộc và phát WS timeline_updated tới Bob.`;
    });

    await runCase('MP-P13-05', 'Lưu trữ (Archive) & Phục hồi Snapshot không xóa lịch sử quyết định', async () => {
      await apiJson(baseUrl, '/api/mp/timeline/decision', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          timelineId: personalBranchA,
          storyId: 'stl_hp_philosopher_mirror',
          tier: 'MAJOR_DECISION',
          choiceId: 'chc_alice_1',
          choiceLabel: 'Quyết định quan trọng trước khi rollback',
          entityType: 'story_flag',
          entityId: 'alice_flag_1',
          newValueSummary: 'enabled',
          idempotencyKey: 'idem_alice_snap_dec_1',
        },
      });

      const arch = await apiJson(baseUrl, '/api/mp/timeline/archive', {
        method: 'POST',
        token: tokenA,
        body: { timelineId: personalBranchA, archive: true },
      });
      if (arch.status !== 200) throw new Error(`Archive failed: ${arch.status}`);

      const rec = await apiJson<{ preservedDecisionsCount: number }>(
        baseUrl,
        '/api/mp/timeline/recover',
        {
          method: 'POST',
          token: tokenA,
          body: { snapshotId: personalSnapshotA },
        }
      );
      if (rec.status !== 200 || (rec.json.data?.preservedDecisionsCount ?? 0) < 1) {
        throw new Error(`Recover thất bại: status=${rec.status}, preserved=${rec.json.data?.preservedDecisionsCount}`);
      }
      return `Lưu trữ & phục hồi snapshot thành công; bảo toàn nguyên vẹn ${rec.json.data?.preservedDecisionsCount} quyết định lịch sử.`;
    });

    await runCase('MP-P13-06', 'So sánh hai dòng thời gian phía Server (có phân trang)', async () => {
      const cmp = await apiJson<{ totalDiffItems: number; diffEvents: unknown[] }>(
        baseUrl,
        `/api/mp/timeline/compare?leftId=tl_root_canon_1991&rightId=${encodeURIComponent(worldBranchA)}&page=1&pageSize=2`,
        { token: tokenB }
      );
      if (cmp.status !== 200 || !cmp.json.data || cmp.json.data.totalDiffItems < 1) {
        throw new Error(`So sánh server thất bại: status=${cmp.status}, diff=${cmp.json.data?.totalDiffItems}`);
      }
      return `So sánh World Branch vs Root Canon phát hiện ${cmp.json.data.totalDiffItems} khác biệt (phân trang pageSize=2).`;
    });
  } finally {
    wsA?.close();
    wsB?.close();
    runtime.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }

  for (const r of results) {
    console.log(`[${r.status}] ${r.id} - ${r.name} (${r.durationMs}ms): ${r.detail}`);
  }
  const failed = results.filter((r) => r.status === 'FAIL');
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

void main();
