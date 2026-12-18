export const MULTIPLAYER_SCHEMA_VERSION = 1;

export type ZoneKind = 'public' | 'private' | 'party' | 'event';
export type MovementDirection = 'north' | 'south' | 'east' | 'west' | 'idle';
export type PlayerActivityState = 'idle' | 'walking' | 'studying' | 'dueling' | 'questing' | 'chatting';
export type FriendshipStatus = 'pending' | 'accepted' | 'blocked';
export type ChatChannel = 'global' | 'zone' | 'party' | 'dm' | 'system';
export type PartyStatus = 'forming' | 'active' | 'disbanded';
export type CoopQuestType = 'cooperative' | 'party' | 'community' | 'competitive' | 'event';
export type CoopQuestStatus = 'open' | 'active' | 'completed' | 'failed';
export type SharedEventStatus = 'scheduled' | 'active' | 'completed';
export type NotificationKind =
  | 'friend_request'
  | 'friend_accepted'
  | 'dm_message'
  | 'party_invite'
  | 'quest_invite'
  | 'quest_completed'
  | 'shared_event'
  | 'interaction'
  | 'system';

export interface ZoneObstacleRect {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ZoneDefinition {
  zoneId: string;
  locationId: string;
  name: string;
  regionId: string;
  maxCapacity: number;
  supportsMultiplayer: boolean;
  isSecret: boolean;
  bounds: { width: number; height: number };
  spawnPoint: { x: number; y: number };
  obstacles: ZoneObstacleRect[];
  canonNpcHighlights: string[];
}

export interface ZoneInstanceRecord {
  instanceId: string;
  zoneId: string;
  locationId: string;
  zoneKind: ZoneKind;
  title: string;
  maxCapacity: number;
  currentCount: number;
  ownerAccountId: string | null;
  partyId: string | null;
  eventId: string | null;
  status: 'active' | 'closed';
  createdAt: string;
}

export interface AuthAccountSummary {
  accountId: string;
  username: string;
  displayName: string;
  role: 'player' | 'moderator';
  createdAt: string;
  lastLoginAt: string | null;
}

export interface PublicCharacterSummary {
  characterId: string;
  accountId: string;
  ownerUsername: string;
  fullName: string;
  nickname: string;
  overallVibe: string;
  magicLineageLabel: string;
  overallLevel: number;
  currentLocationId: string;
  zoneId: string;
  instanceId: string;
  updatedAt: string;
}

export interface MpCharacterRecord extends PublicCharacterSummary {
  posX: number;
  posY: number;
  activityState: PlayerActivityState;
  version: number;
}

export interface PublicPlayerPresence {
  accountId: string;
  username: string;
  characterId: string;
  displayName: string;
  overallVibe: string;
  overallLevel: number;
  zoneId: string;
  instanceId: string;
  locationId: string;
  posX: number;
  posY: number;
  direction: MovementDirection;
  activityState: PlayerActivityState;
  animState: string;
  online: boolean;
  updatedAt: string;
}

export interface FriendRelationshipRecord {
  pairKey: string;
  otherAccountId: string;
  otherUsername: string;
  otherDisplayName: string;
  status: FriendshipStatus;
  requesterId: string;
  blockedById: string | null;
  online: boolean;
  activeCharacterName: string | null;
  currentLocationId: string | null;
  updatedAt: string;
}

export interface ChatMessageRecord {
  messageId: string;
  channel: ChatChannel;
  scopeId: string;
  senderAccountId: string;
  senderCharacterId: string | null;
  senderName: string;
  recipientAccountId: string | null;
  content: string;
  filtered: boolean;
  createdAt: string;
}

export interface PartyMemberView {
  accountId: string;
  username: string;
  characterId: string;
  characterName: string;
  role: 'leader' | 'member';
  online: boolean;
  locationId: string;
  joinedAt: string;
}

export interface PartyRecordView {
  partyId: string;
  name: string;
  leaderAccountId: string;
  status: PartyStatus;
  currentActivity: string;
  zoneId: string;
  maxMembers: number;
  version: number;
  members: PartyMemberView[];
  createdAt: string;
  updatedAt: string;
}

export interface PartyInviteRecord {
  inviteId: string;
  partyId: string;
  partyName: string;
  fromAccountId: string;
  fromName: string;
  toAccountId: string;
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  createdAt: string;
}

export interface CoopQuestParticipantView {
  accountId: string;
  characterId: string;
  characterName: string;
  partyId: string | null;
  contribution: number;
  rewardClaimed: boolean;
  status: 'active' | 'left' | 'completed';
}

export interface CoopQuestView {
  questId: string;
  title: string;
  description: string;
  questType: CoopQuestType;
  zoneId: string;
  minPlayers: number;
  maxPlayers: number;
  targetProgress: number;
  currentProgress: number;
  status: CoopQuestStatus;
  rewardPoints: number;
  rewardSummary: string;
  version: number;
  participants: CoopQuestParticipantView[];
  updatedAt: string;
}

export interface SharedEventView {
  eventId: string;
  title: string;
  description: string;
  eventKind: string;
  locationId: string;
  instanceId: string;
  status: SharedEventStatus;
  goalPoints: number;
  currentPoints: number;
  startsAt: string;
  endsAt: string;
  resultSummary: string | null;
  version: number;
  contributorCount: number;
  myPoints: number;
  myRewardClaimed: boolean;
}

export interface NotificationRecord {
  notificationId: string;
  recipientAccountId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  relatedId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface HostingCapabilityReport {
  realtimeTransport: 'websocket_ws' | 'unavailable';
  wsEndpointPath: string;
  databaseEngine: string;
  persistenceScope: string;
  schemaVersion: number;
  appliedMigrations: Array<{ version: number; name: string; appliedAt: string }>;
  activeConnections: number;
  maxConnectionsPerInstance: number;
  rateLimitRule: string;
  heartbeatIntervalMs: number;
  limitations: string[];
}

export interface MultiplayerFullSnapshot {
  account: AuthAccountSummary;
  characters: MpCharacterRecord[];
  activeCharacter: MpCharacterRecord | null;
  currentZone: ZoneDefinition | null;
  currentInstance: ZoneInstanceRecord | null;
  availableInstancesInZone: ZoneInstanceRecord[];
  zonePlayers: PublicPlayerPresence[];
  friends: FriendRelationshipRecord[];
  party: PartyRecordView | null;
  partyInvites: PartyInviteRecord[];
  chatMessages: ChatMessageRecord[];
  coopQuests: CoopQuestView[];
  sharedEvents: SharedEventView[];
  notifications: NotificationRecord[];
  unreadNotificationCount: number;
  sharedWorldVersion: number;
}

export type WsClientMessage =
  | { type: 'auth'; token: string; characterId?: string | null }
  | { type: 'ping'; sentAt: number }
  | { type: 'move_coords'; x: number; y: number; direction?: MovementDirection; activityState?: PlayerActivityState }
  | { type: 'travel_zone'; targetLocationId: string; zoneKind?: ZoneKind; partyId?: string | null; instanceId?: string | null }
  | { type: 'chat_send'; channel: ChatChannel; content: string; recipientAccountId?: string | null; scopeId?: string | null }
  | { type: 'player_interact'; targetAccountId: string; action: 'greet' | 'duel_challenge' | 'study_invite' };

export type WsServerMessage =
  | { type: 'auth_ok'; accountId: string; characterId: string | null; instanceId: string | null; serverTime: string }
  | { type: 'auth_error'; code: string; message: string }
  | { type: 'pong'; sentAt: number; serverTimeMs: number }
  | { type: 'zone_snapshot'; instance: ZoneInstanceRecord; players: PublicPlayerPresence[] }
  | { type: 'player_joined'; player: PublicPlayerPresence }
  | { type: 'player_left'; accountId: string; characterId: string; instanceId: string }
  | { type: 'player_moved'; player: PublicPlayerPresence }
  | { type: 'chat_message'; message: ChatMessageRecord }
  | { type: 'notification_new'; notification: NotificationRecord }
  | { type: 'party_updated'; party: PartyRecordView | null }
  | { type: 'quest_updated'; quest: CoopQuestView }
  | { type: 'shared_event_updated'; event: SharedEventView }
  | { type: 'social_updated' }
  | {
      type: 'lore_updated';
      scope: 'shared' | 'discovery';
      entityId: string;
      actorName: string;
      summary: string;
    }
  | {
      type: 'story_updated';
      scope: 'PERSONAL_STORY' | 'SHARED_STORY' | 'WORLD_STORY';
      storylineId: string;
      actorName: string;
      summary: string;
      version: number;
    }
  | {
      type: 'timeline_updated';
      ownershipScope: 'PERSONAL' | 'SHARED' | 'WORLD' | 'SYSTEM';
      timelineId: string;
      timelineName: string;
      action: string;
      actorName: string;
      summary: string;
      version: number;
    }
  | {
      type: 'past_life_updated';
      privacyScope: 'PRIVATE_OWNER' | 'SHARED_FAMILY' | 'PUBLIC_HISTORICAL' | 'WORLD_CANON';
      pastLifeId: string;
      action: string;
      actorName: string;
      summary: string;
      version: number;
    }
  | {
      type: 'chronicles_updated';
      scope: 'house_points' | 'canon_divergence' | 'save_sync';
      actorName: string;
      summary: string;
      version: number;
    }
  | { type: 'error'; code: string; message: string };
