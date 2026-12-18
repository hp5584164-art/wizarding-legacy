import crypto from 'node:crypto';
import type { AuthAccountSummary } from '../src/types/multiplayer';
import type { MpDatabase } from './mpDatabase';

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export interface VerifiedSessionContext {
  sessionId: string;
  account: AuthAccountSummary;
  activeCharacterId: string | null;
}

export class MpAuthService {
  private readonly db: MpDatabase;
  private readonly sessionSecret: string;

  constructor(database: MpDatabase) {
    this.db = database;
    const configured = process.env.MP_SESSION_SECRET?.trim();
    this.sessionSecret =
      configured && configured.length >= 16 ? configured : crypto.randomBytes(32).toString('hex');
  }

  private hashPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  private verifyPassword(password: string, storedHash: string): boolean {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, expectedHex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  }

  private hashToken(token: string): string {
    return crypto.createHmac('sha256', this.sessionSecret).update(token).digest('hex');
  }

  private validateUsername(raw: string): { valid: boolean; normalized: string; error?: string } {
    if (typeof raw !== 'string') {
      return { valid: false, normalized: '', error: 'Tên tài khoản không hợp lệ.' };
    }
    const trimmed = raw.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,24}$/.test(trimmed)) {
      return {
        valid: false,
        normalized: trimmed,
        error: 'Tên tài khoản phải dài 3–24 ký tự và chỉ gồm chữ cái không dấu, số hoặc _ . -',
      };
    }
    return { valid: true, normalized: trimmed };
  }

  private sanitizeDisplayName(raw: string, fallback: string): string {
    const cleaned = (typeof raw === 'string' ? raw : '')
      .replace(/[<>{}`\\]/g, '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 40);
    return cleaned.length >= 2 ? cleaned : fallback;
  }

  registerAccount(input: {
    username: string;
    password: string;
    displayName?: string;
  }): { ok: boolean; error?: string; token?: string; account?: AuthAccountSummary } {
    const userCheck = this.validateUsername(input.username);
    if (!userCheck.valid) {
      return { ok: false, error: userCheck.error };
    }
    if (typeof input.password !== 'string' || input.password.length < 6 || input.password.length > 128) {
      return { ok: false, error: 'Mật khẩu phải dài từ 6 đến 128 ký tự.' };
    }

    const existing = this.db.db
      .prepare('SELECT account_id FROM accounts WHERE username = ?')
      .get(userCheck.normalized) as { account_id: string } | undefined;
    if (existing) {
      return { ok: false, error: 'Tên tài khoản này đã được đăng ký.' };
    }

    const now = new Date().toISOString();
    const accountId = `acc_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const displayName = this.sanitizeDisplayName(input.displayName ?? '', userCheck.normalized);
    const passwordHash = this.hashPassword(input.password);

    const token = `wls_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = this.hashToken(token);
    const sessionId = `sess_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(`
          INSERT INTO accounts (account_id, username, display_name, password_hash, role, created_at, last_login_at)
          VALUES (?, ?, ?, ?, 'player', ?, ?)
        `)
        .run(accountId, userCheck.normalized, displayName, passwordHash, now, now);

      this.db.db
        .prepare(`
          INSERT INTO user_sessions (session_id, account_id, token_hash, active_character_id, expires_at, revoked_at, created_at)
          VALUES (?, ?, ?, NULL, ?, NULL, ?)
        `)
        .run(sessionId, accountId, tokenHash, expiresAt, now);
    });

    return {
      ok: true,
      token,
      account: {
        accountId,
        username: userCheck.normalized,
        displayName,
        role: 'player',
        createdAt: now,
        lastLoginAt: now,
      },
    };
  }

  loginAccount(input: {
    username: string;
    password: string;
  }): { ok: boolean; error?: string; token?: string; account?: AuthAccountSummary } {
    const userCheck = this.validateUsername(input.username);
    if (!userCheck.valid || typeof input.password !== 'string') {
      return { ok: false, error: 'Sai tên tài khoản hoặc mật khẩu.' };
    }

    const row = this.db.db
      .prepare('SELECT account_id, username, display_name, password_hash, role, created_at FROM accounts WHERE username = ?')
      .get(userCheck.normalized) as
      | {
          account_id: string;
          username: string;
          display_name: string;
          password_hash: string;
          role: 'player' | 'moderator';
          created_at: string;
        }
      | undefined;

    if (!row || !this.verifyPassword(input.password, row.password_hash)) {
      this.logSecurityEvent(row?.account_id ?? null, 'LOGIN_FAILED', 'warn', `Đăng nhập thất bại cho ${userCheck.normalized}`);
      return { ok: false, error: 'Sai tên tài khoản hoặc mật khẩu.' };
    }

    const now = new Date().toISOString();
    const token = `wls_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = this.hashToken(token);
    const sessionId = `sess_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    const lastChar = this.db.db
      .prepare('SELECT character_id FROM mp_characters WHERE account_id = ? ORDER BY updated_at DESC LIMIT 1')
      .get(row.account_id) as { character_id: string } | undefined;

    this.db.runInTransaction(() => {
      this.db.db
        .prepare('UPDATE accounts SET last_login_at = ? WHERE account_id = ?')
        .run(now, row.account_id);

      this.db.db
        .prepare(`
          INSERT INTO user_sessions (session_id, account_id, token_hash, active_character_id, expires_at, revoked_at, created_at)
          VALUES (?, ?, ?, ?, ?, NULL, ?)
        `)
        .run(sessionId, row.account_id, tokenHash, lastChar?.character_id ?? null, expiresAt, now);
    });

    return {
      ok: true,
      token,
      account: {
        accountId: row.account_id,
        username: row.username,
        displayName: row.display_name,
        role: row.role,
        createdAt: row.created_at,
        lastLoginAt: now,
      },
    };
  }

  verifyToken(token: string | undefined | null): VerifiedSessionContext | null {
    if (!token || typeof token !== 'string' || !token.startsWith('wls_')) {
      return null;
    }
    const tokenHash = this.hashToken(token);
    const row = this.db.db
      .prepare(`
        SELECT s.session_id, s.active_character_id, s.expires_at, s.revoked_at,
               a.account_id, a.username, a.display_name, a.role, a.created_at, a.last_login_at
        FROM user_sessions s
        JOIN accounts a ON a.account_id = s.account_id
        WHERE s.token_hash = ?
      `)
      .get(tokenHash) as
      | {
          session_id: string;
          active_character_id: string | null;
          expires_at: string;
          revoked_at: string | null;
          account_id: string;
          username: string;
          display_name: string;
          role: 'player' | 'moderator';
          created_at: string;
          last_login_at: string | null;
        }
      | undefined;

    if (!row || row.revoked_at) {
      return null;
    }
    if (Date.parse(row.expires_at) <= Date.now()) {
      return null;
    }

    return {
      sessionId: row.session_id,
      activeCharacterId: row.active_character_id,
      account: {
        accountId: row.account_id,
        username: row.username,
        displayName: row.display_name,
        role: row.role,
        createdAt: row.created_at,
        lastLoginAt: row.last_login_at,
      },
    };
  }

  logoutSession(token: string): boolean {
    const tokenHash = this.hashToken(token);
    const now = new Date().toISOString();
    const res = this.db.db
      .prepare('UPDATE user_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
      .run(now, tokenHash);
    return Number(res.changes) > 0;
  }

  setSessionActiveCharacter(sessionId: string, characterId: string | null): void {
    this.db.db
      .prepare('UPDATE user_sessions SET active_character_id = ? WHERE session_id = ?')
      .run(characterId, sessionId);
  }

  logSecurityEvent(accountId: string | null, eventType: string, severity: 'info' | 'warn' | 'critical', detail: string): void {
    try {
      this.db.db
        .prepare(`
          INSERT INTO security_audit_logs (log_id, account_id, event_type, severity, detail, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(`sec_${crypto.randomUUID().slice(0, 12)}`, accountId, eventType, severity, detail.slice(0, 400), new Date().toISOString());
    } catch {
      // Do not crash on audit write failure
    }
  }
}
