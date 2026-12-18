import crypto from 'node:crypto';
import type {
  AuthAccountSummary,
  ChatChannel,
  ChatMessageRecord,
  CoopQuestView,
  FriendRelationshipRecord,
  MovementDirection,
  MpCharacterRecord,
  MultiplayerFullSnapshot,
  NotificationKind,
  NotificationRecord,
  PartyInviteRecord,
  PartyRecordView,
  PlayerActivityState,
  PublicCharacterSummary,
  PublicPlayerPresence,
  SharedEventView,
  ZoneDefinition,
  ZoneInstanceRecord,
  ZoneKind,
} from '../src/types/multiplayer';
import {
  clampCoordinateToZone,
  DEFAULT_ZONE_CAPACITY,
  getZoneDefinitionByLocationId,
  pointCollidesWithObstacle,
  validateWorldGraphRoute,
} from '../src/multiplayer/mpWorldZones';
import type { MpAuthService } from './mpAuth';
import { assertNoApiKeyLeakInPayload, type MpDatabase } from './mpDatabase';

const MAX_TELEPORT_STEP_PX = 260;
const CHAT_RATE_WINDOW_MS = 8000;
const CHAT_RATE_MAX = 5;
const BANNED_WORDS = ['hack', 'cheat_inject', '<script', 'javascript:', 'dm_spam_bot'];

function makePairKey(a: string, b: string): [string, string, string] {
  return a < b ? [`${a}::${b}`, a, b] : [`${b}::${a}`, b, a];
}

