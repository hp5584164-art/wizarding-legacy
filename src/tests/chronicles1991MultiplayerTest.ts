import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocket } from 'ws';
import { MpDatabase } from '../../server/mpDatabase';
import { attachMultiplayerServer } from '../../server/mpRouter';
import { computeSaveChecksum } from '../chronicles1991/chronicles1991Engine';
import type { ChroniclesSaveState } from '../types/chronicles1991';
import type { WsServerMessage } from '../types/multiplayer';

async function apiJson<T>(
  baseUrl: string,
  route: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; json: { ok: boolean; error?: string; token?: string; fallbackUsed?: boolean; data?: T } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await res.json()) as {
    ok: boolean;
    error?: string;
    token?: string;
    fallbackUsed?: boolean;
    data?: T;
  };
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

function buildMinimalValidSave(playerId: string, saveId: string): ChroniclesSaveState {
  const base: Omit<ChroniclesSaveState, 'checksum'> = {
    schemaVersion: 1,
    saveId,
    slotName: 'Test Cloud Save 1991',
    ownerPlayerId: playerId,
    updatedAt: new Date().toISOString(),
    isAutoSave: false,
    phase: 'FIRST_YEAR_GAMEPLAY',
    activeTimelineId: 'tl_root_canon_1991',
    highestDivergenceLevel: 0,
    student: {
      characterId: `char_${playerId}`,
      ownerPlayerId: playerId,
      firstName: 'Linh',
      lastName: 'Chi',
      fullName: 'Linh Chi',
      gender: 'Nữ',
      pronouns: 'Tôi',
      birthDate: '1980-06-01',
      skinTone: 'warm_ivory',
      hairColor: 'obsidian',
      hairStyle: 'short_layered',
      eyeColor: 'deep_espresso',
      heightCategory: 'average',
      distinguishingMark: 'none',
      outfitStyle: 'academy_robe',
      hobbies: 'Đọc sách',
      strengths: 'Bình tĩnh',
      weaknesses: 'Ít nói',
      origin: {
        bloodStatus: 'half_blood',
        magicLineage: 'mixed_heritage',
        wizardingTraditionNote: '',
        familySecret: 'Bí mật gia đình',
        economicBackground: 'comfortable',
        familyRelationsNote: '',
        guardianName: 'Mẹ',
        pastBackground: '',
        personalSecret: 'Bí mật riêng',
      },
      personalityAxes: {
        courage: 60,
        ambition: 50,
        curiosity: 75,
        loyalty: 65,
        empathy: 65,
        caution: 55,
        confidence: 55,
        patience: 60,
        selfishness: 20,
        emotionalControl: 60,
      },
      playerCanActAgainstTraits: true,
      lockedByPlayer: true,
      houseId: 'ravenclaw',
      houseConfirmedBySorting: true,
      wandSummary: 'Gỗ Tầm Bì 11 inch',
    },
    sortingResult: null,
    worldClock: {
      year: 1991,
      month: 9,
      day: 2,
      weekday: 'Thứ Hai',
      hour: 8,
      minute: 0,
      season: 'Thu',
      weather: 'Nắng Thu Dịu',
      academicTerm: 'Học kỳ I · Niên khóa 1991–1992',
      holidayOrBreakLabel: null,
      totalMinutesFromStart: 2820,
    },
    currentLocationId: 'loc_hw_ravenclaw_common',
    unlockedLocationIds: ['loc_hw_ravenclaw_common'],
    activeNpcId: null,
    npcStates: {},
    relationships: {},
    inventoryItemIds: [],
    discoveredSecrets: [],
    flags: {},
    canonEvents: {},
    historicalAuditLog: [],
    personalChronicle: [],
    worldChronicle: [],
    subjects: {} as ChroniclesSaveState['subjects'],
    spells: {},
    housePointsTotal: { gryffindor: 0, slytherin: 0, ravenclaw: 0, hufflepuff: 0 },
    housePointLedger: [],
    quests: {},
    dialogueLog: [],
  };
  return {
    ...base,
    checksum: computeSaveChecksum(base),
  };
}

