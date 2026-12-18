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

class WsStoryClient {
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
): Promise<{ status: number; json: { ok: boolean; error?: string; requiresConfirmation?: boolean; data?: T } }> {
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
    requiresConfirmation?: boolean;
    data?: T;
  };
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
  const charA = 'char_mp_story_a';
  const charB = 'char_mp_story_b';
  let wsA: WsStoryClient | null = null;
  let wsB: WsStoryClient | null = null;

  try {
    const regA = await fetch(`${baseUrl}/api/mp/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'story_alice', password: 'Password123!', displayName: 'Alice' }),
    });
    const jA = (await regA.json()) as { ok: boolean; token?: string };
    tokenA = jA.token || '';

    const regB = await fetch(`${baseUrl}/api/mp/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'story_bob', password: 'Password123!', displayName: 'Bob' }),
    });
    const jB = (await regB.json()) as { ok: boolean; token?: string };
    tokenB = jB.token || '';

    await apiJson(baseUrl, '/api/mp/characters', {
      method: 'POST',
      token: tokenA,
      body: { characterId: charA, fullName: 'Alice Lin', nickname: 'Alice', overallVibe: 'Sáng suốt', magicLineageLabel: 'Giao thoa', overallLevel: 2 },
    });
    await apiJson(baseUrl, '/api/mp/characters', {
      method: 'POST',
      token: tokenB,
      body: { characterId: charB, fullName: 'Bob Tran', nickname: 'Bob', overallVibe: 'Điềm tĩnh', magicLineageLabel: 'Phù thủy', overallLevel: 2 },
    });

    wsA = new WsStoryClient(wsUrl);
    wsB = new WsStoryClient(wsUrl);
    await Promise.all([wsA.waitOpen(), wsB.waitOpen()]);
    wsA.send({ type: 'auth', token: tokenA, characterId: charA });
    wsB.send({ type: 'auth', token: tokenB, characterId: charB });
    await Promise.all([
      wsA.waitFor((m) => m.type === 'auth_ok'),
      wsB.waitFor((m) => m.type === 'auth_ok'),
    ]);

    await runCase('MP-P12-01', 'Schema SQLite v4+ & Seed Canon Storylines đầy đủ', async () => {
      const h = await apiJson<{ schemaVersion: number }>(baseUrl, '/api/mp/health');
      const ov = await apiJson<{ storylines: unknown[] }>(baseUrl, '/api/mp/story/overview', { token: tokenA });
      if ((h.json.data?.schemaVersion ?? 0) < 4 || !ov.json.data || ov.json.data.storylines.length < 5) {
        throw new Error(`schemaVersion=${h.json.data?.schemaVersion}, storylines=${ov.json.data?.storylines?.length}`);
      }
      return `SQLite WAL đạt schemaVersion=${h.json.data?.schemaVersion}; seed sẵn ${ov.json.data.storylines.length} tuyến truyện Canon & World.`;
    });

    await runCase('MP-P12-02', 'Chặn Payload hậu quả từ Client & Cổng Xác Nhận phía Server', async () => {
      const forged = await apiJson(baseUrl, '/api/mp/story/choice', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          storylineId: 'stl_world_starfall_convergence',
          sceneId: 'scn_world_01_square',
          choiceId: 'chc_world_reinforce_ward',
          confirmedByPlayer: true,
          clientCustomConsequences: [{ hack: true }],
        },
      });
      const unconfirmed = await apiJson(baseUrl, '/api/mp/story/choice', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          storylineId: 'stl_world_starfall_convergence',
          sceneId: 'scn_world_01_square',
          choiceId: 'chc_world_reinforce_ward',
          confirmedByPlayer: false,
        },
      });
      if (forged.status !== 400 || unconfirmed.status !== 400 || !unconfirmed.json.requiresConfirmation) {
        throw new Error(`forged=${forged.status}, unconfirmed=${unconfirmed.status}`);
      }
      return 'Server từ chối clientCustomConsequences (400) & yêu cầu confirmation (400).';
    });

    await runCase('MP-P12-03', 'World Story Sync, Optimistic Locking (409) & WS Broadcast story_updated', async () => {
      const okRes = await apiJson<{ worldState: { version: number } }>(baseUrl, '/api/mp/story/choice', {
        method: 'POST',
        token: tokenA,
        body: {
          characterId: charA,
          storylineId: 'stl_world_starfall_convergence',
          sceneId: 'scn_world_01_square',
          choiceId: 'chc_world_reinforce_ward',
          confirmedByPlayer: true,
          expectedVersion: 1,
          idempotencyKey: 'mp_world_v1_alice',
        },
      });
      if (okRes.status !== 200 || okRes.json.data?.worldState?.version !== 2) {
        throw new Error(`Expected v2, got status=${okRes.status}`);
      }

      const wsBroadcast = await wsB!.waitFor((m) => m.type === 'story_updated');
      if (wsBroadcast.type !== 'story_updated' || wsBroadcast.version !== 2) {
        throw new Error('Client B không nhận được WS story_updated v2.');
      }

      // Bob gửi với version cũ expectedVersion=1 -> phải bị 409 Conflict!
      const stale = await apiJson(baseUrl, '/api/mp/story/choice', {
        method: 'POST',
        token: tokenB,
        body: {
          characterId: charB,
          storylineId: 'stl_world_starfall_convergence',
          sceneId: 'scn_world_01_square',
          choiceId: 'chc_world_chart_omens',
          confirmedByPlayer: false,
          expectedVersion: 1,
          idempotencyKey: 'mp_world_stale_bob',
        },
      });
      if (stale.status !== 409) {
        throw new Error(`Expected 409 Conflict for stale version, got ${stale.status}`);
      }
      return 'Đồng bộ WORLD_STORY thành công lên v2, phát WS real-time cho Bob và chặn phiên bản cũ (409).';
    });

    await runCase('MP-P12-04', 'Bảo mật RBAC: Chặn sửa/đọc Nhật ký Cốt truyện chéo người chơi (403)', async () => {
      const crossWrite = await apiJson(baseUrl, '/api/mp/story/choice', {
        method: 'POST',
        token: tokenB,
        body: {
          characterId: charA,
          storylineId: 'stl_hp_chamber_echoes',
          sceneId: 'scn_cos_01_wall_runes',
          choiceId: 'chc_cos_alert_mcgonagall',
          confirmedByPlayer: false,
        },
      });
      const crossRead = await apiJson(baseUrl, `/api/mp/story/journal?characterId=${encodeURIComponent(charA)}`, {
        token: tokenB,
      });
      if (crossWrite.status !== 403 || crossRead.status !== 403) {
        throw new Error(`crossWrite=${crossWrite.status}, crossRead=${crossRead.status}`);
      }
      return 'Chặn hoàn toàn hành vi ghi & đọc Nhật ký nhân vật người chơi khác (403 Forbidden).';
    });

    await runCase('MP-P12-05', 'Phân trang Nhật ký Server & Bảo toàn Canon Reference sau cập nhật', async () => {
      const jrnl = await apiJson<{ items: unknown[]; total: number }>(
        baseUrl,
        `/api/mp/story/journal?characterId=${encodeURIComponent(charA)}&page=1&pageSize=5`,
        { token: tokenA }
      );
      const ov = await apiJson<{
        storylines: Array<{ storylineId: string; canonReference: { immutable: boolean; originalEventName: string } }>;
      }>(baseUrl, '/api/mp/story/overview', { token: tokenA });
      const worldStl = ov.json.data?.storylines.find(
        (s) => s.storylineId === 'stl_world_starfall_convergence'
      );
      if (
        jrnl.status !== 200 ||
        (jrnl.json.data?.total ?? 0) < 1 ||
        !worldStl?.canonReference.immutable
      ) {
        throw new Error('Nhật ký phân trang hoặc Canon Reference không hợp lệ.');
      }
      return `Nhật ký Server trả ${jrnl.json.data?.total} bản ghi phân trang; Canon Reference vẫn bất biến.`;
    });
  } finally {
    wsA?.close();
    wsB?.close();
    runtime.shutdown();
    server.close();
    db.close();
  }

  console.log(JSON.stringify(results, null, 2));
  const failed = results.filter((r) => r.status === 'FAIL');
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

void main();