function sanitizeText(raw: string, maxLen: number): string {
  return (typeof raw === 'string' ? raw : '')
    .replace(/[<>`]/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, maxLen);
}

export interface MpEngineResult<T = unknown> {
  ok: boolean;
  status: number;
  error?: string;
  code?: string;
  data?: T;
}

export interface MpBroadcastHook {
  onZoneJoined?: (accountId: string, instanceId: string, presence: PublicPlayerPresence) => void;
  onZoneLeft?: (accountId: string, characterId: string, instanceId: string) => void;
  onPlayerMoved?: (instanceId: string, presence: PublicPlayerPresence) => void;
  onChatMessage?: (message: ChatMessageRecord, recipientAccountIds?: string[]) => void;
  onNotification?: (notification: NotificationRecord) => void;
  onPartyUpdated?: (memberAccountIds: string[], party: PartyRecordView | null) => void;
  onQuestUpdated?: (quest: CoopQuestView) => void;
  onSharedEventUpdated?: (event: SharedEventView) => void;
  onSocialUpdated?: (accountIds: string[]) => void;
}

export class MpEngine {
  private readonly db: MpDatabase;
  private readonly auth: MpAuthService;
  private readonly zoneCapacity: number;
  private readonly chatBuckets = new Map<string, number[]>();
  private hooks: MpBroadcastHook = {};

  constructor(database: MpDatabase, authService: MpAuthService, options?: { zoneCapacity?: number }) {
    this.db = database;
    this.auth = authService;
    this.zoneCapacity = options?.zoneCapacity ?? DEFAULT_ZONE_CAPACITY;
  }

  setBroadcastHooks(hooks: MpBroadcastHook): void {
    this.hooks = hooks;
  }

  // ============================================================================
  // CHARACTERS (PUBLIC VS PRIVATE ISOLATION)
  // ============================================================================

  listMyCharacters(accountId: string): MpCharacterRecord[] {
    const rows = this.db.db
      .prepare(`
        SELECT c.*, a.username
        FROM mp_characters c
        JOIN accounts a ON a.account_id = c.account_id
        WHERE c.account_id = ?
        ORDER BY c.updated_at DESC
      `)
      .all(accountId) as Array<Record<string, unknown>>;

    return rows.map((r) => this.mapCharacterRow(r));
  }

  private mapCharacterRow(r: Record<string, unknown>): MpCharacterRecord {
    return {
      characterId: String(r.character_id),
      accountId: String(r.account_id),
      ownerUsername: String(r.username ?? ''),
      fullName: String(r.full_name),
      nickname: String(r.nickname),
      overallVibe: String(r.overall_vibe),
      magicLineageLabel: String(r.magic_lineage_label),
      overallLevel: Number(r.overall_level),
      currentLocationId: String(r.current_location_id),
      zoneId: String(r.zone_id),
      instanceId: String(r.instance_id),
      posX: Number(r.pos_x),
      posY: Number(r.pos_y),
      activityState: String(r.activity_state) as PlayerActivityState,
      version: Number(r.version),
      updatedAt: String(r.updated_at),
    };
  }

  upsertCharacter(
    accountId: string,
    sessionId: string | null,
    input: {
      characterId?: string;
      fullName: string;
      nickname?: string;
      overallVibe?: string;
      magicLineageLabel?: string;
      overallLevel?: number;
      privateData?: Record<string, unknown>;
    }
  ): MpEngineResult<MpCharacterRecord> {
    try {
      assertNoApiKeyLeakInPayload(input);
    } catch (err) {
      this.auth.logSecurityEvent(accountId, 'API_KEY_LEAK_BLOCKED', 'critical', String(err));
      return { ok: false, status: 400, code: 'SECURITY_VIOLATION', error: err instanceof Error ? err.message : 'Vi phạm bảo mật.' };
    }

    const fullName = sanitizeText(input.fullName, 50);
    if (fullName.length < 2) {
      return { ok: false, status: 400, code: 'INVALID_NAME', error: 'Tên nhân vật phải dài ít nhất 2 ký tự.' };
    }
    const nickname = sanitizeText(input.nickname || fullName, 30) || fullName;
    const vibe = sanitizeText(input.overallVibe || 'scholar_mystic', 40) || 'scholar_mystic';
    const lineage = sanitizeText(input.magicLineageLabel || 'Hòa huyết', 40) || 'Hòa huyết';
    const level = Math.max(1, Math.min(20, Math.round(Number(input.overallLevel) || 1)));
    const now = new Date().toISOString();

    const charId = input.characterId ? sanitizeText(input.characterId, 64) : `char_mp_${crypto.randomUUID().slice(0, 12)}`;

    const existing = this.db.db
      .prepare('SELECT account_id, current_location_id, zone_id, instance_id, pos_x, pos_y, overall_level FROM mp_characters WHERE character_id = ?')
      .get(charId) as
      | {
          account_id: string;
          current_location_id: string;
          zone_id: string;
          instance_id: string;
          pos_x: number;
          pos_y: number;
          overall_level: number;
        }
      | undefined;

    if (existing && existing.account_id !== accountId) {
      this.auth.logSecurityEvent(accountId, 'CHAR_HIJACK_ATTEMPT', 'critical', `Thử ghi đè nhân vật ${charId} của ${existing.account_id}`);
      return { ok: false, status: 403, code: 'FORBIDDEN', error: 'Không được phép chỉnh sửa nhân vật của tài khoản khác.' };
    }

    const privateJson = JSON.stringify(input.privateData ?? {});
    const publicJson = JSON.stringify({
      fullName,
      nickname,
      overallVibe: vibe,
      magicLineageLabel: lineage,
      overallLevel: existing ? existing.overall_level : level,
    });

    const startLoc = existing?.current_location_id ?? 'loc_acad_courtyard';
    const zoneDef = getZoneDefinitionByLocationId(startLoc)!;

    this.db.runInTransaction(() => {
      if (existing) {
        this.db.db
          .prepare(`
            UPDATE mp_characters
            SET full_name = ?, nickname = ?, overall_vibe = ?, magic_lineage_label = ?,
                public_summary_json = ?, private_character_json = ?, version = version + 1, updated_at = ?
            WHERE character_id = ? AND account_id = ?
          `)
          .run(fullName, nickname, vibe, lineage, publicJson, privateJson, now, charId, accountId);
      } else {
        const instance = this.ensurePublicInstanceForLocationTx(startLoc);
        this.db.db
          .prepare(`
            INSERT INTO mp_characters (
              character_id, account_id, full_name, nickname, overall_vibe, magic_lineage_label,
              overall_level, public_summary_json, private_character_json,
              current_location_id, pos_x, pos_y, zone_id, instance_id, activity_state, version, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', 1, ?)
          `)
          .run(
            charId,
            accountId,
            fullName,
            nickname,
            vibe,
            lineage,
            level,
            publicJson,
            privateJson,
            startLoc,
            zoneDef.spawnPoint.x,
            zoneDef.spawnPoint.y,
            zoneDef.zoneId,
            instance.instanceId,
            now
          );
      }

      if (sessionId) {
        this.auth.setSessionActiveCharacter(sessionId, charId);
      }
    });

    const updated = this.listMyCharacters(accountId).find((c) => c.characterId === charId)!;
    return { ok: true, status: 200, data: updated };
  }

  selectActiveCharacter(accountId: string, sessionId: string, characterId: string): MpEngineResult<MpCharacterRecord> {
    const row = this.db.db
      .prepare('SELECT c.*, a.username FROM mp_characters c JOIN accounts a ON a.account_id = c.account_id WHERE c.character_id = ?')
      .get(characterId) as Record<string, unknown> | undefined;
    if (!row) {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Không tìm thấy nhân vật.' };
    }
    if (String(row.account_id) !== accountId) {
      this.auth.logSecurityEvent(accountId, 'CHAR_ACCESS_DENIED', 'warn', `Thử chọn nhân vật ${characterId} không thuộc quyền sở hữu.`);
      return { ok: false, status: 403, code: 'FORBIDDEN', error: 'Bạn không sở hữu nhân vật này.' };
    }

    this.auth.setSessionActiveCharacter(sessionId, characterId);
    const char = this.mapCharacterRow(row);
    this.activatePresence(accountId, char);
    return { ok: true, status: 200, data: char };
  }

  getPublicCharacterProfile(targetAccountId: string): MpEngineResult<{
    account: { accountId: string; username: string; displayName: string };
    character: PublicCharacterSummary | null;
    online: boolean;
  }> {
    const acc = this.db.db
      .prepare('SELECT account_id, username, display_name FROM accounts WHERE account_id = ?')
      .get(targetAccountId) as { account_id: string; username: string; display_name: string } | undefined;
    if (!acc) {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Không tìm thấy người chơi.' };
    }

    const pres = this.db.db
      .prepare('SELECT character_id, online FROM player_presence WHERE account_id = ?')
      .get(targetAccountId) as { character_id: string; online: number } | undefined;

    const charRow = pres?.character_id
      ? (this.db.db
          .prepare('SELECT c.*, a.username FROM mp_characters c JOIN accounts a ON a.account_id = c.account_id WHERE c.character_id = ?')
          .get(pres.character_id) as Record<string, unknown> | undefined)
      : (this.db.db
          .prepare('SELECT c.*, a.username FROM mp_characters c JOIN accounts a ON a.account_id = c.account_id WHERE c.account_id = ? ORDER BY c.updated_at DESC LIMIT 1')
          .get(targetAccountId) as Record<string, unknown> | undefined);

    let publicChar: PublicCharacterSummary | null = null;
    if (charRow) {
      const mapped = this.mapCharacterRow(charRow);
      publicChar = {
        characterId: mapped.characterId,
        accountId: mapped.accountId,
        ownerUsername: mapped.ownerUsername,
        fullName: mapped.fullName,
        nickname: mapped.nickname,
        overallVibe: mapped.overallVibe,
        magicLineageLabel: mapped.magicLineageLabel,
        overallLevel: mapped.overallLevel,
        currentLocationId: mapped.currentLocationId,
        zoneId: mapped.zoneId,
        instanceId: mapped.instanceId,
        updatedAt: mapped.updatedAt,
      };
    }

    return {
      ok: true,
      status: 200,
      data: {
        account: {
          accountId: acc.account_id,
          username: acc.username,
          displayName: acc.display_name,
        },
        character: publicChar,
        online: Boolean(pres?.online),
      },
    };
  }

  getPrivateCharacterData(requesterAccountId: string, characterId: string): MpEngineResult<Record<string, unknown>> {
    const row = this.db.db
      .prepare('SELECT account_id, private_character_json FROM mp_characters WHERE character_id = ?')
      .get(characterId) as { account_id: string; private_character_json: string } | undefined;

    if (!row) {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Không tìm thấy nhân vật.' };
    }
    if (row.account_id !== requesterAccountId) {
      this.auth.logSecurityEvent(
        requesterAccountId,
        'PRIVATE_DATA_READ_BLOCKED',
        'critical',
        `Từ chối đọc dữ liệu riêng tư của nhân vật ${characterId}`
      );
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_PRIVATE_DATA',
        error: 'Từ chối truy cập: không thể đọc bí mật hoặc dữ liệu riêng tư của người chơi khác.',
      };
    }

    try {
      return { ok: true, status: 200, data: JSON.parse(row.private_character_json) as Record<string, unknown> };
    } catch {
      return { ok: true, status: 200, data: {} };
    }
  }

  // ============================================================================
  // ZONES, INSTANCES & PRESENCE
  // ============================================================================

  private ensurePublicInstanceForLocationTx(locationId: string): ZoneInstanceRecord {
    const zoneDef = getZoneDefinitionByLocationId(locationId);
    if (!zoneDef) {
      throw new Error(`Khu vực không hợp lệ: ${locationId}`);
    }
    const existingList = this.db.db
      .prepare(`
        SELECT zi.*, (
          SELECT COUNT(*) FROM player_presence pp
          WHERE pp.instance_id = zi.instance_id AND pp.online = 1
        ) as active_count
        FROM zones_instances zi
        WHERE zi.location_id = ? AND zi.zone_kind = 'public' AND zi.status = 'active'
        ORDER BY zi.created_at ASC
      `)
      .all(locationId) as Array<Record<string, unknown>>;

    for (const row of existingList) {
      const cap = Number(row.max_capacity);
      const cnt = Number(row.active_count);
      if (cnt < cap) {
        return {
          instanceId: String(row.instance_id),
          zoneId: String(row.zone_id),
          locationId: String(row.location_id),
          zoneKind: 'public',
          title: String(row.title),
          maxCapacity: cap,
          currentCount: cnt,
          ownerAccountId: null,
          partyId: null,
          eventId: null,
          status: 'active',
          createdAt: String(row.created_at),
        };
      }
    }

    const shardNumber = existingList.length + 1;
    const instanceId = `${zoneDef.zoneId}#${shardNumber}`;
    const now = new Date().toISOString();
    const title = shardNumber === 1 ? zoneDef.name : `${zoneDef.name} (Phân khu #${shardNumber})`;

    this.db.db
      .prepare(`
        INSERT OR IGNORE INTO zones_instances (
          instance_id, zone_id, location_id, zone_kind, title, max_capacity,
          owner_account_id, party_id, event_id, status, created_at
        ) VALUES (?, ?, ?, 'public', ?, ?, NULL, NULL, NULL, 'active', ?)
      `)
      .run(instanceId, zoneDef.zoneId, locationId, title, this.zoneCapacity, now);

    return {
      instanceId,
      zoneId: zoneDef.zoneId,
      locationId,
      zoneKind: 'public',
      title,
      maxCapacity: this.zoneCapacity,
      currentCount: 0,
      ownerAccountId: null,
      partyId: null,
      eventId: null,
      status: 'active',
      createdAt: now,
    };
  }

  private ensureSpecialInstanceTx(params: {
    locationId: string;
    zoneKind: ZoneKind;
    accountId: string;
    partyId?: string | null;
    eventId?: string | null;
  }): ZoneInstanceRecord {
    if (params.zoneKind === 'public') {
      return this.ensurePublicInstanceForLocationTx(params.locationId);
    }
    const zoneDef = getZoneDefinitionByLocationId(params.locationId);
    if (!zoneDef) {
      throw new Error(`Địa điểm không hợp lệ: ${params.locationId}`);
    }

    const now = new Date().toISOString();
    let instanceId = '';
    let title = '';
    if (params.zoneKind === 'private') {
      instanceId = `${zoneDef.zoneId}#priv_${params.accountId}`;
      title = `${zoneDef.name} (Phòng Riêng)`;
    } else if (params.zoneKind === 'party') {
      if (!params.partyId) throw new Error('Thiếu partyId cho Party Instance.');
      const member = this.db.db
        .prepare('SELECT 1 FROM party_members WHERE party_id = ? AND account_id = ?')
        .get(params.partyId, params.accountId);
      if (!member) throw new Error('Bạn không phải thành viên của nhóm này.');
      instanceId = `${zoneDef.zoneId}#party_${params.partyId}`;
      title = `${zoneDef.name} (Phân Khu Nhóm)`;
    } else {
      const evId = params.eventId || 'shared';
      instanceId = `${zoneDef.zoneId}#event_${evId}`;
      title = `${zoneDef.name} (Sự Kiện Cộng Đồng)`;
    }

    this.db.db
      .prepare(`
        INSERT OR IGNORE INTO zones_instances (
          instance_id, zone_id, location_id, zone_kind, title, max_capacity,
          owner_account_id, party_id, event_id, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
      `)
      .run(
        instanceId,
        zoneDef.zoneId,
        params.locationId,
        params.zoneKind,
        title,
        this.zoneCapacity,
        params.zoneKind === 'private' ? params.accountId : null,
        params.partyId ?? null,
        params.eventId ?? null,
        now
      );

    const row = this.db.db
      .prepare('SELECT * FROM zones_instances WHERE instance_id = ?')
      .get(instanceId) as Record<string, unknown>;

    return {
      instanceId: String(row.instance_id),
      zoneId: String(row.zone_id),
      locationId: String(row.location_id),
      zoneKind: String(row.zone_kind) as ZoneKind,
      title: String(row.title),
      maxCapacity: Number(row.max_capacity),
      currentCount: 0,
      ownerAccountId: row.owner_account_id ? String(row.owner_account_id) : null,
      partyId: row.party_id ? String(row.party_id) : null,
      eventId: row.event_id ? String(row.event_id) : null,
      status: 'active',
      createdAt: String(row.created_at),
    };
  }

  activatePresence(accountId: string, character: MpCharacterRecord): PublicPlayerPresence {
    const now = new Date().toISOString();
    let targetInstanceId = character.instanceId;

    const result = this.db.runInTransaction(() => {
      const existingInst = this.db.db
        .prepare('SELECT instance_id, zone_kind, max_capacity, owner_account_id FROM zones_instances WHERE instance_id = ? AND status = \'active\'')
        .get(targetInstanceId) as { instance_id: string; zone_kind: ZoneKind; max_capacity: number; owner_account_id: string | null } | undefined;

      if (!existingInst) {
        const inst = this.ensurePublicInstanceForLocationTx(character.currentLocationId);
        targetInstanceId = inst.instanceId;
      } else if (existingInst.zone_kind === 'public') {
        const cntRow = this.db.db
          .prepare('SELECT COUNT(*) as cnt FROM player_presence WHERE instance_id = ? AND online = 1 AND account_id != ?')
          .get(existingInst.instance_id, accountId) as { cnt: number };
        if (Number(cntRow.cnt) >= Number(existingInst.max_capacity)) {
          const inst = this.ensurePublicInstanceForLocationTx(character.currentLocationId);
          targetInstanceId = inst.instanceId;
        }
      }

      const prevPres = this.db.db
        .prepare('SELECT instance_id FROM player_presence WHERE account_id = ?')
        .get(accountId) as { instance_id: string } | undefined;

      this.db.db
        .prepare('UPDATE mp_characters SET instance_id = ?, updated_at = ? WHERE character_id = ?')
        .run(targetInstanceId, now, character.characterId);

      this.db.db
        .prepare(`
          INSERT INTO player_presence (
            character_id, account_id, zone_id, instance_id, location_id,
            pos_x, pos_y, direction, activity_state, anim_state, online, last_heartbeat_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'idle', ?, 'stand', 1, ?, ?)
          ON CONFLICT(account_id) DO UPDATE SET
            character_id = excluded.character_id,
            zone_id = excluded.zone_id,
            instance_id = excluded.instance_id,
            location_id = excluded.location_id,
            pos_x = excluded.pos_x,
            pos_y = excluded.pos_y,
            activity_state = excluded.activity_state,
            online = 1,
            last_heartbeat_at = excluded.last_heartbeat_at,
            updated_at = excluded.updated_at
        `)
        .run(
          character.characterId,
          accountId,
          character.zoneId,
          targetInstanceId,
          character.currentLocationId,
          character.posX,
          character.posY,
          character.activityState,
          now,
          now
        );

      return prevPres?.instance_id ?? null;
    });

    const presence = this.getAccountPresence(accountId)!;
    if (result && result !== targetInstanceId) {
      this.hooks.onZoneLeft?.(accountId, character.characterId, result);
    }
    this.hooks.onZoneJoined?.(accountId, targetInstanceId, presence);
    return presence;
  }

  markDisconnected(accountId: string): void {
    try {
      const pres = this.getAccountPresence(accountId);
      const now = new Date().toISOString();
      this.db.db
        .prepare('UPDATE player_presence SET online = 0, updated_at = ? WHERE account_id = ?')
        .run(now, accountId);

      if (pres) {
        this.hooks.onZoneLeft?.(accountId, pres.characterId, pres.instanceId);
      }
    } catch {
      // Ignore late socket close events after database shutdown
    }
  }

  touchHeartbeat(accountId: string): void {
    this.db.db
      .prepare('UPDATE player_presence SET last_heartbeat_at = ?, online = 1 WHERE account_id = ?')
      .run(new Date().toISOString(), accountId);
  }

  getAccountPresence(accountId: string): PublicPlayerPresence | null {
    const row = this.db.db
      .prepare(`
        SELECT pp.*, a.username, c.full_name, c.overall_vibe, c.overall_level
        FROM player_presence pp
        JOIN accounts a ON a.account_id = pp.account_id
        JOIN mp_characters c ON c.character_id = pp.character_id
        WHERE pp.account_id = ?
      `)
      .get(accountId) as Record<string, unknown> | undefined;

    if (!row) return null;
    return this.mapPresenceRow(row);
  }

  getZonePlayers(instanceId: string): PublicPlayerPresence[] {
    const rows = this.db.db
      .prepare(`
        SELECT pp.*, a.username, c.full_name, c.overall_vibe, c.overall_level
        FROM player_presence pp
        JOIN accounts a ON a.account_id = pp.account_id
        JOIN mp_characters c ON c.character_id = pp.character_id
        WHERE pp.instance_id = ? AND pp.online = 1
        ORDER BY c.full_name ASC
      `)
      .all(instanceId) as Array<Record<string, unknown>>;

    return rows.map((r) => this.mapPresenceRow(r));
  }

  getInstanceById(instanceId: string): ZoneInstanceRecord | null {
    const row = this.db.db
      .prepare(`
        SELECT zi.*, (
          SELECT COUNT(*) FROM player_presence pp WHERE pp.instance_id = zi.instance_id AND pp.online = 1
        ) as active_count
        FROM zones_instances zi
        WHERE zi.instance_id = ?
      `)
      .get(instanceId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      instanceId: String(row.instance_id),
      zoneId: String(row.zone_id),
      locationId: String(row.location_id),
      zoneKind: String(row.zone_kind) as ZoneKind,
      title: String(row.title),
      maxCapacity: Number(row.max_capacity),
      currentCount: Number(row.active_count),
      ownerAccountId: row.owner_account_id ? String(row.owner_account_id) : null,
      partyId: row.party_id ? String(row.party_id) : null,
      eventId: row.event_id ? String(row.event_id) : null,
      status: String(row.status) as 'active' | 'closed',
      createdAt: String(row.created_at),
    };
  }

  listInstancesForLocation(locationId: string, accountId: string): ZoneInstanceRecord[] {
    const rows = this.db.db
      .prepare(`
        SELECT zi.*, (
          SELECT COUNT(*) FROM player_presence pp WHERE pp.instance_id = zi.instance_id AND pp.online = 1
        ) as active_count
        FROM zones_instances zi
        WHERE zi.location_id = ? AND zi.status = 'active'
          AND (
            zi.zone_kind = 'public'
            OR zi.zone_kind = 'event'
            OR (zi.zone_kind = 'private' AND zi.owner_account_id = ?)
            OR (zi.zone_kind = 'party' AND zi.party_id IN (SELECT party_id FROM party_members WHERE account_id = ?))
          )
        ORDER BY zi.created_at ASC
      `)
      .all(locationId, accountId, accountId) as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      instanceId: String(row.instance_id),
      zoneId: String(row.zone_id),
      locationId: String(row.location_id),
      zoneKind: String(row.zone_kind) as ZoneKind,
      title: String(row.title),
      maxCapacity: Number(row.max_capacity),
      currentCount: Number(row.active_count),
      ownerAccountId: row.owner_account_id ? String(row.owner_account_id) : null,
      partyId: row.party_id ? String(row.party_id) : null,
      eventId: row.event_id ? String(row.event_id) : null,
      status: 'active',
      createdAt: String(row.created_at),
    }));
  }

  private mapPresenceRow(row: Record<string, unknown>): PublicPlayerPresence {
    return {
      accountId: String(row.account_id),
      username: String(row.username),
      characterId: String(row.character_id),
      displayName: String(row.full_name),
      overallVibe: String(row.overall_vibe),
      overallLevel: Number(row.overall_level),
      zoneId: String(row.zone_id),
      instanceId: String(row.instance_id),
      locationId: String(row.location_id),
      posX: Number(row.pos_x),
      posY: Number(row.pos_y),
      direction: String(row.direction) as MovementDirection,
      activityState: String(row.activity_state) as PlayerActivityState,
      animState: String(row.anim_state),
      online: Boolean(row.online),
      updatedAt: String(row.updated_at),
    };
  }

  // ============================================================================
  // MOVEMENT & ZONE TRAVEL (SERVER-AUTHORITATIVE + ANTI-CHEAT)
  // ============================================================================

  moveCoordinates(
    accountId: string,
    input: { x: number; y: number; direction?: MovementDirection; activityState?: PlayerActivityState }
  ): MpEngineResult<PublicPlayerPresence> {
    const pres = this.getAccountPresence(accountId);
    if (!pres) {
      return { ok: false, status: 400, code: 'NO_ACTIVE_CHARACTER', error: 'Hãy chọn nhân vật trước khi di chuyển.' };
    }
    if (typeof input.x !== 'number' || typeof input.y !== 'number' || !Number.isFinite(input.x) || !Number.isFinite(input.y)) {
      return { ok: false, status: 400, code: 'INVALID_COORDS', error: 'Tọa độ di chuyển không hợp lệ.' };
    }

    const zoneDef = getZoneDefinitionByLocationId(pres.locationId);
    if (!zoneDef) {
      return { ok: false, status: 400, code: 'INVALID_ZONE', error: 'Khu vực hiện tại không hỗ trợ tọa độ.' };
    }

    // Kiểm tra biên bản đồ trước khi clamp (chống gửi tọa độ giả ngoài biên cực lớn)
    if (input.x < 0 || input.x > zoneDef.bounds.width || input.y < 0 || input.y > zoneDef.bounds.height) {
      this.auth.logSecurityEvent(accountId, 'OUT_OF_BOUNDS_MOVE', 'warn', `Tọa độ ngoài biên: (${input.x}, ${input.y}) tại ${pres.locationId}`);
      return { ok: false, status: 400, code: 'OUT_OF_BOUNDS', error: 'Không thể di chuyển ra ngoài ranh giới khu vực.' };
    }

    const clamped = clampCoordinateToZone(input.x, input.y, zoneDef.bounds);
    const dist = Math.hypot(clamped.x - pres.posX, clamped.y - pres.posY);
    if (dist > MAX_TELEPORT_STEP_PX) {
      this.auth.logSecurityEvent(
        accountId,
        'ANTI_CHEAT_TELEPORT',
        'warn',
        `Từ chối bước nhảy bất thường ${Math.round(dist)}px tại ${pres.locationId}`
      );
      return {
        ok: false,
        status: 400,
        code: 'SPEED_LIMIT_EXCEEDED',
        error: `Từ chối dịch chuyển bất thường (${Math.round(dist)}px vượt giới hạn bước ${MAX_TELEPORT_STEP_PX}px).`,
      };
    }

    const obstacle = pointCollidesWithObstacle(clamped.x, clamped.y, zoneDef.obstacles, 12);
    if (obstacle) {
      return {
        ok: false,
        status: 400,
        code: 'OBSTACLE_COLLISION',
        error: `Vướng vật cản: ${obstacle.label}.`,
      };
    }

    const dir: MovementDirection = input.direction ?? (Math.abs(clamped.x - pres.posX) >= Math.abs(clamped.y - pres.posY)
      ? clamped.x >= pres.posX
        ? 'east'
        : 'west'
      : clamped.y >= pres.posY
      ? 'south'
      : 'north');
    const act: PlayerActivityState = input.activityState ?? 'walking';
    const animState = act === 'walking' ? `walk_${dir}` : 'stand';
    const now = new Date().toISOString();

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(`
          UPDATE mp_characters
          SET pos_x = ?, pos_y = ?, activity_state = ?, updated_at = ?
          WHERE character_id = ? AND account_id = ?
        `)
        .run(clamped.x, clamped.y, act, now, pres.characterId, accountId);

      this.db.db
        .prepare(`
          UPDATE player_presence
          SET pos_x = ?, pos_y = ?, direction = ?, activity_state = ?, anim_state = ?, updated_at = ?
          WHERE account_id = ?
        `)
        .run(clamped.x, clamped.y, dir, act, animState, now, accountId);
    });

    const updated = this.getAccountPresence(accountId)!;
    this.hooks.onPlayerMoved?.(updated.instanceId, updated);
    return { ok: true, status: 200, data: updated };
  }

  travelToZone(
    accountId: string,
    input: {
      targetLocationId: string;
      zoneKind?: ZoneKind;
      partyId?: string | null;
      eventId?: string | null;
      specificInstanceId?: string | null;
    }
  ): MpEngineResult<{ presence: PublicPlayerPresence; instance: ZoneInstanceRecord; players: PublicPlayerPresence[] }> {
    const pres = this.getAccountPresence(accountId);
    if (!pres) {
      return { ok: false, status: 400, code: 'NO_ACTIVE_CHARACTER', error: 'Hãy chọn nhân vật trước khi di chuyển khu vực.' };
    }

    const routeCheck = validateWorldGraphRoute(pres.locationId, input.targetLocationId, false);
    if (!routeCheck.valid) {
      this.auth.logSecurityEvent(
        accountId,
        'INVALID_ZONE_TRAVEL',
        'warn',
        `Thử di chuyển bất hợp lệ từ ${pres.locationId} tới ${input.targetLocationId}: ${routeCheck.reason}`
      );
      return { ok: false, status: 400, code: 'INVALID_ROUTE', error: routeCheck.reason || 'Tuyến đường không hợp lệ.' };
    }

    const zoneDef = getZoneDefinitionByLocationId(input.targetLocationId);
    if (!zoneDef) {
      return { ok: false, status: 400, code: 'ZONE_NOT_FOUND', error: 'Khu vực đích không tồn tại.' };
    }

    const oldInstanceId = pres.instanceId;
    const now = new Date().toISOString();

    let targetInstance: ZoneInstanceRecord;
    try {
      targetInstance = this.db.runInTransaction(() => {
        let inst: ZoneInstanceRecord;
        if (input.specificInstanceId) {
          const found = this.getInstanceById(input.specificInstanceId);
          if (!found || found.locationId !== input.targetLocationId || found.status !== 'active') {
            throw new Error('Phân khu được chọn không tồn tại hoặc đã đóng.');
          }
          if (found.zoneKind === 'private' && found.ownerAccountId !== accountId) {
            throw new Error('Không thể vào phòng riêng của người chơi khác.');
          }
          if (found.zoneKind === 'party' && found.partyId) {
            const mem = this.db.db
              .prepare('SELECT 1 FROM party_members WHERE party_id = ? AND account_id = ?')
              .get(found.partyId, accountId);
            if (!mem) throw new Error('Chỉ thành viên nhóm mới được vào phân khu này.');
          }
          if (found.currentCount >= found.maxCapacity && found.instanceId !== oldInstanceId) {
            throw new Error('Phân khu này đã đầy.');
          }
          inst = found;
        } else {
          inst = this.ensureSpecialInstanceTx({
            locationId: input.targetLocationId,
            zoneKind: input.zoneKind ?? 'public',
            accountId,
            partyId: input.partyId,
            eventId: input.eventId,
          });
        }

        const spawnX = input.targetLocationId === pres.locationId ? pres.posX : zoneDef.spawnPoint.x;
        const spawnY = input.targetLocationId === pres.locationId ? pres.posY : zoneDef.spawnPoint.y;

        this.db.db
          .prepare(`
            UPDATE mp_characters
            SET current_location_id = ?, zone_id = ?, instance_id = ?, pos_x = ?, pos_y = ?, activity_state = 'idle', updated_at = ?
            WHERE character_id = ? AND account_id = ?
          `)
          .run(input.targetLocationId, zoneDef.zoneId, inst.instanceId, spawnX, spawnY, now, pres.characterId, accountId);

        this.db.db
          .prepare(`
            UPDATE player_presence
            SET location_id = ?, zone_id = ?, instance_id = ?, pos_x = ?, pos_y = ?, direction = 'idle', activity_state = 'idle', anim_state = 'stand', updated_at = ?
            WHERE account_id = ?
          `)
          .run(input.targetLocationId, zoneDef.zoneId, inst.instanceId, spawnX, spawnY, now, accountId);

        return inst;
      });
    } catch (err) {
      return { ok: false, status: 403, code: 'ZONE_TRAVEL_DENIED', error: err instanceof Error ? err.message : 'Không thể chuyển khu vực.' };
    }

    const updatedPres = this.getAccountPresence(accountId)!;
    const refreshedInst = this.getInstanceById(targetInstance.instanceId)!;
    const players = this.getZonePlayers(targetInstance.instanceId);

    if (oldInstanceId !== targetInstance.instanceId) {
      this.hooks.onZoneLeft?.(accountId, updatedPres.characterId, oldInstanceId);
      this.hooks.onZoneJoined?.(accountId, targetInstance.instanceId, updatedPres);
    }

    return {
      ok: true,
      status: 200,
      data: {
        presence: updatedPres,
        instance: refreshedInst,
        players,
      },
    };
  }

  // ============================================================================
  // FRIENDSHIPS, BLOCKING & PLAYER INTERACTIONS
  // ============================================================================

  private isBlockedBetween(a: string, b: string): { blocked: boolean; blockedById: string | null } {
    const [pairKey] = makePairKey(a, b);
    const row = this.db.db
      .prepare('SELECT status, blocked_by_id FROM friendships WHERE pair_key = ?')
      .get(pairKey) as { status: string; blocked_by_id: string | null } | undefined;
    if (row && row.status === 'blocked') {
      return { blocked: true, blockedById: row.blocked_by_id };
    }
    return { blocked: false, blockedById: null };
  }

  listFriends(accountId: string): FriendRelationshipRecord[] {
    const rows = this.db.db
      .prepare(`
        SELECT f.*,
               CASE WHEN f.user_a_id = ? THEN f.user_b_id ELSE f.user_a_id END as other_id
        FROM friendships f
        WHERE f.user_a_id = ? OR f.user_b_id = ?
        ORDER BY f.updated_at DESC
      `)
      .all(accountId, accountId, accountId) as Array<Record<string, unknown>>;

    const out: FriendRelationshipRecord[] = [];
    for (const r of rows) {
      const otherId = String(r.other_id);
      const acc = this.db.db
        .prepare('SELECT username, display_name FROM accounts WHERE account_id = ?')
        .get(otherId) as { username: string; display_name: string } | undefined;
      if (!acc) continue;

      const pres = this.db.db
        .prepare(`
          SELECT pp.online, pp.location_id, c.full_name
          FROM player_presence pp
          JOIN mp_characters c ON c.character_id = pp.character_id
          WHERE pp.account_id = ?
        `)
        .get(otherId) as { online: number; location_id: string; full_name: string } | undefined;

      const blockedById = r.blocked_by_id ? String(r.blocked_by_id) : null;
      // Nếu người kia chặn mình thì ẩn trạng thái online của họ
      const hideOnline = r.status === 'blocked' && blockedById !== accountId;

      out.push({
        pairKey: String(r.pair_key),
        otherAccountId: otherId,
        otherUsername: acc.username,
        otherDisplayName: acc.display_name,
        status: String(r.status) as 'pending' | 'accepted' | 'blocked',
        requesterId: String(r.requester_id),
        blockedById,
        online: hideOnline ? false : Boolean(pres?.online),
        activeCharacterName: hideOnline ? null : pres?.full_name ?? null,
        currentLocationId: hideOnline ? null : pres?.location_id ?? null,
        updatedAt: String(r.updated_at),
      });
    }
    return out;
  }

  sendFriendRequest(fromAccountId: string, targetAccountOrUsername: string): MpEngineResult<{ status: string }> {
    const targetAcc = this.resolveTargetAccount(targetAccountOrUsername);
    if (!targetAcc) {
      return { ok: false, status: 404, code: 'USER_NOT_FOUND', error: 'Không tìm thấy tài khoản người chơi này.' };
    }
    if (targetAcc.accountId === fromAccountId) {
      return { ok: false, status: 400, code: 'SELF_REQUEST', error: 'Không thể tự gửi lời mời kết bạn cho chính mình.' };
    }

    const [pairKey, userA, userB] = makePairKey(fromAccountId, targetAcc.accountId);
    const existing = this.db.db
      .prepare('SELECT status, requester_id FROM friendships WHERE pair_key = ?')
      .get(pairKey) as { status: string; requester_id: string } | undefined;

    if (existing?.status === 'blocked') {
      return { ok: false, status: 403, code: 'BLOCKED', error: 'Không thể kết bạn vì đã có trạng thái chặn giữa hai tài khoản.' };
    }
    if (existing?.status === 'accepted') {
      return { ok: false, status: 400, code: 'ALREADY_FRIENDS', error: 'Hai người đã là bạn bè.' };
    }

    const now = new Date().toISOString();
    const sender = this.getAccountSummary(fromAccountId)!;

    this.db.runInTransaction(() => {
      if (existing?.status === 'pending' && existing.requester_id === targetAcc.accountId) {
        this.db.db
          .prepare('UPDATE friendships SET status = \'accepted\', updated_at = ? WHERE pair_key = ?')
          .run(now, pairKey);
      } else {
        this.db.db
          .prepare(`
            INSERT INTO friendships (pair_key, user_a_id, user_b_id, status, requester_id, blocked_by_id, created_at, updated_at)
            VALUES (?, ?, ?, 'pending', ?, NULL, ?, ?)
            ON CONFLICT(pair_key) DO UPDATE SET status = 'pending', requester_id = excluded.requester_id, updated_at = excluded.updated_at
          `)
          .run(pairKey, userA, userB, fromAccountId, now, now);
      }
    });

    const isAutoAccepted = existing?.status === 'pending' && existing.requester_id === targetAcc.accountId;
    this.createNotification(
      targetAcc.accountId,
      isAutoAccepted ? 'friend_accepted' : 'friend_request',
      isAutoAccepted ? 'Đã trở thành bạn bè' : 'Lời mời kết bạn mới',
      isAutoAccepted
        ? `${sender.displayName} (@${sender.username}) đã đồng ý kết bạn.`
        : `${sender.displayName} (@${sender.username}) muốn kết bạn với bạn.`,
      fromAccountId
    );
    this.hooks.onSocialUpdated?.([fromAccountId, targetAcc.accountId]);
    return { ok: true, status: 200, data: { status: isAutoAccepted ? 'accepted' : 'pending' } };
  }

  respondFriendRequest(accountId: string, otherAccountId: string, accept: boolean): MpEngineResult<void> {
    const [pairKey] = makePairKey(accountId, otherAccountId);
    const row = this.db.db
      .prepare('SELECT status, requester_id FROM friendships WHERE pair_key = ?')
      .get(pairKey) as { status: string; requester_id: string } | undefined;

    if (!row || row.status !== 'pending') {
      return { ok: false, status: 404, code: 'REQUEST_NOT_FOUND', error: 'Không có lời mời kết bạn đang chờ.' };
    }
    if (row.requester_id === accountId) {
      return { ok: false, status: 403, code: 'NOT_RECIPIENT', error: 'Chỉ người nhận lời mời mới có thể chấp nhận hoặc từ chối.' };
    }

    const now = new Date().toISOString();
    if (accept) {
      this.db.db.prepare('UPDATE friendships SET status = \'accepted\', updated_at = ? WHERE pair_key = ?').run(now, pairKey);
      const me = this.getAccountSummary(accountId)!;
      this.createNotification(
        otherAccountId,
        'friend_accepted',
        'Kết bạn thành công',
        `${me.displayName} đã chấp nhận lời mời kết bạn của bạn.`,
        accountId
      );
    } else {
      this.db.db.prepare('DELETE FROM friendships WHERE pair_key = ?').run(pairKey);
    }

    this.hooks.onSocialUpdated?.([accountId, otherAccountId]);
    return { ok: true, status: 200 };
  }

  removeFriend(accountId: string, otherAccountId: string): MpEngineResult<void> {
    const [pairKey] = makePairKey(accountId, otherAccountId);
    this.db.db.prepare('DELETE FROM friendships WHERE pair_key = ? AND status != \'blocked\'').run(pairKey);
    this.hooks.onSocialUpdated?.([accountId, otherAccountId]);
    return { ok: true, status: 200 };
  }

  blockPlayer(accountId: string, targetAccountId: string): MpEngineResult<void> {
    if (accountId === targetAccountId) {
      return { ok: false, status: 400, code: 'SELF_BLOCK', error: 'Không thể tự chặn chính mình.' };
    }
    const target = this.getAccountSummary(targetAccountId);
    if (!target) {
      return { ok: false, status: 404, code: 'USER_NOT_FOUND', error: 'Không tìm thấy người chơi.' };
    }
    const [pairKey, userA, userB] = makePairKey(accountId, targetAccountId);
    const now = new Date().toISOString();

    this.db.db
      .prepare(`
        INSERT INTO friendships (pair_key, user_a_id, user_b_id, status, requester_id, blocked_by_id, created_at, updated_at)
        VALUES (?, ?, ?, 'blocked', ?, ?, ?, ?)
        ON CONFLICT(pair_key) DO UPDATE SET status = 'blocked', blocked_by_id = excluded.blocked_by_id, updated_at = excluded.updated_at
      `)
      .run(pairKey, userA, userB, accountId, accountId, now, now);

    this.hooks.onSocialUpdated?.([accountId, targetAccountId]);
    return { ok: true, status: 200 };
  }

  unblockPlayer(accountId: string, targetAccountId: string): MpEngineResult<void> {
    const [pairKey] = makePairKey(accountId, targetAccountId);
    const row = this.db.db
      .prepare('SELECT status, blocked_by_id FROM friendships WHERE pair_key = ?')
      .get(pairKey) as { status: string; blocked_by_id: string | null } | undefined;

    if (!row || row.status !== 'blocked') {
      return { ok: false, status: 404, error: 'Không có trạng thái chặn.' };
    }
    if (row.blocked_by_id !== accountId) {
      return { ok: false, status: 403, error: 'Chỉ người thực hiện chặn mới có thể gỡ chặn.' };
    }
    this.db.db.prepare('DELETE FROM friendships WHERE pair_key = ?').run(pairKey);
    this.hooks.onSocialUpdated?.([accountId, targetAccountId]);
    return { ok: true, status: 200 };
  }

  interactWithPlayer(
    accountId: string,
    targetAccountId: string,
    action: 'greet' | 'duel_challenge' | 'study_invite'
  ): MpEngineResult<{ summary: string }> {
    if (accountId === targetAccountId) {
      return { ok: false, status: 400, error: 'Hãy chọn một người chơi khác.' };
    }
    if (this.isBlockedBetween(accountId, targetAccountId).blocked) {
      return { ok: false, status: 403, error: 'Không thể tương tác vì đang có trạng thái chặn.' };
    }

    const me = this.getAccountPresence(accountId);
    const target = this.getAccountPresence(targetAccountId);
    if (!me || !target || !target.online) {
      return { ok: false, status: 400, error: 'Người chơi mục tiêu hiện không trực tuyến.' };
    }
    if (me.instanceId !== target.instanceId) {
      return { ok: false, status: 400, error: 'Hai người chơi phải đứng trong cùng một phân khu để tương tác trực tiếp.' };
    }

    let summary = '';
    if (action === 'greet') {
      summary = `${me.displayName} vẫy đũa phép chào ${target.displayName} một cách lịch thiệp.`;
    } else if (action === 'study_invite') {
      summary = `${me.displayName} rủ ${target.displayName} cùng trao đổi bùa chú và ôn tập.`;
    } else {
      const meRoll = me.overallLevel * 10 + (crypto.randomInt(1, 21));
      const targetRoll = target.overallLevel * 10 + (crypto.randomInt(1, 21));
      const winner = meRoll >= targetRoll ? me.displayName : target.displayName;
      summary = `Tỉ thí giao hữu giữa ${me.displayName} (${meRoll}đ) và ${target.displayName} (${targetRoll}đ) — ${winner} chiếm ưu thế!`;
    }

    const sysMsg = this.insertSystemMessage('zone', me.instanceId, summary);
    this.hooks.onChatMessage?.(sysMsg);
    this.createNotification(targetAccountId, 'interaction', 'Tương tác từ phù thủy cùng khu', summary, accountId);

    return { ok: true, status: 200, data: { summary } };
  }

  // ============================================================================
  // REAL-TIME CHAT (GLOBAL, ZONE, PARTY, DM, SYSTEM)
  // ============================================================================

  sendChatMessage(
    accountId: string,
    input: {
      channel: ChatChannel;
      content: string;
      scopeId?: string | null;
      recipientAccountId?: string | null;
    }
  ): MpEngineResult<ChatMessageRecord> {
    if (input.channel === 'system') {
      this.auth.logSecurityEvent(accountId, 'SYSTEM_CHAT_SPOOF', 'warn', 'Client gửi thông điệp giả danh kênh system.');
      return { ok: false, status: 403, code: 'FORBIDDEN', error: 'Không thể gửi tin nhắn kênh hệ thống.' };
    }

    // Rate limit
    const nowMs = Date.now();
    const bucket = (this.chatBuckets.get(accountId) ?? []).filter((ts) => nowMs - ts < CHAT_RATE_WINDOW_MS);
    if (bucket.length >= CHAT_RATE_MAX) {
      this.auth.logSecurityEvent(accountId, 'CHAT_SPAM_RATE_LIMIT', 'warn', 'Gửi tin nhắn quá nhanh.');
      return { ok: false, status: 429, code: 'RATE_LIMITED', error: 'Bạn nhắn quá nhanh. Vui lòng đợi vài giây.' };
    }
    bucket.push(nowMs);
    this.chatBuckets.set(accountId, bucket);

    const cleaned = sanitizeText(input.content, 400);
    if (!cleaned) {
      return { ok: false, status: 400, code: 'EMPTY_MESSAGE', error: 'Nội dung tin nhắn không được để trống.' };
    }

    let filtered = false;
    let finalContent = cleaned;
    for (const word of BANNED_WORDS) {
      if (finalContent.toLowerCase().includes(word)) {
        filtered = true;
        finalContent = finalContent.replace(new RegExp(word, 'gi'), '***');
      }
    }

    const pres = this.getAccountPresence(accountId);
    const account = this.getAccountSummary(accountId)!;
    const senderName = pres?.displayName || account.displayName;
    const senderCharId = pres?.characterId || null;

    let scopeId = 'global';
    let recipientAccountId: string | null = null;
    let deliveryTargets: string[] | undefined;

    if (input.channel === 'zone') {
      if (!pres) {
        return { ok: false, status: 400, code: 'NO_ZONE', error: 'Bạn cần chọn nhân vật vào khu vực trước khi chat khu vực.' };
      }
      scopeId = pres.instanceId;
    } else if (input.channel === 'party') {
      const party = this.getMyParty(accountId);
      if (!party) {
        return { ok: false, status: 403, code: 'NOT_IN_PARTY', error: 'Bạn chưa tham gia nhóm nào.' };
      }
      scopeId = party.partyId;
      deliveryTargets = party.members.map((m) => m.accountId);
    } else if (input.channel === 'dm') {
      if (!input.recipientAccountId) {
        return { ok: false, status: 400, code: 'MISSING_RECIPIENT', error: 'Thiếu người nhận tin nhắn riêng.' };
      }
      const recipient = this.getAccountSummary(input.recipientAccountId);
      if (!recipient) {
        return { ok: false, status: 404, code: 'USER_NOT_FOUND', error: 'Người nhận không tồn tại.' };
      }
      if (this.isBlockedBetween(accountId, recipient.accountId).blocked) {
        return { ok: false, status: 403, code: 'BLOCKED', error: 'Không thể nhắn tin vì một trong hai người đã chặn nhau.' };
      }
      const [pairKey] = makePairKey(accountId, recipient.accountId);
      scopeId = pairKey;
      recipientAccountId = recipient.accountId;
      deliveryTargets = [accountId, recipient.accountId];
    }

    const message: ChatMessageRecord = {
      messageId: `msg_${crypto.randomUUID().slice(0, 12)}`,
      channel: input.channel,
      scopeId,
      senderAccountId: accountId,
      senderCharacterId: senderCharId,
      senderName,
      recipientAccountId,
      content: finalContent,
      filtered,
      createdAt: new Date(nowMs).toISOString(),
    };

    this.db.db
      .prepare(`
        INSERT INTO chat_messages (
          message_id, channel, scope_id, sender_account_id, sender_character_id,
          sender_name, recipient_account_id, content, filtered, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        message.messageId,
        message.channel,
        message.scopeId,
        message.senderAccountId,
        message.senderCharacterId,
        message.senderName,
        message.recipientAccountId,
        message.content,
        message.filtered ? 1 : 0,
        message.createdAt
      );

    if (input.channel === 'dm' && recipientAccountId) {
      this.createNotification(
        recipientAccountId,
        'dm_message',
        `Tin nhắn riêng từ ${senderName}`,
        finalContent.slice(0, 80),
        message.messageId
      );
    }

    this.hooks.onChatMessage?.(message, deliveryTargets);
    return { ok: true, status: 200, data: message };
  }

  private insertSystemMessage(channel: ChatChannel, scopeId: string, content: string): ChatMessageRecord {
    const msg: ChatMessageRecord = {
      messageId: `sys_${crypto.randomUUID().slice(0, 12)}`,
      channel: 'system',
      scopeId,
      senderAccountId: 'system',
      senderCharacterId: null,
      senderName: 'Hệ Thống Học Viện',
      recipientAccountId: null,
      content,
      filtered: false,
      createdAt: new Date().toISOString(),
    };
    this.db.db
      .prepare(`
        INSERT INTO chat_messages (
          message_id, channel, scope_id, sender_account_id, sender_character_id,
          sender_name, recipient_account_id, content, filtered, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 0, ?)
      `)
      .run(msg.messageId, msg.channel, msg.scopeId, msg.senderAccountId, msg.senderCharacterId, msg.senderName, msg.content, msg.createdAt);
    return msg;
  }

  listAccessibleChatMessages(accountId: string, instanceId: string | null, partyId: string | null): ChatMessageRecord[] {
    const blockedSet = new Set<string>(
      this.listFriends(accountId)
        .filter((f) => f.status === 'blocked')
        .map((f) => f.otherAccountId)
    );

    const rows = this.db.db
      .prepare(`
        SELECT * FROM chat_messages
        WHERE channel = 'global'
           OR (channel IN ('zone', 'system') AND scope_id = ?)
           OR (channel = 'party' AND scope_id = ?)
           OR (channel = 'dm' AND (sender_account_id = ? OR recipient_account_id = ?))
        ORDER BY created_at DESC
        LIMIT 60
      `)
      .all(instanceId ?? '__none__', partyId ?? '__none__', accountId, accountId) as Array<Record<string, unknown>>;

    return rows
      .filter((r) => !blockedSet.has(String(r.sender_account_id)))
      .reverse()
      .map((r) => ({
        messageId: String(r.message_id),
        channel: String(r.channel) as ChatChannel,
        scopeId: String(r.scope_id),
        senderAccountId: String(r.sender_account_id),
        senderCharacterId: r.sender_character_id ? String(r.sender_character_id) : null,
        senderName: String(r.sender_name),
        recipientAccountId: r.recipient_account_id ? String(r.recipient_account_id) : null,
        content: String(r.content),
        filtered: Boolean(r.filtered),
        createdAt: String(r.created_at),
      }));
  }

  reportChatMessage(accountId: string, messageId: string, reason: string): MpEngineResult<void> {
    const msg = this.db.db
      .prepare('SELECT sender_account_id FROM chat_messages WHERE message_id = ?')
      .get(messageId) as { sender_account_id: string } | undefined;
    if (!msg) {
      return { ok: false, status: 404, error: 'Không tìm thấy tin nhắn cần báo cáo.' };
    }
    const cleanReason = sanitizeText(reason, 200) || 'Hành vi hoặc ngôn từ không phù hợp';
    this.db.db
      .prepare(`
        INSERT INTO chat_reports (report_id, reporter_account_id, target_account_id, message_id, reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(`rep_${crypto.randomUUID().slice(0, 12)}`, accountId, msg.sender_account_id, messageId, cleanReason, new Date().toISOString());

    this.auth.logSecurityEvent(accountId, 'CHAT_REPORT', 'info', `Báo cáo tin nhắn ${messageId} của ${msg.sender_account_id}`);
    return { ok: true, status: 200 };
  }

  // ============================================================================
  // PARTY SYSTEM
  // ============================================================================

  getMyParty(accountId: string): PartyRecordView | null {
    const mem = this.db.db
      .prepare(`
        SELECT p.* FROM parties p
        JOIN party_members pm ON pm.party_id = p.party_id
        WHERE pm.account_id = ? AND p.status != 'disbanded'
      `)
      .get(accountId) as Record<string, unknown> | undefined;

    if (!mem) return null;
    return this.getPartyById(String(mem.party_id));
  }

  getPartyById(partyId: string): PartyRecordView | null {
    const p = this.db.db
      .prepare('SELECT * FROM parties WHERE party_id = ? AND status != \'disbanded\'')
      .get(partyId) as Record<string, unknown> | undefined;
    if (!p) return null;

    const memberRows = this.db.db
      .prepare(`
        SELECT pm.*, a.username, c.full_name, c.current_location_id, COALESCE(pp.online, 0) as online
        FROM party_members pm
        JOIN accounts a ON a.account_id = pm.account_id
        JOIN mp_characters c ON c.character_id = pm.character_id
        LEFT JOIN player_presence pp ON pp.account_id = pm.account_id
        WHERE pm.party_id = ?
        ORDER BY pm.joined_at ASC
      `)
      .all(partyId) as Array<Record<string, unknown>>;

    return {
      partyId: String(p.party_id),
      name: String(p.name),
      leaderAccountId: String(p.leader_account_id),
      status: String(p.status) as 'forming' | 'active' | 'disbanded',
      currentActivity: String(p.current_activity),
      zoneId: String(p.zone_id),
      maxMembers: Number(p.max_members),
      version: Number(p.version),
      createdAt: String(p.created_at),
      updatedAt: String(p.updated_at),
      members: memberRows.map((m) => ({
        accountId: String(m.account_id),
        username: String(m.username),
        characterId: String(m.character_id),
        characterName: String(m.full_name),
        role: String(m.role) as 'leader' | 'member',
        online: Boolean(m.online),
        locationId: String(m.current_location_id),
        joinedAt: String(m.joined_at),
      })),
    };
  }

  createParty(accountId: string, name?: string): MpEngineResult<PartyRecordView> {
    if (this.getMyParty(accountId)) {
      return { ok: false, status: 400, code: 'ALREADY_IN_PARTY', error: 'Bạn đang ở trong một nhóm rồi.' };
    }
    const pres = this.getAccountPresence(accountId);
    if (!pres) {
      return { ok: false, status: 400, code: 'NO_ACTIVE_CHARACTER', error: 'Hãy chọn nhân vật trước khi tạo nhóm.' };
    }

    const partyId = `pty_${crypto.randomUUID().slice(0, 12)}`;
    const partyName = sanitizeText(name || `Đội của ${pres.displayName}`, 40) || `Đội của ${pres.displayName}`;
    const now = new Date().toISOString();

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(`
          INSERT INTO parties (party_id, name, leader_account_id, status, current_activity, zone_id, max_members, version, created_at, updated_at)
          VALUES (?, ?, ?, 'active', 'Khám phá & làm nhiệm vụ nhóm', ?, 4, 1, ?, ?)
        `)
        .run(partyId, partyName, accountId, pres.zoneId, now, now);

      this.db.db
        .prepare(`
          INSERT INTO party_members (party_id, account_id, character_id, role, joined_at)
          VALUES (?, ?, ?, 'leader', ?)
        `)
        .run(partyId, accountId, pres.characterId, now);
    });

    const party = this.getPartyById(partyId)!;
    this.hooks.onPartyUpdated?.([accountId], party);
    return { ok: true, status: 200, data: party };
  }

  inviteToParty(accountId: string, targetAccountOrUsername: string): MpEngineResult<PartyInviteRecord> {
    const party = this.getMyParty(accountId);
    if (!party) {
      return { ok: false, status: 400, error: 'Bạn chưa có nhóm.' };
    }
    if (party.leaderAccountId !== accountId) {
      return { ok: false, status: 403, error: 'Chỉ trưởng nhóm mới có quyền mời thành viên.' };
    }
    if (party.members.length >= party.maxMembers) {
      return { ok: false, status: 400, error: 'Nhóm đã đạt số lượng thành viên tối đa.' };
    }

    const target = this.resolveTargetAccount(targetAccountOrUsername);
    if (!target) {
      return { ok: false, status: 404, error: 'Không tìm thấy người chơi.' };
    }
    if (target.accountId === accountId) {
      return { ok: false, status: 400, error: 'Không thể tự mời chính mình.' };
    }
    if (this.isBlockedBetween(accountId, target.accountId).blocked) {
      return { ok: false, status: 403, error: 'Không thể mời do đang chặn nhau.' };
    }
    if (this.getMyParty(target.accountId)) {
      return { ok: false, status: 400, error: 'Người chơi này đã ở trong một nhóm khác.' };
    }

    const inviteId = `pinv_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const sender = this.getAccountSummary(accountId)!;

    this.db.db
      .prepare(`
        INSERT INTO party_invites (invite_id, party_id, from_account_id, to_account_id, status, created_at)
        VALUES (?, ?, ?, ?, 'pending', ?)
      `)
      .run(inviteId, party.partyId, accountId, target.accountId, now);

    const invite: PartyInviteRecord = {
      inviteId,
      partyId: party.partyId,
      partyName: party.name,
      fromAccountId: accountId,
      fromName: sender.displayName,
      toAccountId: target.accountId,
      status: 'pending',
      createdAt: now,
    };

    this.createNotification(
      target.accountId,
      'party_invite',
      'Lời mời vào nhóm',
      `${sender.displayName} mời bạn gia nhập nhóm "${party.name}".`,
      inviteId
    );
    this.hooks.onSocialUpdated?.([target.accountId]);
    return { ok: true, status: 200, data: invite };
  }

  listMyPartyInvites(accountId: string): PartyInviteRecord[] {
    const rows = this.db.db
      .prepare(`
        SELECT pi.*, p.name as party_name, a.display_name as from_name
        FROM party_invites pi
        JOIN parties p ON p.party_id = pi.party_id
        JOIN accounts a ON a.account_id = pi.from_account_id
        WHERE pi.to_account_id = ? AND pi.status = 'pending' AND p.status != 'disbanded'
        ORDER BY pi.created_at DESC
      `)
      .all(accountId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      inviteId: String(r.invite_id),
      partyId: String(r.party_id),
      partyName: String(r.party_name),
      fromAccountId: String(r.from_account_id),
      fromName: String(r.from_name),
      toAccountId: String(r.to_account_id),
      status: 'pending',
      createdAt: String(r.created_at),
    }));
  }

  respondPartyInvite(accountId: string, inviteId: string, accept: boolean): MpEngineResult<PartyRecordView | null> {
    const inv = this.db.db
      .prepare('SELECT * FROM party_invites WHERE invite_id = ?')
      .get(inviteId) as Record<string, unknown> | undefined;
    if (!inv || String(inv.to_account_id) !== accountId || String(inv.status) !== 'pending') {
      return { ok: false, status: 404, error: 'Lời mời không tồn tại hoặc đã hết hạn.' };
    }

    if (!accept) {
      this.db.db.prepare('UPDATE party_invites SET status = \'declined\' WHERE invite_id = ?').run(inviteId);
      this.hooks.onSocialUpdated?.([accountId]);
      return { ok: true, status: 200, data: null };
    }

    if (this.getMyParty(accountId)) {
      return { ok: false, status: 400, error: 'Hãy rời nhóm hiện tại trước khi gia nhập nhóm mới.' };
    }

    const pres = this.getAccountPresence(accountId);
    if (!pres) {
      return { ok: false, status: 400, error: 'Hãy chọn nhân vật trước khi gia nhập nhóm.' };
    }

    const partyId = String(inv.party_id);
    try {
      this.db.runInTransaction(() => {
        const party = this.getPartyById(partyId);
        if (!party) throw new Error('Nhóm đã bị giải tán.');
        if (party.members.length >= party.maxMembers) throw new Error('Nhóm đã đủ thành viên.');

        this.db.db.prepare('UPDATE party_invites SET status = \'accepted\' WHERE invite_id = ?').run(inviteId);
        this.db.db
          .prepare('INSERT INTO party_members (party_id, account_id, character_id, role, joined_at) VALUES (?, ?, ?, \'member\', ?)')
          .run(partyId, accountId, pres.characterId, new Date().toISOString());
        this.db.db
          .prepare('UPDATE parties SET version = version + 1, updated_at = ? WHERE party_id = ?')
          .run(new Date().toISOString(), partyId);
      });
    } catch (err) {
      return { ok: false, status: 400, error: err instanceof Error ? err.message : 'Không thể vào nhóm.' };
    }

    const updatedParty = this.getPartyById(partyId)!;
    this.hooks.onPartyUpdated?.(updatedParty.members.map((m) => m.accountId), updatedParty);
    return { ok: true, status: 200, data: updatedParty };
  }

  leaveParty(accountId: string): MpEngineResult<void> {
    const party = this.getMyParty(accountId);
    if (!party) {
      return { ok: false, status: 400, error: 'Bạn không ở trong nhóm nào.' };
    }

    const oldMemberIds = party.members.map((m) => m.accountId);
    const now = new Date().toISOString();

    this.db.runInTransaction(() => {
      this.db.db
        .prepare('DELETE FROM party_members WHERE party_id = ? AND account_id = ?')
        .run(party.partyId, accountId);

      const remaining = party.members.filter((m) => m.accountId !== accountId);
      if (remaining.length === 0) {
        this.db.db
          .prepare('UPDATE parties SET status = \'disbanded\', version = version + 1, updated_at = ? WHERE party_id = ?')
          .run(now, party.partyId);
      } else {
        if (party.leaderAccountId === accountId) {
          const nextLeader = remaining[0].accountId;
          this.db.db
            .prepare('UPDATE parties SET leader_account_id = ?, version = version + 1, updated_at = ? WHERE party_id = ?')
            .run(nextLeader, now, party.partyId);
          this.db.db
            .prepare('UPDATE party_members SET role = \'leader\' WHERE party_id = ? AND account_id = ?')
            .run(party.partyId, nextLeader);
        } else {
          this.db.db
            .prepare('UPDATE parties SET version = version + 1, updated_at = ? WHERE party_id = ?')
            .run(now, party.partyId);
        }
      }
    });

    const refreshed = this.getPartyById(party.partyId);
    this.hooks.onPartyUpdated?.([accountId], null);
    if (refreshed) {
      this.hooks.onPartyUpdated?.(
        oldMemberIds.filter((id) => id !== accountId),
        refreshed
      );
    }
    return { ok: true, status: 200 };
  }

  transferPartyLeader(accountId: string, newLeaderAccountId: string): MpEngineResult<PartyRecordView> {
    const party = this.getMyParty(accountId);
    if (!party) return { ok: false, status: 404, error: 'Bạn không ở trong nhóm.' };
    if (party.leaderAccountId !== accountId) {
      return { ok: false, status: 403, error: 'Chỉ trưởng nhóm mới có quyền chuyển quyền.' };
    }
    if (!party.members.some((m) => m.accountId === newLeaderAccountId)) {
      return { ok: false, status: 400, error: 'Người được chọn không thuộc nhóm này.' };
    }

    const now = new Date().toISOString();
    this.db.runInTransaction(() => {
      this.db.db
        .prepare('UPDATE parties SET leader_account_id = ?, version = version + 1, updated_at = ? WHERE party_id = ?')
        .run(newLeaderAccountId, now, party.partyId);
      this.db.db.prepare('UPDATE party_members SET role = \'member\' WHERE party_id = ?').run(party.partyId);
      this.db.db
        .prepare('UPDATE party_members SET role = \'leader\' WHERE party_id = ? AND account_id = ?')
        .run(party.partyId, newLeaderAccountId);
    });

    const updated = this.getPartyById(party.partyId)!;
    this.hooks.onPartyUpdated?.(updated.members.map((m) => m.accountId), updated);
    return { ok: true, status: 200, data: updated };
  }

  disbandParty(accountId: string): MpEngineResult<void> {
    const party = this.getMyParty(accountId);
    if (!party) return { ok: false, status: 404, error: 'Không tìm thấy nhóm.' };
    if (party.leaderAccountId !== accountId) {
      return { ok: false, status: 403, error: 'Chỉ trưởng nhóm mới có quyền giải tán nhóm.' };
    }
    const memberIds = party.members.map((m) => m.accountId);
    const now = new Date().toISOString();

    this.db.runInTransaction(() => {
      this.db.db
        .prepare('UPDATE parties SET status = \'disbanded\', version = version + 1, updated_at = ? WHERE party_id = ?')
        .run(now, party.partyId);
      this.db.db.prepare('DELETE FROM party_members WHERE party_id = ?').run(party.partyId);
    });

    this.hooks.onPartyUpdated?.(memberIds, null);
    return { ok: true, status: 200 };
  }

  // ============================================================================
  // COOPERATIVE QUESTS & SHARED EVENTS (TRANSACTION + IDEMPOTENCY)
  // ============================================================================

  listCoopQuests(): CoopQuestView[] {
    const rows = this.db.db
      .prepare('SELECT * FROM coop_quests ORDER BY quest_id ASC')
      .all() as Array<Record<string, unknown>>;

    return rows.map((q) => {
      const partRows = this.db.db
        .prepare(`
          SELECT p.*, c.full_name
          FROM coop_quest_participants p
          JOIN mp_characters c ON c.character_id = p.character_id
          WHERE p.quest_id = ?
        `)
        .all(String(q.quest_id)) as Array<Record<string, unknown>>;

      return {
        questId: String(q.quest_id),
        title: String(q.title),
        description: String(q.description),
        questType: String(q.quest_type) as CoopQuestView['questType'],
        zoneId: String(q.zone_id),
        minPlayers: Number(q.min_players),
        maxPlayers: Number(q.max_players),
        targetProgress: Number(q.target_progress),
        currentProgress: Number(q.current_progress),
        status: String(q.status) as CoopQuestView['status'],
        rewardPoints: Number(q.reward_points),
        rewardSummary: String(q.reward_summary),
        version: Number(q.version),
        updatedAt: String(q.updated_at),
        participants: partRows.map((p) => ({
          accountId: String(p.account_id),
          characterId: String(p.character_id),
          characterName: String(p.full_name),
          partyId: p.party_id ? String(p.party_id) : null,
          contribution: Number(p.contribution),
          rewardClaimed: Boolean(p.reward_claimed),
          status: String(p.status) as 'active' | 'left' | 'completed',
        })),
      };
    });
  }

  joinCoopQuest(accountId: string, questId: string): MpEngineResult<CoopQuestView> {
    const pres = this.getAccountPresence(accountId);
    if (!pres) {
      return { ok: false, status: 400, error: 'Hãy chọn nhân vật trước khi nhận nhiệm vụ phối hợp.' };
    }
    const party = this.getMyParty(accountId);
    const now = new Date().toISOString();

    try {
      this.db.runInTransaction(() => {
        const q = this.db.db.prepare('SELECT * FROM coop_quests WHERE quest_id = ?').get(questId) as Record<string, unknown> | undefined;
        if (!q) throw new Error('Không tìm thấy nhiệm vụ.');
        if (q.status === 'failed') throw new Error('Nhiệm vụ đã thất bại.');

        const activeCount = this.db.db
          .prepare('SELECT COUNT(*) as cnt FROM coop_quest_participants WHERE quest_id = ? AND status = \'active\'')
          .get(questId) as { cnt: number };

        const existing = this.db.db
          .prepare('SELECT status FROM coop_quest_participants WHERE quest_id = ? AND account_id = ?')
          .get(questId, accountId) as { status: string } | undefined;

        if (!existing && Number(activeCount.cnt) >= Number(q.max_players)) {
          throw new Error('Nhiệm vụ đã đủ số người tham gia tối đa.');
        }

        if (existing) {
          this.db.db
            .prepare('UPDATE coop_quest_participants SET status = \'active\', party_id = ?, character_id = ? WHERE quest_id = ? AND account_id = ?')
            .run(party?.partyId ?? null, pres.characterId, questId, accountId);
        } else {
          this.db.db
            .prepare(`
              INSERT INTO coop_quest_participants (quest_id, account_id, character_id, party_id, contribution, reward_claimed, status, joined_at)
              VALUES (?, ?, ?, ?, 0, 0, 'active', ?)
            `)
            .run(questId, accountId, pres.characterId, party?.partyId ?? null, now);
        }

        const newCnt = Number(
          (
            this.db.db
              .prepare('SELECT COUNT(*) as cnt FROM coop_quest_participants WHERE quest_id = ? AND status = \'active\'')
              .get(questId) as { cnt: number }
          ).cnt
        );
        if (q.status === 'open' && newCnt >= Number(q.min_players)) {
          this.db.db
            .prepare('UPDATE coop_quests SET status = \'active\', version = version + 1, updated_at = ? WHERE quest_id = ?')
            .run(now, questId);
        }
      });
    } catch (err) {
      return { ok: false, status: 400, error: err instanceof Error ? err.message : 'Không thể tham gia nhiệm vụ.' };
    }

    const updated = this.listCoopQuests().find((q) => q.questId === questId)!;
    this.hooks.onQuestUpdated?.(updated);
    return { ok: true, status: 200, data: updated };
  }

  contributeCoopQuest(
    accountId: string,
    questId: string,
    amount: number,
    requestId: string
  ): MpEngineResult<{ quest: CoopQuestView; deduplicated: boolean }> {
    const cleanReqId = sanitizeText(requestId, 80);
    if (!cleanReqId) {
      return { ok: false, status: 400, error: 'Thiếu mã requestId chống gửi lặp.' };
    }
    const delta = Math.max(5, Math.min(35, Math.round(Number(amount) || 20)));
    const idemKey = `quest_contrib:${accountId}:${questId}:${cleanReqId}`;
    const now = new Date().toISOString();

    let deduplicated = false;
    try {
      this.db.runInTransaction(() => {
        const seen = this.db.db
          .prepare('SELECT result_json FROM idempotency_keys WHERE idempotency_key = ?')
          .get(idemKey) as { result_json: string } | undefined;
        if (seen) {
          deduplicated = true;
          return;
        }

        const q = this.db.db.prepare('SELECT * FROM coop_quests WHERE quest_id = ?').get(questId) as Record<string, unknown> | undefined;
        if (!q) throw new Error('Không tìm thấy nhiệm vụ.');
        if (q.status === 'completed') throw new Error('Nhiệm vụ đã hoàn thành.');

        const part = this.db.db
          .prepare('SELECT status FROM coop_quest_participants WHERE quest_id = ? AND account_id = ?')
          .get(questId, accountId) as { status: string } | undefined;
        if (!part || part.status !== 'active') {
          throw new Error('Bạn phải tham gia nhiệm vụ trước khi đóng góp.');
        }

        const activeCnt = Number(
          (
            this.db.db
              .prepare('SELECT COUNT(*) as cnt FROM coop_quest_participants WHERE quest_id = ? AND status = \'active\'')
              .get(questId) as { cnt: number }
          ).cnt
        );
        if (activeCnt < Number(q.min_players)) {
          throw new Error(`Nhiệm vụ cần tối thiểu ${q.min_players} người chơi đang tham gia.`);
        }

        const target = Number(q.target_progress);
        const nextProgress = Math.min(target, Number(q.current_progress) + delta);
        const nextStatus = nextProgress >= target ? 'completed' : 'active';

        this.db.db
          .prepare('UPDATE coop_quest_participants SET contribution = contribution + ? WHERE quest_id = ? AND account_id = ?')
          .run(delta, questId, accountId);

        this.db.db
          .prepare('UPDATE coop_quests SET current_progress = ?, status = ?, version = version + 1, updated_at = ? WHERE quest_id = ?')
          .run(nextProgress, nextStatus, now, questId);

        if (nextStatus === 'completed') {
          this.db.db
            .prepare('UPDATE coop_quest_participants SET status = \'completed\' WHERE quest_id = ? AND status = \'active\'')
            .run(questId);
        }

        this.db.db
          .prepare('INSERT INTO idempotency_keys (idempotency_key, account_id, action, result_json, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(idemKey, accountId, 'quest_contrib', JSON.stringify({ delta, nextProgress }), now);
      });
    } catch (err) {
      return { ok: false, status: 400, error: err instanceof Error ? err.message : 'Không thể đóng góp nhiệm vụ.' };
    }

    const updated = this.listCoopQuests().find((q) => q.questId === questId)!;
    if (!deduplicated) {
      this.hooks.onQuestUpdated?.(updated);
      if (updated.status === 'completed') {
        for (const p of updated.participants) {
          this.createNotification(
            p.accountId,
            'quest_completed',
            'Hoàn thành nhiệm vụ phối hợp',
            `"${updated.title}" đã đạt 100%. Bạn có thể nhận phần thưởng!`,
            questId
          );
        }
      }
    }
    return { ok: true, status: 200, data: { quest: updated, deduplicated } };
  }

  claimCoopQuestReward(
    accountId: string,
    questId: string,
    requestId: string
  ): MpEngineResult<{ rewardPoints: number; alreadyClaimed: boolean; quest: CoopQuestView }> {
    const cleanReqId = sanitizeText(requestId, 80);
    if (!cleanReqId) {
      return { ok: false, status: 400, error: 'Thiếu mã requestId chống nhận thưởng trùng.' };
    }
    const idemKey = `quest_claim:${accountId}:${questId}:${cleanReqId}`;
    const now = new Date().toISOString();
    let rewardPoints = 0;
    let alreadyClaimed = false;

    try {
      this.db.runInTransaction(() => {
        const seen = this.db.db
          .prepare('SELECT result_json FROM idempotency_keys WHERE idempotency_key = ?')
          .get(idemKey) as { result_json: string } | undefined;
        if (seen) {
          alreadyClaimed = true;
          return;
        }

        const q = this.db.db.prepare('SELECT * FROM coop_quests WHERE quest_id = ?').get(questId) as Record<string, unknown> | undefined;
        if (!q || q.status !== 'completed') {
          throw new Error('Nhiệm vụ chưa hoàn thành để nhận thưởng.');
        }

        const part = this.db.db
          .prepare('SELECT * FROM coop_quest_participants WHERE quest_id = ? AND account_id = ?')
          .get(questId, accountId) as { contribution: number; reward_claimed: number } | undefined;
        if (!part || Number(part.contribution) <= 0) {
          throw new Error('Chỉ người chơi đã đóng góp vào nhiệm vụ mới được nhận thưởng.');
        }
        if (Number(part.reward_claimed) === 1) {
          alreadyClaimed = true;
          this.auth.logSecurityEvent(accountId, 'DUPLICATE_REWARD_CLAIM', 'warn', `Thử nhận thưởng lại cho nhiệm vụ ${questId}`);
          return;
        }

        rewardPoints = Number(q.reward_points);
        this.db.db
          .prepare('UPDATE coop_quest_participants SET reward_claimed = 1 WHERE quest_id = ? AND account_id = ? AND reward_claimed = 0')
          .run(questId, accountId);

        // Tăng cấp tổng quát nhẹ khi hoàn thành (server authoritative)
        this.db.db
          .prepare('UPDATE mp_characters SET overall_level = MIN(20, overall_level + 1), updated_at = ? WHERE character_id = (SELECT character_id FROM coop_quest_participants WHERE quest_id = ? AND account_id = ?)')
          .run(now, questId, accountId);

        this.db.db
          .prepare('INSERT INTO idempotency_keys (idempotency_key, account_id, action, result_json, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(idemKey, accountId, 'quest_claim', JSON.stringify({ rewardPoints }), now);
      });
    } catch (err) {
      return { ok: false, status: 400, error: err instanceof Error ? err.message : 'Không thể nhận thưởng.' };
    }

    const updated = this.listCoopQuests().find((q) => q.questId === questId)!;
    if (alreadyClaimed && rewardPoints === 0) {
      return {
        ok: false,
        status: 409,
        code: 'REWARD_ALREADY_CLAIMED',
        error: 'Phần thưởng nhiệm vụ này đã được nhận rồi — không thể nhận trùng.',
        data: { rewardPoints: 0, alreadyClaimed: true, quest: updated },
      };
    }

    this.hooks.onQuestUpdated?.(updated);
    return { ok: true, status: 200, data: { rewardPoints, alreadyClaimed: false, quest: updated } };
  }

  leaveCoopQuest(accountId: string, questId: string): MpEngineResult<CoopQuestView> {
    this.db.runInTransaction(() => {
      this.db.db
        .prepare('UPDATE coop_quest_participants SET status = \'left\' WHERE quest_id = ? AND account_id = ? AND status = \'active\'')
        .run(questId, accountId);
    });
    const updated = this.listCoopQuests().find((q) => q.questId === questId);
    if (!updated) return { ok: false, status: 404, error: 'Không tìm thấy nhiệm vụ.' };
    this.hooks.onQuestUpdated?.(updated);
    return { ok: true, status: 200, data: updated };
  }

  listSharedEvents(accountId: string): SharedEventView[] {
    const rows = this.db.db
      .prepare('SELECT * FROM shared_events ORDER BY event_id ASC')
      .all() as Array<Record<string, unknown>>;

    return rows.map((e) => {
      const eventId = String(e.event_id);
      const agg = this.db.db
        .prepare('SELECT COUNT(*) as cnt FROM shared_event_contributions WHERE event_id = ?')
        .get(eventId) as { cnt: number };
      const mine = this.db.db
        .prepare('SELECT points, reward_claimed FROM shared_event_contributions WHERE event_id = ? AND account_id = ?')
        .get(eventId, accountId) as { points: number; reward_claimed: number } | undefined;

      return {
        eventId,
        title: String(e.title),
        description: String(e.description),
        eventKind: String(e.event_kind),
        locationId: String(e.location_id),
        instanceId: String(e.instance_id),
        status: String(e.status) as SharedEventView['status'],
        goalPoints: Number(e.goal_points),
        currentPoints: Number(e.current_points),
        startsAt: String(e.starts_at),
        endsAt: String(e.ends_at),
        resultSummary: e.result_summary ? String(e.result_summary) : null,
        version: Number(e.version),
        contributorCount: Number(agg.cnt),
        myPoints: mine ? Number(mine.points) : 0,
        myRewardClaimed: mine ? Boolean(mine.reward_claimed) : false,
      };
    });
  }

  contributeSharedEvent(
    accountId: string,
    eventId: string,
    points: number,
    requestId: string
  ): MpEngineResult<{ event: SharedEventView; deduplicated: boolean }> {
    const pres = this.getAccountPresence(accountId);
    if (!pres) {
      return { ok: false, status: 400, error: 'Hãy chọn nhân vật trước khi tham gia sự kiện cộng đồng.' };
    }
    const cleanReqId = sanitizeText(requestId, 80);
    if (!cleanReqId) {
      return { ok: false, status: 400, error: 'Thiếu requestId.' };
    }
    const delta = Math.max(5, Math.min(40, Math.round(Number(points) || 25)));
    const idemKey = `event_contrib:${accountId}:${eventId}:${cleanReqId}`;
    const now = new Date().toISOString();
    let deduplicated = false;

    try {
      this.db.runInTransaction(() => {
        const seen = this.db.db
          .prepare('SELECT 1 FROM idempotency_keys WHERE idempotency_key = ?')
          .get(idemKey);
        if (seen) {
          deduplicated = true;
          return;
        }

        const ev = this.db.db.prepare('SELECT * FROM shared_events WHERE event_id = ?').get(eventId) as Record<string, unknown> | undefined;
        if (!ev) throw new Error('Sự kiện cộng đồng không tồn tại.');
        if (ev.status === 'completed') throw new Error('Sự kiện cộng đồng đã kết thúc.');

        const goal = Number(ev.goal_points);
        const nextPoints = Math.min(goal, Number(ev.current_points) + delta);
        const completed = nextPoints >= goal;
        const resultSummary = completed
          ? `Sự kiện "${String(ev.title)}" đã hoàn tất thành công nhờ đóng góp tập thể (${nextPoints}/${goal} điểm)!`
          : null;

        this.db.db
          .prepare(`
            INSERT INTO shared_event_contributions (event_id, account_id, character_id, points, reward_claimed, updated_at)
            VALUES (?, ?, ?, ?, 0, ?)
            ON CONFLICT(event_id, account_id) DO UPDATE SET
              points = points + excluded.points,
              updated_at = excluded.updated_at
          `)
          .run(eventId, accountId, pres.characterId, delta, now);

        this.db.db
          .prepare(`
            UPDATE shared_events
            SET current_points = ?, status = ?, result_summary = COALESCE(?, result_summary), version = version + 1, updated_at = ?
            WHERE event_id = ?
          `)
          .run(nextPoints, completed ? 'completed' : 'active', resultSummary, now, eventId);

        // Cập nhật Shared World Ledger
        const ledgerRow = this.db.db
          .prepare('SELECT payload_json FROM shared_world_state WHERE state_key = \'global_community_ledger\'')
          .get() as { payload_json: string } | undefined;
        if (ledgerRow) {
          const ledger = JSON.parse(ledgerRow.payload_json) as {
            completedEventIds: string[];
            totalCommunityContributions: number;
            chronicleHighlights: string[];
          };
          ledger.totalCommunityContributions = (ledger.totalCommunityContributions || 0) + delta;
          if (completed && !ledger.completedEventIds.includes(eventId)) {
            ledger.completedEventIds.push(eventId);
            if (resultSummary) {
              ledger.chronicleHighlights = [resultSummary, ...ledger.chronicleHighlights].slice(0, 20);
            }
          }
          this.db.db
            .prepare('UPDATE shared_world_state SET payload_json = ?, version = version + 1, updated_at = ? WHERE state_key = \'global_community_ledger\'')
            .run(JSON.stringify(ledger), now);
        }

        this.db.db
          .prepare('INSERT INTO idempotency_keys (idempotency_key, account_id, action, result_json, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(idemKey, accountId, 'event_contrib', JSON.stringify({ delta, nextPoints }), now);
      });
    } catch (err) {
      return { ok: false, status: 400, error: err instanceof Error ? err.message : 'Không thể đóng góp sự kiện.' };
    }

    const updated = this.listSharedEvents(accountId).find((e) => e.eventId === eventId)!;
    if (!deduplicated) {
      this.hooks.onSharedEventUpdated?.(updated);
    }
    return { ok: true, status: 200, data: { event: updated, deduplicated } };
  }

  // ============================================================================
  // NOTIFICATIONS & FULL SNAPSHOT
  // ============================================================================

  createNotification(
    recipientAccountId: string,
    kind: NotificationKind,
    title: string,
    body: string,
    relatedId: string | null = null
  ): NotificationRecord {
    const rec: NotificationRecord = {
      notificationId: `ntf_${crypto.randomUUID().slice(0, 12)}`,
      recipientAccountId,
      kind,
      title: sanitizeText(title, 80),
      body: sanitizeText(body, 220),
      relatedId,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    this.db.db
      .prepare(`
        INSERT INTO notifications (notification_id, recipient_account_id, kind, title, body, related_id, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?)
      `)
      .run(rec.notificationId, rec.recipientAccountId, rec.kind, rec.title, rec.body, rec.relatedId, rec.createdAt);

    this.hooks.onNotification?.(rec);
    return rec;
  }

  listNotifications(accountId: string): NotificationRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM notifications WHERE recipient_account_id = ? ORDER BY created_at DESC LIMIT 40')
      .all(accountId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      notificationId: String(r.notification_id),
      recipientAccountId: String(r.recipient_account_id),
      kind: String(r.kind) as NotificationKind,
      title: String(r.title),
      body: String(r.body),
      relatedId: r.related_id ? String(r.related_id) : null,
      isRead: Boolean(r.is_read),
      createdAt: String(r.created_at),
    }));
  }

  markNotificationRead(accountId: string, notificationId: string): void {
    this.db.db
      .prepare('UPDATE notifications SET is_read = 1 WHERE notification_id = ? AND recipient_account_id = ?')
      .run(notificationId, accountId);
  }

  markAllNotificationsRead(accountId: string): void {
    this.db.db.prepare('UPDATE notifications SET is_read = 1 WHERE recipient_account_id = ?').run(accountId);
  }

  getAccountSummary(accountId: string): AuthAccountSummary | null {
    const r = this.db.db
      .prepare('SELECT account_id, username, display_name, role, created_at, last_login_at FROM accounts WHERE account_id = ?')
      .get(accountId) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      accountId: String(r.account_id),
      username: String(r.username),
      displayName: String(r.display_name),
      role: String(r.role) as 'player' | 'moderator',
      createdAt: String(r.created_at),
      lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
    };
  }

  private resolveTargetAccount(accountIdOrUsername: string): AuthAccountSummary | null {
    const clean = sanitizeText(accountIdOrUsername, 64);
    if (!clean) return null;
    const byId = this.getAccountSummary(clean);
    if (byId) return byId;
    const r = this.db.db
      .prepare('SELECT account_id, username, display_name, role, created_at, last_login_at FROM accounts WHERE username = ?')
      .get(clean.toLowerCase()) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      accountId: String(r.account_id),
      username: String(r.username),
      displayName: String(r.display_name),
      role: String(r.role) as 'player' | 'moderator',
      createdAt: String(r.created_at),
      lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
    };
  }

  getSharedWorldVersion(): number {
    const r = this.db.db
      .prepare('SELECT version FROM shared_world_state WHERE state_key = \'global_community_ledger\'')
      .get() as { version: number } | undefined;
    return r ? Number(r.version) : 1;
  }

  getFullSnapshot(accountId: string, activeCharacterId: string | null): MultiplayerFullSnapshot | null {
    const account = this.getAccountSummary(accountId);
    if (!account) return null;
    const characters = this.listMyCharacters(accountId);
    const activeCharacter =
      (activeCharacterId ? characters.find((c) => c.characterId === activeCharacterId) : null) ??
      characters[0] ??
      null;

    if (activeCharacter) {
      this.activatePresence(accountId, activeCharacter);
    }

    const pres = this.getAccountPresence(accountId);
    const currentZone: ZoneDefinition | null = pres
      ? getZoneDefinitionByLocationId(pres.locationId)
      : null;
    const currentInstance = pres ? this.getInstanceById(pres.instanceId) : null;
    const availableInstancesInZone = pres
      ? this.listInstancesForLocation(pres.locationId, accountId)
      : [];
    const zonePlayers = pres ? this.getZonePlayers(pres.instanceId) : [];
    const party = this.getMyParty(accountId);
    const notifications = this.listNotifications(accountId);

    return {
      account,
      characters,
      activeCharacter,
      currentZone,
      currentInstance,
      availableInstancesInZone,
      zonePlayers,
      friends: this.listFriends(accountId),
      party,
      partyInvites: this.listMyPartyInvites(accountId),
      chatMessages: this.listAccessibleChatMessages(
        accountId,
        pres?.instanceId ?? null,
        party?.partyId ?? null
      ),
      coopQuests: this.listCoopQuests(),
      sharedEvents: this.listSharedEvents(accountId),
      notifications,
      unreadNotificationCount: notifications.filter((n) => !n.isRead).length,
      sharedWorldVersion: this.getSharedWorldVersion(),
    };
  }
}
