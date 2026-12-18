import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  INITIAL_ERAS,
  INITIAL_HISTORICAL_EVENTS,
  INITIAL_LORE_ENTRIES,
  INITIAL_LORE_RELATIONS,
} from '../src/lore/loreCatalog';
import { CANON_STORYLINE_CATALOG } from '../src/story/canonStoryCatalog';
import { createRootCanonTimelineTemplate } from '../src/destiny/destinyCatalog';
import { CANON_1991_EVENTS } from '../src/chronicles1991/canon1991Catalog';

export interface MigrationRecord {
  version: number;
  name: string;
  appliedAt: string;
}

export class MpDatabase {
  readonly db: DatabaseSync;
  readonly dbPath: string;
  readonly appliedMigrations: MigrationRecord[] = [];

  constructor(dbPath?: string) {
    const resolved = dbPath ?? process.env.MP_DB_PATH ?? './data/wizarding_legacy_mp.sqlite';
    this.dbPath = resolved;

    if (resolved !== ':memory:') {
      const abs = path.resolve(process.cwd(), resolved);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      this.db = new DatabaseSync(abs);
    } else {
      this.db = new DatabaseSync(':memory:');
    }

    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');

    this.runMigrations();
  }

  runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback errors after fatal abort
      }
      throw err;
    }
  }

  private runMigrations(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const appliedRows = this.db
      .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC')
      .all() as Array<{ version: number; name: string; applied_at: string }>;
    const appliedVersions = new Set<number>(appliedRows.map((r) => Number(r.version)));

    const migrations: Array<{ version: number; name: string; sql: string; seed?: () => void }> = [
      {
        version: 1,
        name: '001_initial_multiplayer_schema',
        sql: `
          CREATE TABLE IF NOT EXISTS accounts (
            account_id TEXT PRIMARY KEY,
            username TEXT NOT NULL UNIQUE,
            display_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'player',
            created_at TEXT NOT NULL,
            last_login_at TEXT
          );

          CREATE TABLE IF NOT EXISTS user_sessions (
            session_id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            active_character_id TEXT,
            expires_at TEXT NOT NULL,
            revoked_at TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (account_id) REFERENCES accounts(account_id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_sessions_account ON user_sessions(account_id);

          CREATE TABLE IF NOT EXISTS mp_characters (
            character_id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL,
            full_name TEXT NOT NULL,
            nickname TEXT NOT NULL,
            overall_vibe TEXT NOT NULL DEFAULT 'scholar_mystic',
            magic_lineage_label TEXT NOT NULL DEFAULT 'Hòa huyết',
            overall_level INTEGER NOT NULL DEFAULT 1,
            public_summary_json TEXT NOT NULL,
            private_character_json TEXT NOT NULL,
            current_location_id TEXT NOT NULL DEFAULT 'loc_acad_courtyard',
            pos_x REAL NOT NULL DEFAULT 140,
            pos_y REAL NOT NULL DEFAULT 260,
            zone_id TEXT NOT NULL DEFAULT 'zone_loc_acad_courtyard',
            instance_id TEXT NOT NULL DEFAULT 'zone_loc_acad_courtyard#1',
            activity_state TEXT NOT NULL DEFAULT 'idle',
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (account_id) REFERENCES accounts(account_id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_mp_chars_account ON mp_characters(account_id);

          CREATE TABLE IF NOT EXISTS zones_instances (
            instance_id TEXT PRIMARY KEY,
            zone_id TEXT NOT NULL,
            location_id TEXT NOT NULL,
            zone_kind TEXT NOT NULL DEFAULT 'public',
            title TEXT NOT NULL,
            max_capacity INTEGER NOT NULL DEFAULT 12,
            owner_account_id TEXT,
            party_id TEXT,
            event_id TEXT,
            status TEXT NOT NULL DEFAULT 'active',
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_zone_instances_loc ON zones_instances(location_id, zone_kind, status);

          CREATE TABLE IF NOT EXISTS player_presence (
            character_id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL UNIQUE,
            zone_id TEXT NOT NULL,
            instance_id TEXT NOT NULL,
            location_id TEXT NOT NULL,
            pos_x REAL NOT NULL,
            pos_y REAL NOT NULL,
            direction TEXT NOT NULL DEFAULT 'idle',
            activity_state TEXT NOT NULL DEFAULT 'idle',
            anim_state TEXT NOT NULL DEFAULT 'stand',
            online INTEGER NOT NULL DEFAULT 0,
            last_heartbeat_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (account_id) REFERENCES accounts(account_id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_presence_instance ON player_presence(instance_id, online);

          CREATE TABLE IF NOT EXISTS friendships (
            pair_key TEXT PRIMARY KEY,
            user_a_id TEXT NOT NULL,
            user_b_id TEXT NOT NULL,
            status TEXT NOT NULL,
            requester_id TEXT NOT NULL,
            blocked_by_id TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_friendships_users ON friendships(user_a_id, user_b_id);

          CREATE TABLE IF NOT EXISTS parties (
            party_id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            leader_account_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            current_activity TEXT NOT NULL DEFAULT 'Khám phá tự do',
            zone_id TEXT NOT NULL DEFAULT 'zone_loc_acad_courtyard',
            max_members INTEGER NOT NULL DEFAULT 4,
            version INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS party_members (
            party_id TEXT NOT NULL,
            account_id TEXT NOT NULL,
            character_id TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'member',
            joined_at TEXT NOT NULL,
            PRIMARY KEY (party_id, account_id),
            FOREIGN KEY (party_id) REFERENCES parties(party_id) ON DELETE CASCADE
          );

          CREATE TABLE IF NOT EXISTS party_invites (
            invite_id TEXT PRIMARY KEY,
            party_id TEXT NOT NULL,
            from_account_id TEXT NOT NULL,
            to_account_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            created_at TEXT NOT NULL,
            FOREIGN KEY (party_id) REFERENCES parties(party_id) ON DELETE CASCADE
          );

          CREATE TABLE IF NOT EXISTS chat_messages (
            message_id TEXT PRIMARY KEY,
            channel TEXT NOT NULL,
            scope_id TEXT NOT NULL,
            sender_account_id TEXT NOT NULL,
            sender_character_id TEXT,
            sender_name TEXT NOT NULL,
            recipient_account_id TEXT,
            content TEXT NOT NULL,
            filtered INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_chat_channel_scope ON chat_messages(channel, scope_id, created_at);

          CREATE TABLE IF NOT EXISTS chat_reports (
            report_id TEXT PRIMARY KEY,
            reporter_account_id TEXT NOT NULL,
            target_account_id TEXT NOT NULL,
            message_id TEXT NOT NULL,
            reason TEXT NOT NULL,
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS notifications (
            notification_id TEXT PRIMARY KEY,
            recipient_account_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            related_id TEXT,
            is_read INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_account_id, created_at);

          CREATE TABLE IF NOT EXISTS shared_world_state (
            state_key TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );
        `,
      },
      {
        version: 2,
        name: '002_coop_quests_shared_events_idempotency_audit',
        sql: `
          CREATE TABLE IF NOT EXISTS coop_quests (
            quest_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            quest_type TEXT NOT NULL,
            zone_id TEXT NOT NULL,
            min_players INTEGER NOT NULL DEFAULT 1,
            max_players INTEGER NOT NULL DEFAULT 4,
            target_progress INTEGER NOT NULL DEFAULT 100,
            current_progress INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'open',
            reward_points INTEGER NOT NULL DEFAULT 50,
            reward_summary TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS coop_quest_participants (
            quest_id TEXT NOT NULL,
            account_id TEXT NOT NULL,
            character_id TEXT NOT NULL,
            party_id TEXT,
            contribution INTEGER NOT NULL DEFAULT 0,
            reward_claimed INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'active',
            joined_at TEXT NOT NULL,
            PRIMARY KEY (quest_id, account_id),
            FOREIGN KEY (quest_id) REFERENCES coop_quests(quest_id) ON DELETE CASCADE
          );

          CREATE TABLE IF NOT EXISTS shared_events (
            event_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            event_kind TEXT NOT NULL,
            location_id TEXT NOT NULL,
            instance_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            goal_points INTEGER NOT NULL DEFAULT 120,
            current_points INTEGER NOT NULL DEFAULT 0,
            starts_at TEXT NOT NULL,
            ends_at TEXT NOT NULL,
            result_summary TEXT,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS shared_event_contributions (
            event_id TEXT NOT NULL,
            account_id TEXT NOT NULL,
            character_id TEXT NOT NULL,
            points INTEGER NOT NULL DEFAULT 0,
            reward_claimed INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (event_id, account_id),
            FOREIGN KEY (event_id) REFERENCES shared_events(event_id) ON DELETE CASCADE
          );

          CREATE TABLE IF NOT EXISTS idempotency_keys (
            idempotency_key TEXT PRIMARY KEY,
            account_id TEXT NOT NULL,
            action TEXT NOT NULL,
            result_json TEXT NOT NULL,
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS security_audit_logs (
            log_id TEXT PRIMARY KEY,
            account_id TEXT,
            event_type TEXT NOT NULL,
            severity TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_audit_time ON security_audit_logs(created_at);
        `,
        seed: () => this.seedInitialMultiplayerContent(),
      },
      {
        version: 3,
        name: '003_world_lore_timeline_system',
        sql: `
          CREATE TABLE IF NOT EXISTS lore_eras (
            era_id TEXT PRIMARY KEY,
            order_index INTEGER NOT NULL,
            name TEXT NOT NULL,
            era_category TEXT NOT NULL,
            start_time_label TEXT NOT NULL,
            end_time_label TEXT NOT NULL,
            start_year_approx INTEGER NOT NULL,
            end_year_approx INTEGER,
            start_world_minutes INTEGER NOT NULL,
            end_world_minutes INTEGER,
            is_explored_by_default INTEGER NOT NULL DEFAULT 1,
            payload_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_lore_eras_order ON lore_eras(order_index);

          CREATE TABLE IF NOT EXISTS lore_entries (
            entity_id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            sub_type TEXT NOT NULL,
            title TEXT NOT NULL,
            short_summary TEXT NOT NULL,
            body TEXT NOT NULL,
            secret_content TEXT,
            secret_tier TEXT NOT NULL DEFAULT 'public',
            era_id TEXT NOT NULL,
            verification_status TEXT NOT NULL,
            world_scope TEXT NOT NULL DEFAULT 'global',
            linked_location_id TEXT,
            linked_npc_id TEXT,
            linked_group_id TEXT,
            linked_story_event_id TEXT,
            payload_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_lore_entries_cat_era ON lore_entries(category, era_id);
          CREATE INDEX IF NOT EXISTS idx_lore_entries_status_tier ON lore_entries(verification_status, secret_tier);

          CREATE TABLE IF NOT EXISTS lore_events (
            event_id TEXT PRIMARY KEY,
            era_id TEXT NOT NULL,
            title TEXT NOT NULL,
            summary TEXT NOT NULL,
            world_minutes INTEGER NOT NULL,
            location_id TEXT NOT NULL,
            verification_status TEXT NOT NULL,
            truth_state TEXT NOT NULL,
            secret_tier TEXT NOT NULL DEFAULT 'public',
            secret_detail TEXT,
            world_scope TEXT NOT NULL DEFAULT 'global',
            linked_story_event_id TEXT,
            payload_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_lore_events_era_time ON lore_events(era_id, world_minutes);

          CREATE TABLE IF NOT EXISTS lore_relations (
            relation_id TEXT PRIMARY KEY,
            source_entity_id TEXT NOT NULL,
            target_entity_id TEXT NOT NULL,
            relation_type TEXT NOT NULL,
            trust_status TEXT NOT NULL,
            secret_tier TEXT NOT NULL DEFAULT 'public',
            world_scope TEXT NOT NULL DEFAULT 'global',
            payload_json TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_lore_rel_src ON lore_relations(source_entity_id);
          CREATE INDEX IF NOT EXISTS idx_lore_rel_tgt ON lore_relations(target_entity_id);

          CREATE TABLE IF NOT EXISTS lore_revisions (
            revision_id TEXT PRIMARY KEY,
            branch_id TEXT NOT NULL,
            branch_kind TEXT NOT NULL,
            target_type TEXT NOT NULL,
            target_id TEXT NOT NULL,
            actor_account_id TEXT NOT NULL,
            actor_role TEXT NOT NULL,
            actor_name TEXT NOT NULL,
            game_minutes INTEGER NOT NULL,
            impact_scope TEXT NOT NULL,
            previous_state_json TEXT NOT NULL,
            new_state_json TEXT NOT NULL,
            direct_consequence TEXT NOT NULL,
            long_term_consequence TEXT NOT NULL,
            linked_story_event_id TEXT,
            version INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_lore_rev_target ON lore_revisions(target_id, created_at);

          CREATE TABLE IF NOT EXISTS player_lore_discoveries (
            account_id TEXT NOT NULL,
            character_id TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            knowledge_state TEXT NOT NULL,
            verification_score INTEGER NOT NULL DEFAULT 0,
            payload_json TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (account_id, character_id, entity_id)
          );

          CREATE TABLE IF NOT EXISTS lore_audit_logs (
            audit_id TEXT PRIMARY KEY,
            account_id TEXT,
            actor_role TEXT NOT NULL,
            action TEXT NOT NULL,
            target_id TEXT NOT NULL,
            status TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
        `,
        seed: () => this.seedInitialLoreContent(),
      },
      {
        version: 4,
        name: '004_canon_story_branching_consequences',
        sql: `
          CREATE TABLE IF NOT EXISTS canon_storylines_meta (
            storyline_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            category TEXT NOT NULL,
            scope TEXT NOT NULL,
            era_id TEXT NOT NULL,
            canon_status TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS story_progress (
            progress_key TEXT PRIMARY KEY,
            storyline_id TEXT NOT NULL,
            scope TEXT NOT NULL,
            owner_account_id TEXT,
            character_id TEXT,
            status TEXT NOT NULL DEFAULT 'AVAILABLE',
            current_chapter_id TEXT,
            current_scene_id TEXT,
            ending_title TEXT,
            diverged_from_canon INTEGER NOT NULL DEFAULT 0,
            payload_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_story_prog_owner ON story_progress(owner_account_id, character_id);
          CREATE INDEX IF NOT EXISTS idx_story_prog_story ON story_progress(storyline_id, scope);

          CREATE TABLE IF NOT EXISTS story_flags (
            flag_key TEXT PRIMARY KEY,
            scope TEXT NOT NULL,
            owner_account_id TEXT,
            character_id TEXT,
            storyline_id TEXT NOT NULL,
            value_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_story_flags_scope ON story_flags(scope, owner_account_id, character_id);

          CREATE TABLE IF NOT EXISTS story_choice_records (
            record_id TEXT PRIMARY KEY,
            idempotency_key TEXT UNIQUE NOT NULL,
            account_id TEXT NOT NULL,
            character_id TEXT NOT NULL,
            storyline_id TEXT NOT NULL,
            scene_id TEXT NOT NULL,
            choice_id TEXT NOT NULL,
            choice_label TEXT NOT NULL,
            confirmed INTEGER NOT NULL DEFAULT 0,
            diverged INTEGER NOT NULL DEFAULT 0,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_story_choices_char ON story_choice_records(account_id, character_id, created_at);

          CREATE TABLE IF NOT EXISTS consequence_executions (
            execution_id TEXT PRIMARY KEY,
            idempotency_key TEXT UNIQUE NOT NULL,
            account_id TEXT NOT NULL,
            character_id TEXT NOT NULL,
            storyline_id TEXT NOT NULL,
            consequence_id TEXT NOT NULL,
            category TEXT NOT NULL,
            display_state TEXT NOT NULL,
            is_permanent INTEGER NOT NULL DEFAULT 1,
            reversible INTEGER NOT NULL DEFAULT 0,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_story_cons_char ON consequence_executions(account_id, character_id);

          CREATE TABLE IF NOT EXISTS story_audit_logs (
            audit_id TEXT PRIMARY KEY,
            account_id TEXT,
            action TEXT NOT NULL,
            target_id TEXT NOT NULL,
            status TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_story_audit_time ON story_audit_logs(created_at);
        `,
        seed: () => this.seedInitialCanonStorylines(),
      },
      {
        version: 5,
        name: '005_destiny_timeline_multiverse',
        sql: `
          CREATE TABLE IF NOT EXISTS timeline_branches (
            timeline_id TEXT PRIMARY KEY,
            parent_timeline_id TEXT,
            root_timeline_id TEXT NOT NULL,
            timeline_name TEXT NOT NULL,
            timeline_description TEXT NOT NULL,
            origin_event_id TEXT NOT NULL,
            origin_decision_id TEXT NOT NULL,
            divergence_point_summary TEXT NOT NULL,
            divergence_level INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'ACTIVE',
            compatibility_mode TEXT NOT NULL DEFAULT 'CANON_COMPATIBLE',
            ownership_scope TEXT NOT NULL DEFAULT 'PERSONAL',
            owner_account_id TEXT NOT NULL,
            character_id TEXT,
            shared_group_id TEXT,
            participant_ids_json TEXT NOT NULL,
            overrides_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_tl_owner ON timeline_branches(owner_account_id, ownership_scope);
          CREATE INDEX IF NOT EXISTS idx_tl_parent ON timeline_branches(parent_timeline_id);

          CREATE TABLE IF NOT EXISTS timeline_state_deltas (
            delta_id TEXT PRIMARY KEY,
            timeline_id TEXT NOT NULL,
            entity_type TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            field TEXT NOT NULL,
            previous_summary TEXT NOT NULL,
            new_value_summary TEXT NOT NULL,
            cause_decision_id TEXT NOT NULL,
            cause_event_id TEXT NOT NULL,
            actor_account_id TEXT NOT NULL,
            reason TEXT NOT NULL,
            game_minutes INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (timeline_id) REFERENCES timeline_branches(timeline_id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_tl_deltas_tl ON timeline_state_deltas(timeline_id, created_at);

          CREATE TABLE IF NOT EXISTS timeline_decisions (
            decision_id TEXT PRIMARY KEY,
            idempotency_key TEXT UNIQUE NOT NULL,
            timeline_id TEXT NOT NULL,
            account_id TEXT NOT NULL,
            character_id TEXT NOT NULL,
            story_id TEXT NOT NULL,
            tier TEXT NOT NULL,
            choice_id TEXT NOT NULL,
            choice_label TEXT NOT NULL,
            impact_scope TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (timeline_id) REFERENCES timeline_branches(timeline_id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_tl_dec_tl ON timeline_decisions(timeline_id, created_at);

          CREATE TABLE IF NOT EXISTS timeline_snapshots (
            snapshot_id TEXT PRIMARY KEY,
            timeline_id TEXT NOT NULL,
            checksum TEXT NOT NULL,
            label TEXT NOT NULL,
            delta_count INTEGER NOT NULL DEFAULT 0,
            branch_copy_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (timeline_id) REFERENCES timeline_branches(timeline_id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_tl_snaps_tl ON timeline_snapshots(timeline_id, created_at);

          CREATE TABLE IF NOT EXISTS timeline_audit_logs (
            audit_id TEXT PRIMARY KEY,
            account_id TEXT,
            timeline_id TEXT NOT NULL,
            source_decision_id TEXT,
            source_event_id TEXT,
            action TEXT NOT NULL,
            status TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_tl_audit_time ON timeline_audit_logs(created_at);
        `,
        seed: () => this.seedInitialTimelines(),
      },
      {
        version: 6,
        name: '006_past_lives_reincarnation_legacy',
        sql: `
          CREATE TABLE IF NOT EXISTS life_continuities (
            continuity_id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL,
            model TEXT NOT NULL,
            title TEXT NOT NULL,
            lore_explanation TEXT NOT NULL,
            ordered_past_life_ids_json TEXT NOT NULL,
            linked_character_ids_json TEXT NOT NULL,
            is_confirmed INTEGER NOT NULL DEFAULT 0,
            version INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_pl_cont_acc ON life_continuities(account_id);

          CREATE TABLE IF NOT EXISTS past_lives (
            past_life_id TEXT PRIMARY KEY,
            character_id TEXT,
            continuity_id TEXT,
            owner_account_id TEXT NOT NULL,
            full_name TEXT NOT NULL,
            era_id TEXT NOT NULL,
            timeline_id TEXT NOT NULL,
            timeline_relation TEXT NOT NULL DEFAULT 'SAME_TIMELINE',
            status TEXT NOT NULL DEFAULT 'HISTORICAL',
            privacy_scope TEXT NOT NULL DEFAULT 'PRIVATE_OWNER',
            payload_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_pl_owner_scope ON past_lives(owner_account_id, privacy_scope);
          CREATE INDEX IF NOT EXISTS idx_pl_char_tl ON past_lives(character_id, timeline_id);

          CREATE TABLE IF NOT EXISTS past_life_journal_entries (
            entry_id TEXT PRIMARY KEY,
            past_life_id TEXT NOT NULL,
            character_id TEXT,
            owner_account_id TEXT NOT NULL,
            section TEXT NOT NULL,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            era_id TEXT NOT NULL,
            timeline_id TEXT NOT NULL,
            event_category TEXT NOT NULL,
            source_origin TEXT NOT NULL,
            authenticity TEXT NOT NULL,
            is_bookmarked INTEGER NOT NULL DEFAULT 0,
            privacy_scope TEXT NOT NULL DEFAULT 'PRIVATE_OWNER',
            occurred_game_minutes INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (past_life_id) REFERENCES past_lives(past_life_id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_pl_jrnl_life ON past_life_journal_entries(past_life_id, occurred_game_minutes DESC);
          CREATE INDEX IF NOT EXISTS idx_pl_jrnl_owner ON past_life_journal_entries(owner_account_id, era_id, timeline_id);

          CREATE TABLE IF NOT EXISTS cross_life_memories (
            memory_id TEXT PRIMARY KEY,
            owner_account_id TEXT NOT NULL,
            target_character_id TEXT NOT NULL,
            past_life_id TEXT NOT NULL,
            title TEXT NOT NULL,
            state TEXT NOT NULL DEFAULT 'LOCKED',
            authenticity TEXT NOT NULL DEFAULT 'AUTHENTIC',
            timeline_id TEXT NOT NULL,
            privacy_scope TEXT NOT NULL DEFAULT 'PRIVATE_OWNER',
            payload_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_pl_mem_char ON cross_life_memories(owner_account_id, target_character_id, state);

          CREATE TABLE IF NOT EXISTS legacy_records (
            legacy_id TEXT PRIMARY KEY,
            owner_account_id TEXT NOT NULL,
            origin_past_life_id TEXT NOT NULL,
            category TEXT NOT NULL,
            privacy_scope TEXT NOT NULL DEFAULT 'PRIVATE_OWNER',
            access_state TEXT NOT NULL DEFAULT 'ELIGIBLE',
            claimed_by_character_id TEXT,
            timeline_id TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_pl_leg_owner ON legacy_records(owner_account_id, privacy_scope);

          CREATE TABLE IF NOT EXISTS bloodline_records (
            bloodline_id TEXT PRIMARY KEY,
            owner_account_id TEXT NOT NULL,
            family_name TEXT NOT NULL,
            privacy_scope TEXT NOT NULL DEFAULT 'SHARED_FAMILY',
            shared_player_ids_json TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_pl_bld_owner ON bloodline_records(owner_account_id);

          CREATE TABLE IF NOT EXISTS reincarnation_records (
            reincarnation_id TEXT PRIMARY KEY,
            idempotency_key TEXT UNIQUE NOT NULL,
            owner_account_id TEXT NOT NULL,
            previous_character_id TEXT NOT NULL,
            previous_past_life_id TEXT NOT NULL,
            new_character_id TEXT NOT NULL,
            continuity_id TEXT,
            continuity_model TEXT NOT NULL,
            trigger_type TEXT NOT NULL,
            timeline_id TEXT NOT NULL,
            player_confirmed INTEGER NOT NULL DEFAULT 0,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_pl_reinc_owner ON reincarnation_records(owner_account_id, created_at DESC);

          CREATE TABLE IF NOT EXISTS past_life_backups (
            backup_id TEXT PRIMARY KEY,
            owner_account_id TEXT NOT NULL,
            character_id TEXT NOT NULL,
            label TEXT NOT NULL,
            checksum TEXT NOT NULL,
            snapshot_json TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_pl_bak_owner ON past_life_backups(owner_account_id, character_id);

          CREATE TABLE IF NOT EXISTS past_life_audit_logs (
            audit_id TEXT PRIMARY KEY,
            account_id TEXT,
            action TEXT NOT NULL,
            target_id TEXT NOT NULL,
            status TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_pl_audit_time ON past_life_audit_logs(created_at DESC);
        `,
      },
      {
        version: 7,
        name: '007_hogwarts_1991_chronicles',
        sql: `
          CREATE TABLE IF NOT EXISTS chronicles_saves (
            save_id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL,
            character_id TEXT NOT NULL,
            slot_name TEXT NOT NULL,
            phase TEXT NOT NULL,
            house_id TEXT,
            divergence_level INTEGER NOT NULL DEFAULT 0,
            checksum TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_c1991_saves_acc ON chronicles_saves(account_id, updated_at DESC);

          CREATE TABLE IF NOT EXISTS chronicles_canon_events (
            canon_event_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            original_canon_outcome TEXT NOT NULL,
            current_status TEXT NOT NULL DEFAULT 'PENDING',
            modified_summary TEXT,
            timeline_id TEXT NOT NULL DEFAULT 'tl_root_canon_1991',
            divergence_level INTEGER NOT NULL DEFAULT 0,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS chronicles_world_divergence (
            divergence_id TEXT PRIMARY KEY,
            idempotency_key TEXT UNIQUE NOT NULL,
            canon_event_id TEXT NOT NULL,
            account_id TEXT NOT NULL,
            actor_name TEXT NOT NULL,
            intervention_type TEXT NOT NULL,
            cause TEXT NOT NULL,
            consequence TEXT NOT NULL,
            divergence_level INTEGER NOT NULL,
            timeline_id TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_c1991_div_evt ON chronicles_world_divergence(canon_event_id, created_at DESC);

          CREATE TABLE IF NOT EXISTS chronicles_house_points (
            entry_id TEXT PRIMARY KEY,
            idempotency_key TEXT UNIQUE NOT NULL,
            house_id TEXT NOT NULL,
            delta INTEGER NOT NULL,
            reason TEXT NOT NULL,
            awarded_by TEXT NOT NULL,
            valid_event_id TEXT NOT NULL,
            account_id TEXT NOT NULL,
            world_timestamp TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_c1991_hp_house ON chronicles_house_points(house_id, created_at DESC);

          CREATE TABLE IF NOT EXISTS chronicles_audit_logs (
            audit_id TEXT PRIMARY KEY,
            account_id TEXT,
            action TEXT NOT NULL,
            target_id TEXT NOT NULL,
            status TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_c1991_audit_time ON chronicles_audit_logs(created_at DESC);
        `,
        seed: () => this.seedInitialChronicles1991(),
      },
    ];

    for (const mig of migrations) {
      if (!appliedVersions.has(mig.version)) {
        this.runInTransaction(() => {
          this.db.exec(mig.sql);
          if (mig.seed) {
            mig.seed();
          }
          const now = new Date().toISOString();
          this.db
            .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
            .run(mig.version, mig.name, now);
        });
      }
    }

    const finalRows = this.db
      .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC')
      .all() as Array<{ version: number; name: string; applied_at: string }>;
    this.appliedMigrations.length = 0;
    for (const r of finalRows) {
      this.appliedMigrations.push({
        version: Number(r.version),
        name: r.name,
        appliedAt: r.applied_at,
      });
    }
  }

  private seedInitialMultiplayerContent(): void {
    const now = new Date().toISOString();
    const inSevenDays = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const insertQuest = this.db.prepare(`
      INSERT OR IGNORE INTO coop_quests (
        quest_id, title, description, quest_type, zone_id, min_players, max_players,
        target_progress, current_progress, status, reward_points, reward_summary, version, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    insertQuest.run(
      'coop_quest_silver_bell_ritual',
      'Nghi Lễ Cân Bằng Chuông Bạc (Phối hợp)',
      'Cùng các phù thủy khác ổn định dao động ma lực giữa Đại Sảnh Ánh Sao và Tháp Chuông Bạc cùng Hermione & Minh Nhật.',
      'cooperative',
      'zone_loc_acad_great_hall',
      2,
      4,
      100,
      0,
      'open',
      60,
      '+60 Điểm Danh Tiếng Học Viện & Ấn Tín Chuông Bạc',
      now
    );

    insertQuest.run(
      'coop_quest_forbidden_forest_patrol',
      'Tuần Tra Bìa Rừng Cấm Cùng Bác Hagrid',
      'Phối hợp dẫn đường và bảo vệ sinh vật huyền bí lạc đàn quanh Bìa Rừng Cổ Thụ (Hợp tác từ 1–4 người).',
      'party',
      'zone_loc_nat_forest_edge',
      1,
      4,
      80,
      0,
      'open',
      50,
      '+50 Điểm Dũng Cảm & Thiện cảm Hagrid',
      now
    );

    insertQuest.run(
      'coop_quest_duel_tournament',
      'Giao Hữu Đũa Phép Liên Nhà Tại Sân Tập',
      'Tham gia chuỗi thực chiến bùa chú phối hợp dưới sự giám sát của Harry Potter và Giáo sư McGonagall.',
      'competitive',
      'zone_loc_acad_training_yard',
      2,
      6,
      120,
      0,
      'open',
      75,
      '+75 Điểm Thành Tích Đấu Trường & Huy Hiệu Sân Tập',
      now
    );

    const insertEvent = this.db.prepare(`
      INSERT OR IGNORE INTO shared_events (
        event_id, title, description, event_kind, location_id, instance_id,
        status, goal_points, current_points, starts_at, ends_at, result_summary, version, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    insertEvent.run(
      'evt_world_community_starfall',
      'Đêm Mưa Sao Ma Thuật & Gia Cố Kết Giới Quảng Trường',
      'Sự kiện cộng đồng toàn thế giới: Mọi người chơi đóng góp ma lực để ổn định cột đồng hồ đá tại Quảng Trường Thị Trấn Phố Đèn Hổ Phách.',
      'community_crisis',
      'loc_town_square',
      'zone_loc_town_square#event_starfall',
      'active',
      100,
      0,
      now,
      inSevenDays,
      null,
      now
    );

    insertEvent.run(
      'evt_mp_triwizard_lantern_night',
      'Đêm Hoa Đăng Thắp Sáng Hồ Gương Đen',
      'Lễ hội mùa của học viện kết hợp cùng Luna Lovegood: cùng thả đèn ma thuật soi sáng mặt hồ và ghi danh Biên Niên Sử Chung.',
      'seasonal_festival',
      'loc_nat_lake',
      'zone_loc_nat_lake#event_lantern',
      'active',
      80,
      0,
      now,
      inSevenDays,
      null,
      now
    );

    this.db
      .prepare(`
        INSERT OR IGNORE INTO shared_world_state (state_key, payload_json, version, updated_at)
        VALUES (?, ?, 1, ?)
      `)
      .run(
        'global_community_ledger',
        JSON.stringify({
          completedEventIds: [],
          totalCommunityContributions: 0,
          chronicleHighlights: [
            'Hội đồng Học Viện Ánh Trăng Đen mở Cổng Thế Giới Chung cho các phù thủy cùng phiêu lưu.',
          ],
        }),
        now
      );
  }

  private seedInitialLoreContent(): void {
    const now = new Date().toISOString();

    const insertEra = this.db.prepare(`
      INSERT OR IGNORE INTO lore_eras (
        era_id, order_index, name, era_category, start_time_label, end_time_label,
        start_year_approx, end_year_approx, start_world_minutes, end_world_minutes,
        is_explored_by_default, payload_json, version, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const era of INITIAL_ERAS) {
      insertEra.run(
        era.eraId,
        era.orderIndex,
        era.name,
        era.eraCategory,
        era.startTimeLabel,
        era.endTimeLabel,
        era.startYearApprox,
        era.endYearApprox,
        era.startWorldMinutes,
        era.endWorldMinutes,
        era.isExploredByDefault ? 1 : 0,
        JSON.stringify(era),
        era.version,
        now
      );
    }

    const insertEntry = this.db.prepare(`
      INSERT OR IGNORE INTO lore_entries (
        entity_id, category, sub_type, title, short_summary, body, secret_content, secret_tier,
        era_id, verification_status, world_scope, linked_location_id, linked_npc_id,
        linked_group_id, linked_story_event_id, payload_json, version, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const e of INITIAL_LORE_ENTRIES) {
      insertEntry.run(
        e.entityId,
        e.category,
        e.subType,
        e.title,
        e.shortSummary,
        e.body,
        e.secretContent ?? null,
        e.secretTier,
        e.eraId,
        e.verificationStatus,
        e.worldScope,
        e.linkedLocationId ?? null,
        e.linkedNpcId ?? null,
        e.linkedGroupId ?? null,
        e.linkedStoryEventId ?? null,
        JSON.stringify(e),
        e.version,
        e.updatedAt || now
      );
    }

    const insertEvent = this.db.prepare(`
      INSERT OR IGNORE INTO lore_events (
        event_id, era_id, title, summary, world_minutes, location_id,
        verification_status, truth_state, secret_tier, secret_detail,
        world_scope, linked_story_event_id, payload_json, version, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const ev of INITIAL_HISTORICAL_EVENTS) {
      insertEvent.run(
        ev.eventId,
        ev.eraId,
        ev.title,
        ev.summary,
        ev.worldMinutes,
        ev.locationId,
        ev.verificationStatus,
        ev.truthState,
        ev.secretTier,
        ev.secretDetail ?? null,
        ev.worldScope,
        ev.linkedStoryEventId ?? null,
        JSON.stringify(ev),
        ev.version,
        ev.updatedAt || now
      );
    }

    const insertRel = this.db.prepare(`
      INSERT OR IGNORE INTO lore_relations (
        relation_id, source_entity_id, target_entity_id, relation_type,
        trust_status, secret_tier, world_scope, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const rel of INITIAL_LORE_RELATIONS) {
      insertRel.run(
        rel.relationId,
        rel.sourceEntityId,
        rel.targetEntityId,
        rel.relationType,
        rel.trustStatus,
        rel.secretTier,
        rel.worldScope,
        JSON.stringify(rel)
      );
    }
  }

  private seedInitialCanonStorylines(): void {
    const now = new Date().toISOString();
    const insertStory = this.db.prepare(`
      INSERT OR IGNORE INTO canon_storylines_meta (
        storyline_id, title, category, scope, era_id, canon_status, payload_json, version, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    const insertProg = this.db.prepare(`
      INSERT OR IGNORE INTO story_progress (
        progress_key, storyline_id, scope, owner_account_id, character_id,
        status, current_chapter_id, current_scene_id, ending_title, diverged_from_canon,
        payload_json, version, updated_at
      ) VALUES (?, ?, ?, NULL, NULL, 'AVAILABLE', ?, ?, NULL, 0, ?, 1, ?)
    `);

    for (const stl of CANON_STORYLINE_CATALOG) {
      insertStory.run(
        stl.storylineId,
        stl.title,
        stl.category,
        stl.scope,
        stl.eraId,
        stl.canonReference.canonStatus,
        JSON.stringify(stl),
        now
      );

      if (stl.scope === 'WORLD_STORY' || stl.scope === 'SHARED_STORY') {
        const firstChap = stl.chapters[0];
        const firstScene = firstChap?.scenes[0];
        insertProg.run(
          `${stl.scope}:${stl.storylineId}`,
          stl.storylineId,
          stl.scope,
          firstChap?.chapterId ?? null,
          firstScene?.sceneId ?? null,
          JSON.stringify({
            storylineId: stl.storylineId,
            status: 'AVAILABLE',
            activeOutcomeSummary: null,
            divergedFromCanon: false,
            lastChoiceSummary: null,
            contributorCount: 0,
            version: 1,
          }),
          now
        );
      }
    }
  }

  private seedInitialTimelines(): void {
    const now = new Date().toISOString();
    const root = createRootCanonTimelineTemplate('system', now);
    root.ownershipScope = 'WORLD';

    this.db
      .prepare(`
        INSERT OR IGNORE INTO timeline_branches (
          timeline_id, parent_timeline_id, root_timeline_id, timeline_name, timeline_description,
          origin_event_id, origin_decision_id, divergence_point_summary, divergence_level,
          status, compatibility_mode, ownership_scope, owner_account_id, character_id,
          shared_group_id, participant_ids_json, overrides_json, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)
      `)
      .run(
        root.timelineId,
        root.parentTimelineId,
        root.rootTimelineId,
        root.timelineName,
        root.timelineDescription,
        root.originEventId,
        root.originDecisionId,
        root.divergencePointSummary,
        root.divergenceLevel,
        root.status,
        root.compatibilityMode,
        root.ownershipScope,
        root.ownerPlayerId,
        JSON.stringify(root.participantPlayerIds),
        JSON.stringify(root.overrides),
        root.version,
        now,
        now
      );

    this.db
      .prepare(`
        INSERT OR IGNORE INTO timeline_snapshots (
          snapshot_id, timeline_id, checksum, label, delta_count, branch_copy_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        'snap_root_canon_v5',
        root.timelineId,
        'chk_root_1991',
        'Ảnh chụp khởi nguyên Thế Giới Chung (Root Canon)',
        0,
        JSON.stringify(root),
        now
      );
  }

  private seedInitialChronicles1991(): void {
    const now = new Date().toISOString();
    const insertEvt = this.db.prepare(`
      INSERT OR IGNORE INTO chronicles_canon_events (
        canon_event_id, title, original_canon_outcome, current_status, modified_summary,
        timeline_id, divergence_level, version, updated_at
      ) VALUES (?, ?, ?, 'PENDING', NULL, 'tl_root_canon_1991', 0, 1, ?)
    `);
    for (const ev of CANON_1991_EVENTS) {
      insertEvt.run(ev.canonEventId, ev.title, ev.originalOutcome, now);
    }
  }

  close(): void {
    this.db.close();
  }
}

export function assertNoApiKeyLeakInPayload(payload: unknown): void {
  const raw = JSON.stringify(payload ?? {});
  if (
    raw.includes('x-goog-api-key') ||
    raw.includes('wizarding_legacy_api_key') ||
    /AIza[0-9A-Za-z_-]{20,}/.test(raw)
  ) {
    throw new Error('Từ chối dữ liệu: tuyệt đối không truyền Gemini API Key lên máy chủ multiplayer.');
  }
}
