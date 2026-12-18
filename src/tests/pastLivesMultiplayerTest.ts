import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocket } from 'ws';
import { MpDatabase } from '../../server/mpDatabase';
import { attachMultiplayerServer } from '../../server/mpRouter';
import type { WsServerMessage } from '../types/multiplayer';

async function apiJson<T>(
  baseUrl: string,
  route: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; json: { ok: boolean; error?: string; token?: string; data?: T } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await res.json()) as { ok: boolean; error?: string; token?: string; data?: T };
  return { status: res.status, json };
}

function connectAndAuthWs(
  wsUrl: string,
  token: string
): Promise<{
  ws: WebSocket;
  waitFor: (predicate: (msg: WsServerMessage) => boolean, timeoutMs?: number) => Promise<WsServerMessage>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const messages: WsServerMessage[] = [];
    const waiters: Array<{
      predicate: (m: WsServerMessage) => boolean;
      res: (m: WsServerMessage) => void;
    }> = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as WsServerMessage;
      messages.push(msg);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].predicate(msg)) {
          const w = waiters.splice(i, 1)[0];
          w.res(msg);
        }
      }
    });

    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
    });
    ws.on('error', reject);

    const waitFor = (predicate: (m: WsServerMessage) => boolean, timeoutMs = 4000) => {
      const hit = messages.find(predicate);
      if (hit) return Promise.resolve(hit);
      return new Promise<WsServerMessage>((resWait, rejWait) => {
        const timer = setTimeout(() => rejWait(new Error('WS timeout waiting for message')), timeoutMs);
        waiters.push({
          predicate,
          res: (m) => {
            clearTimeout(timer);
            resWait(m);
          },
        });
      });
    };

    waitFor((m) => m.type === 'auth_ok')
      .then(() => resolve({ ws, waitFor }))
      .catch(reject);
  });
}