async function run(): Promise<void> {
  const tempDir = path.join(process.cwd(), '.tmp_test_chronicles1991');
  fs.mkdirSync(tempDir, { recursive: true });
  const dbPath = path.join(tempDir, `mp_c1991_${Date.now()}.sqlite`);

  const db = new MpDatabase(dbPath);
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  const server = http.createServer(app);
  const runtime = attachMultiplayerServer(server, app, db);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Không khởi động được cổng test');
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
      body: { username: 'c91_alice', password: 'Password123!', displayName: 'Alice 1991' },
    });
    const tokenA = regA.json.token || '';
    if (!tokenA) throw new Error('Register A failed');

    const regB = await apiJson<unknown>(baseUrl, '/api/mp/auth/register', {
      method: 'POST',
      body: { username: 'c91_bob', password: 'Password123!', displayName: 'Bob 1991' },
    });
    const tokenB = regB.json.token || '';
    if (!tokenB) throw new Error('Register B failed');

    const connA = await connectAndAuthWs(wsUrl, tokenA);
    wsA = connA.ws;
    const connB = await connectAndAuthWs(wsUrl, tokenB);
    wsB = connB.ws;

    await runCase('MP-P15-01', 'SQLite Migration v7 & Seed Canon 1991 gốc ban đầu', async () => {
      const h = await apiJson<{ schemaVersion: number }>(baseUrl, '/api/mp/health');
      if (h.status !== 200 || h.json.data!.schemaVersion < 7) {
        throw new Error(`Expected schemaVersion >= 7, got ${h.json.data?.schemaVersion}`);
      }
      const ov = await apiJson<{ canonEvents: Array<{ canonEventId: string }> }>(
        baseUrl,
        '/api/mp/chronicles/overview'
      );
      if (ov.status !== 200 || ov.json.data!.canonEvents.length < 8) {
        throw new Error('Thiếu dữ liệu Canon 1991 được seed trong Migration v7');
      }
      return `SQLite WAL đạt schemaVersion=${h.json.data!.schemaVersion}; seed ${ov.json.data!.canonEvents.length} sự kiện Canon 1991.`;
    });

    await runCase('MP-P15-02', 'Đồng bộ Cloud Save với Checksum, RBAC (403) & Optimistic Lock (409)', async () => {
      const validSave = buildMinimalValidSave('alice', 'save1991_alice_slot1');
      const sync1 = await apiJson<{ version: number }>(baseUrl, '/api/mp/chronicles/save', {
        method: 'POST',
        token: tokenA,
        body: { save: validSave },
      });
      if (sync1.status !== 200 || sync1.json.data!.version !== 1) {
        throw new Error(sync1.json.error || 'Sync save v1 failed');
      }

      // Tampered checksum rejected with 400
      const badSave = { ...validSave, housePointsTotal: { ...validSave.housePointsTotal, gryffindor: 500 } };
      const rejectBad = await apiJson(baseUrl, '/api/mp/chronicles/save', {
        method: 'POST',
        token: tokenA,
        body: { save: badSave },
      });
      if (rejectBad.status !== 400) throw new Error(`Kỳ vọng 400 cho sai checksum, nhận ${rejectBad.status}`);

      // Bob cannot read or overwrite Alice's save (403)
      const bobRead = await apiJson(baseUrl, '/api/mp/chronicles/load?saveId=save1991_alice_slot1', {
        token: tokenB,
      });
      const bobWrite = await apiJson(baseUrl, '/api/mp/chronicles/save', {
        method: 'POST',
        token: tokenB,
        body: { save: validSave },
      });
      if (bobRead.status !== 403 || bobWrite.status !== 403) {
        throw new Error(`Kỳ vọng 403 khi Bob truy cập save của Alice, nhận ${bobRead.status}/${bobWrite.status}`);
      }

      // Optimistic lock mismatch
      const stale = await apiJson(baseUrl, '/api/mp/chronicles/save', {
        method: 'POST',
        token: tokenA,
        body: { save: validSave, expectedVersion: 99 },
      });
      if (stale.status !== 409) throw new Error(`Kỳ vọng 409 optimistic lock, nhận ${stale.status}`);

      return 'Xác minh checksum 400, cô lập RBAC 403 & Optimistic Lock 409 cho Cloud Save SQLite.';
    });

    await runCase('MP-P15-03', 'Phân nhánh Canon chung, Idempotency (409), Optimistic Lock & WS chronicles_updated', async () => {
      const wsWait = connB.waitFor(
        (m) => m.type === 'chronicles_updated' && m.scope === 'canon_divergence'
      );
      const div = await apiJson<{ divergenceLevel: number; version: number }>(
        baseUrl,
        '/api/mp/chronicles/diverge',
        {
          method: 'POST',
          token: tokenA,
          body: {
            canonEventId: 'cevt_1991_flying_remembrall',
            interventionType: 'PREVENTED',
            cause: 'Người chơi ngăn Draco ném Quả Cầu Gợi Nhớ',
            consequence: 'Harry không bị lôi vào rượt đuổi trên chổi và chưa vào đội Quidditch sớm.',
            divergenceLevel: 3,
            expectedVersion: 1,
            idempotencyKey: 'idem_mp_div_remembrall_1',
          },
        }
      );
      if (div.status !== 200 || !div.json.data) throw new Error(div.json.error || 'Diverge failed');

      const wsMsg = await wsWait;
      if (wsMsg.type !== 'chronicles_updated') throw new Error('Thiếu broadcast chronicles_updated');

      const dup = await apiJson(baseUrl, '/api/mp/chronicles/diverge', {
        method: 'POST',
        token: tokenA,
        body: {
          canonEventId: 'cevt_1991_flying_remembrall',
          interventionType: 'PREVENTED',
          cause: 'Dup',
          consequence: 'Dup',
          divergenceLevel: 3,
          idempotencyKey: 'idem_mp_div_remembrall_1',
        },
      });
      if (dup.status !== 409) throw new Error(`Kỳ vọng 409 trùng idempotency, nhận ${dup.status}`);

      // Verify originalCanonOutcome remained intact
      const ov = await apiJson<{ canonEvents: Array<{ canonEventId: string; originalCanonOutcome: string; currentStatus: string }> }>(
        baseUrl,
        '/api/mp/chronicles/overview'
      );
      const ev = ov.json.data!.canonEvents.find((e) => e.canonEventId === 'cevt_1991_flying_remembrall')!;
      if (
        ev.currentStatus !== 'PREVENTED' ||
        !ev.originalCanonOutcome.includes('Harry') ||
        !ev.originalCanonOutcome.includes('Oliver Wood')
      ) {
        throw new Error('ORIGINAL_CANON bị biến dạng sau khi rẽ nhánh');
      }
      return 'Ghi nhận phân nhánh Canon cấp 3, chặn trùng 409, giữ nguyên Original Canon & phát WS chronicles_updated.';
    });

    await runCase('MP-P15-04', 'Sổ cái Điểm Nhà: chặn điểm bịa không gắn sự kiện (400) & cộng điểm hợp lệ', async () => {
      const fakeTry = await apiJson(baseUrl, '/api/mp/chronicles/house-points', {
        method: 'POST',
        token: tokenA,
        body: { houseId: 'ravenclaw', delta: 50, reason: 'Tự cộng', awardedBy: '', validEventId: '' },
      });
      if (fakeTry.status !== 400) throw new Error(`Kỳ vọng 400 khi thiếu validEventId, nhận ${fakeTry.status}`);

      const wsWait = connB.waitFor(
        (m) => m.type === 'chronicles_updated' && m.scope === 'house_points'
      );
      const okAward = await apiJson<{ newTotal: number }>(baseUrl, '/api/mp/chronicles/house-points', {
        method: 'POST',
        token: tokenA,
        body: {
          houseId: 'ravenclaw',
          delta: 10,
          reason: 'Giải đáp đúng bài tập Bùa Chú năm nhất',
          awardedBy: 'Giáo sư Filius Flitwick',
          validEventId: 'lesson_charms_1',
          idempotencyKey: 'idem_hp_rav_1',
        },
      });
      if (okAward.status !== 200 || okAward.json.data!.newTotal !== 10) {
        throw new Error(okAward.json.error || 'Award house points failed');
      }
      await wsWait;
      return `Chặn điểm bịa 400; ghi nhận +10 điểm Ravenclaw và đồng bộ WS thành công.`;
    });

    await runCase('MP-P15-05', 'Proxy AI Narrative phía server fallback an toàn & không lộ key', async () => {
      const prevKey = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;
      try {
        const res = await apiJson(baseUrl, '/api/chronicles/ai-narrative', {
          method: 'POST',
          body: {
            locationName: 'Đại Sảnh Đường Hogwarts',
            studentName: 'Linh Chi',
            houseId: 'ravenclaw',
            presentNpcs: ['Hermione Granger'],
            playerInput: 'Tôi bước tới bàn Ravenclaw xem thực đơn bữa sáng.',
          },
        });
        if (res.status !== 503 || !res.json.fallbackUsed) {
          throw new Error(`Kỳ vọng 503 + fallbackUsed=true khi thiếu GEMINI_API_KEY, nhận ${res.status}`);
        }
        const badReq = await apiJson(baseUrl, '/api/chronicles/ai-narrative', {
          method: 'POST',
          body: { playerInput: '' },
        });
        if (badReq.status !== 400) throw new Error(`Kỳ vọng 400 cho input rỗng, nhận ${badReq.status}`);
      } finally {
        if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      }
      return 'Endpoint /api/chronicles/ai-narrative trả 400 cho input rỗng và 503 fallbackUsed khi chưa có key.';
    });

    await runCase('MP-P15-06', 'Chống rò rỉ API Key trong mọi payload Chronicles 1991', async () => {
      const validSave = buildMinimalValidSave('alice', 'save1991_alice_leak_test');
      const leakSave = {
        ...validSave,
        flags: { stolen: 'AIzaSyFakeKeyThatMustBeBlocked1234567890' },
      };
      const res = await apiJson(baseUrl, '/api/mp/chronicles/save', {
        method: 'POST',
        token: tokenA,
        body: { save: leakSave },
      });
      if (res.status !== 400) throw new Error(`Kỳ vọng 400 chặn rò rỉ key, nhận ${res.status}`);
      return 'Máy chủ từ chối payload chứa chuỗi mẫu API Key.';
    });
  } finally {
    wsA?.close();
    wsB?.close();
    runtime.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log(`Tổng kết Chronicles 1991 Multiplayer Test: ${passed}/${passed + failed} ĐẠT`);
  if (failed > 0) {
    process.exit(1);
  }
}

void run();