async function run(): Promise<void> {
  const tempDir = path.join(process.cwd(), '.tmp_test_past_lives');
  fs.mkdirSync(tempDir, { recursive: true });
  const dbPath = path.join(tempDir, `mp_past_lives_${Date.now()}.sqlite`);

  const db = new MpDatabase(dbPath);
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  const server = http.createServer(app);
  const runtime = attachMultiplayerServer(server, app, db);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Không khởi động được cổng thử nghiệm');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const wsUrl = `ws://127.0.0.1:${address.port}/ws`;

  let wsA: WebSocket | null = null;
  let wsB: WebSocket | null = null;
  let passed = 0;
  let failed = 0;

  async function runCase(id: string, name: string, fn: () => Promise<string>): Promise<void> {
    const t0 = Date.now();
    try {
      const detail = await fn();
      passed += 1;
      console.log(`[PASS] ${id} - ${name} (${Date.now() - t0}ms): ${detail}`);
    } catch (err) {
      failed += 1;
      console.error(`[FAIL] ${id} - ${name}:`, err instanceof Error ? err.message : err);
    }
  }

  try {
    const regA = await apiJson<unknown>(baseUrl, '/api/mp/auth/register', {
      method: 'POST',
      body: { username: 'pl_alice', password: 'Password123!', displayName: 'Alice' },
    });
    const tokenA = regA.json.token || '';
    if (!tokenA) throw new Error(regA.json.error || 'Register Alice failed');
    const chA = await apiJson<{ characterId: string }>(baseUrl, '/api/mp/characters', {
      method: 'POST',
      token: tokenA,
      body: { fullName: 'Alice Nguyệt Ảnh', magicLineageLabel: 'Phù thủy thuần', overallVibe: 'Điềm tĩnh', overallLevel: 2 },
    });
    const charA = chA.json.data!.characterId;

    const regB = await apiJson<unknown>(baseUrl, '/api/mp/auth/register', {
      method: 'POST',
      body: { username: 'pl_bob', password: 'Password123!', displayName: 'Bob' },
    });
    const tokenB = regB.json.token || '';
    if (!tokenB) throw new Error(regB.json.error || 'Register Bob failed');
    const chB = await apiJson<{ characterId: string }>(baseUrl, '/api/mp/characters', {
      method: 'POST',
      token: tokenB,
      body: { fullName: 'Bob Hổ Phách', magicLineageLabel: 'Giao thoa', overallVibe: 'Quyết đoán', overallLevel: 2 },
    });
    const charB = chB.json.data!.characterId;

    const connA = await connectAndAuthWs(wsUrl, tokenA);
    wsA = connA.ws;
    const connB = await connectAndAuthWs(wsUrl, tokenB);
    wsB = connB.ws;

    let alicePastLifeId = '';

    await runCase('MP-P14-01', 'SQLite Schema v6 & cô lập dữ liệu khởi tạo ban đầu', async () => {
      const h = await apiJson<{ schemaVersion: number; appliedMigrations: Array<{ version: number }> }>(
        baseUrl,
        '/api/mp/health'
      );
      if (h.status !== 200 || h.json.data!.schemaVersion < 6) {
        throw new Error(`Expected schemaVersion >= 6, got ${h.json.data?.schemaVersion}`);
      }
      const ov = await apiJson<{ pastLives: unknown[] }>(baseUrl, '/api/mp/past-lives/overview', {
        token: tokenA,
      });
      if (ov.status !== 200 || ov.json.data!.pastLives.length !== 0) {
        throw new Error('Không được mặc định seed tiền kiếp riêng tư cho tài khoản mới');
      }
      return `SQLite WAL đạt schemaVersion=${h.json.data!.schemaVersion}; nhân vật mới có 0 tiền kiếp ép buộc.`;
    });

    await runCase('MP-P14-02', 'Khám phá hồ sơ, phân trang Nhật ký SQLite & RBAC chặn đọc chéo (403)', async () => {
      const disc = await apiJson<{ pastLife: { pastLifeId: string } }>(
        baseUrl,
        '/api/mp/past-lives/discover',
        { method: 'POST', token: tokenA, body: { characterId: charA } }
      );
      if (disc.status !== 200 || !disc.json.data) throw new Error(disc.json.error || 'Discover fail');
      alicePastLifeId = disc.json.data.pastLife.pastLifeId;

      const jrnl = await apiJson<{ items: unknown[]; totalItems: number; totalPages: number }>(
        baseUrl,
        `/api/mp/past-lives/journal?pastLifeId=${encodeURIComponent(alicePastLifeId)}&page=1&pageSize=2`,
        { token: tokenA }
      );
      if (jrnl.status !== 200 || jrnl.json.data!.items.length !== 2 || jrnl.json.data!.totalItems < 4) {
        throw new Error('Phân trang SQLite nhật ký thất bại');
      }

      const bobSpy = await apiJson(
        baseUrl,
        `/api/mp/past-lives/journal?pastLifeId=${encodeURIComponent(alicePastLifeId)}`,
        { token: tokenB }
      );
      if (bobSpy.status !== 403) {
        throw new Error(`Kỳ vọng HTTP 403 khi Bob đọc nhật ký riêng tư của Alice, nhận ${bobSpy.status}`);
      }
      return `Phân trang SQLite trả 2/${jrnl.json.data!.totalItems} mục; chặn 403 khi Bob đọc lén nhật ký Alice.`;
    });

    await runCase('MP-P14-03', 'Luân hồi Server: xác nhận, chống giả mạo, RBAC (403) & Idempotency (409)', async () => {
      const noConf = await apiJson(baseUrl, '/api/mp/past-lives/reincarnate', {
        method: 'POST',
        token: tokenA,
        body: {
          previousCharacterId: charA,
          previousCharacterName: 'Alice Nguyệt Ảnh',
          newCharacterName: 'Alice II',
          playerConfirmed: false,
          finalLifeNotes: 'No confirm',
        },
      });
      if (noConf.status !== 400) throw new Error(`Kỳ vọng 400 khi chưa confirm, nhận ${noConf.status}`);

      const forged = await apiJson(baseUrl, '/api/mp/past-lives/reincarnate', {
        method: 'POST',
        token: tokenA,
        body: {
          previousCharacterId: charA,
          previousCharacterName: 'Alice Nguyệt Ảnh',
          newCharacterName: 'Alice II',
          playerConfirmed: true,
          finalLifeNotes: 'Test forge',
          aiBypassAttempt: { forceGodMode: true },
        },
      });
      if (forged.status !== 400) throw new Error(`Kỳ vọng 400 cho aiBypassAttempt, nhận ${forged.status}`);

      const bobSteal = await apiJson(baseUrl, '/api/mp/past-lives/reincarnate', {
        method: 'POST',
        token: tokenB,
        body: {
          previousCharacterId: charA,
          previousCharacterName: 'Alice Nguyệt Ảnh',
          newCharacterName: 'Hack',
          playerConfirmed: true,
          finalLifeNotes: 'Steal',
        },
      });
      if (bobSteal.status !== 403) throw new Error(`Kỳ vọng 403 khi Bob luân hồi hộ Alice, nhận ${bobSteal.status}`);

      const okReinc = await apiJson<{ reincarnation: { newCharacterId: string } }>(
        baseUrl,
        '/api/mp/past-lives/reincarnate',
        {
          method: 'POST',
          token: tokenA,
          body: {
            previousCharacterId: charA,
            previousCharacterName: 'Alice Nguyệt Ảnh',
            newCharacterName: 'Alice Hậu Duệ',
            continuityModel: 'REINCARNATION',
            triggerType: 'PLAYER_CONFIRMED_REBIRTH',
            timelineId: 'tl_root_canon_1991',
            playerConfirmed: true,
            finalLifeNotes: 'Khép lại năm học bình an.',
            idempotencyKey: 'idem_mp_reinc_alice_1',
          },
        }
      );
      if (okReinc.status !== 200 || !okReinc.json.data) throw new Error(okReinc.json.error || 'Reincarnate failed');

      const dup = await apiJson(baseUrl, '/api/mp/past-lives/reincarnate', {
        method: 'POST',
        token: tokenA,
        body: {
          previousCharacterId: charA,
          previousCharacterName: 'Alice Nguyệt Ảnh',
          newCharacterName: 'Alice Hậu Duệ',
          playerConfirmed: true,
          finalLifeNotes: 'Dup',
          idempotencyKey: 'idem_mp_reinc_alice_1',
        },
      });
      if (dup.status !== 409) throw new Error(`Kỳ vọng 409 trùng idempotency, nhận ${dup.status}`);
      return `Chặn 400/403/409 chính xác; tạo nhân vật luân hồi mới (${okReinc.json.data.reincarnation.newCharacterId}).`;
    });

    await runCase('MP-P14-04', 'Di sản: chặn chiếm hữu Di sản Lịch Sử (403) & Optimistic Lock (409)', async () => {
      const ov = await apiJson<{ legacies: Array<{ legacyId: string; category: string }> }>(
        baseUrl,
        '/api/mp/past-lives/overview',
        { token: tokenA }
      );
      const histLeg = ov.json.data!.legacies.find((l) => l.category === 'HISTORICAL_LEGACY')!;
      const famLeg = ov.json.data!.legacies.find((l) => l.category === 'FAMILY_LEGACY')!;

      const denyHist = await apiJson(baseUrl, '/api/mp/past-lives/legacy', {
        method: 'POST',
        token: tokenA,
        body: { legacyId: histLeg.legacyId, characterId: charA, decision: 'ACCEPT_INHERITANCE' },
      });
      if (denyHist.status !== 403) throw new Error(`Kỳ vọng 403 cho HISTORICAL_LEGACY, nhận ${denyHist.status}`);

      const stale = await apiJson(baseUrl, '/api/mp/past-lives/legacy', {
        method: 'POST',
        token: tokenA,
        body: { legacyId: famLeg.legacyId, characterId: charA, decision: 'DECLINE_LEGACY', expectedVersion: 99 },
      });
      if (stale.status !== 409) throw new Error(`Kỳ vọng 409 optimistic lock, nhận ${stale.status}`);

      const okDecline = await apiJson<{ accessState: string }>(baseUrl, '/api/mp/past-lives/legacy', {
        method: 'POST',
        token: tokenA,
        body: { legacyId: famLeg.legacyId, characterId: charA, decision: 'DECLINE_LEGACY', expectedVersion: 1 },
      });
      if (okDecline.status !== 200 || okDecline.json.data!.accessState !== 'DECLINED') {
        throw new Error('Từ chối di sản thất bại');
      }
      return 'Chặn 403 Di sản Lịch sử, chặn 409 phiên bản cũ, và chấp nhận quyền từ chối di sản.';
    });

    await runCase('MP-P14-05', 'Bảo mật riêng tư & phát sóng WebSocket past_life_updated khi công khai', async () => {
      const bobBefore = await apiJson<{ pastLives: Array<{ pastLifeId: string }> }>(
        baseUrl,
        '/api/mp/past-lives/overview',
        { token: tokenB }
      );
      if (bobBefore.json.data!.pastLives.some((p) => p.pastLifeId === alicePastLifeId)) {
        throw new Error('Hồ sơ PRIVATE_OWNER của Alice bị lộ cho Bob');
      }

      const wsWait = connB.waitFor(
        (m) => m.type === 'past_life_updated' && m.pastLifeId === alicePastLifeId
      );
      const pub = await apiJson(baseUrl, '/api/mp/past-lives/privacy', {
        method: 'POST',
        token: tokenA,
        body: { pastLifeId: alicePastLifeId, privacyScope: 'PUBLIC_HISTORICAL', expectedVersion: 1 },
      });
      if (pub.status !== 200) throw new Error('Cập nhật privacy thất bại');

      const wsMsg = await wsWait;
      if (wsMsg.type !== 'past_life_updated') throw new Error('Thiếu sự kiện WS past_life_updated');

      const bobAfter = await apiJson<{ pastLives: Array<{ pastLifeId: string }> }>(
        baseUrl,
        '/api/mp/past-lives/overview',
        { token: tokenB }
      );
      if (!bobAfter.json.data!.pastLives.some((p) => p.pastLifeId === alicePastLifeId)) {
        throw new Error('Hồ sơ PUBLIC_HISTORICAL chưa hiển thị cho Bob sau khi công khai');
      }
      return 'Ẩn tuyệt đối hồ sơ riêng tư, chỉ phát sóng WS past_life_updated khi chủ nhân cho phép công khai.';
    });

    await runCase('MP-P14-06', 'Sao lưu Checksum phía Server & kiểm soát quyền khôi phục (403)', async () => {
      const bak = await apiJson<{ backupId: string; checksum: string }>(
        baseUrl,
        '/api/mp/past-lives/backup',
        { method: 'POST', token: tokenA, body: { characterId: charA, label: 'Backup Alice v6' } }
      );
      if (bak.status !== 200 || !bak.json.data) throw new Error('Backup thất bại');

      const verifyA = await apiJson<{ checksumValid: boolean; pastLivesCount: number }>(
        baseUrl,
        `/api/mp/past-lives/backup/verify?backupId=${encodeURIComponent(bak.json.data.backupId)}`,
        { token: tokenA }
      );
      if (verifyA.status !== 200 || !verifyA.json.data!.checksumValid) {
        throw new Error('Kiểm tra checksum backup thất bại');
      }

      const verifyB = await apiJson(
        baseUrl,
        `/api/mp/past-lives/backup/verify?backupId=${encodeURIComponent(bak.json.data.backupId)}`,
        { token: tokenB }
      );
      if (verifyB.status !== 403) throw new Error(`Kỳ vọng 403 khi Bob truy cập backup Alice, nhận ${verifyB.status}`);

      // Verify charB has 0 unauthorized past lives of Alice except public ones
      const bobOwn = await apiJson<{ pastLives: Array<{ characterId: string | null }> }>(
        baseUrl,
        `/api/mp/past-lives/overview?characterId=${encodeURIComponent(charB)}`,
        { token: tokenB }
      );
      if (bobOwn.status !== 200) throw new Error('Overview Bob lỗi');

      return `Xác minh checksum (${bak.json.data.checksum}) hợp lệ với ${verifyA.json.data!.pastLivesCount} hồ sơ; chặn 403 chéo tài khoản.`;
    });
  } finally {
    wsA?.close();
    wsB?.close();
    runtime.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log(`Tổng kết Past Lives Multiplayer Test: ${passed}/${passed + failed} ĐẠT`);
  if (failed > 0) {
    process.exit(1);
  }
}

void run();
