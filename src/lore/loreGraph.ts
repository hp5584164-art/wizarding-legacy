import { LORE_RELATION_LABELS } from './loreCatalog';
import type {
  HistoricalEventRecord,
  LoreActorRole,
  LoreEntryRecord,
  LoreGraphNode,
  LoreGraphSubgraph,
  LoreRelationEdge,
  LoreRelationType,
  LoreSecretTier,
  PlayerLoreKnowledgeEntry,
} from '../types/lore';
import type { NPCStaticProfile } from '../types/npc';
import type { WorldLocation } from '../types/worldMap';
import type { LivingGroupRecord } from '../types/livingWorld';

export interface LoreGraphLookupContext {
  entriesById: Record<string, LoreEntryRecord>;
  eventsById: Record<string, HistoricalEventRecord>;
  relationsById: Record<string, LoreRelationEdge>;
  customRelationLabels: Record<string, string>;
  npcsById: Record<string, NPCStaticProfile>;
  locationsById: Record<string, WorldLocation>;
  groupsById: Record<string, LivingGroupRecord>;
  knowledgeByEntityId: Record<string, PlayerLoreKnowledgeEntry>;
  actorRole: LoreActorRole;
}

export function isSecretUnlockedForPlayer(
  entityId: string,
  secretTier: LoreSecretTier,
  knowledgeByEntityId: Record<string, PlayerLoreKnowledgeEntry>,
  actorRole: LoreActorRole
): boolean {
  if (actorRole === 'admin' || actorRole === 'system_internal') {
    return true;
  }
  if (secretTier === 'public') {
    return true;
  }
  const k = knowledgeByEntityId[entityId];
  if (!k) {
    return false;
  }
  if (secretTier === 'restricted') {
    return k.knowledgeState !== 'unseen';
  }
  return (
    k.knowledgeState === 'verified' ||
    k.knowledgeState === 'discovered_suppressed' ||
    k.knowledgeState === 'shared_with_others'
  );
}

export function isRelationEdgeVisible(
  edge: LoreRelationEdge,
  ctx: Pick<LoreGraphLookupContext, 'entriesById' | 'eventsById' | 'knowledgeByEntityId' | 'actorRole'>
): boolean {
  if (ctx.actorRole === 'admin' || ctx.actorRole === 'system_internal') {
    return true;
  }
  if (edge.secretTier === 'public') {
    return true;
  }

  const checkEndpoint = (id: string): boolean => {
    const entry = ctx.entriesById[id];
    if (entry && entry.secretTier !== 'public') {
      return isSecretUnlockedForPlayer(id, entry.secretTier, ctx.knowledgeByEntityId, ctx.actorRole);
    }
    const evt = ctx.eventsById[id];
    if (evt && evt.secretTier !== 'public') {
      return isSecretUnlockedForPlayer(id, evt.secretTier, ctx.knowledgeByEntityId, ctx.actorRole);
    }
    return false;
  };

  if (ctx.knowledgeByEntityId[edge.relationId]?.knowledgeState === 'discovered_suppressed') {
    return true;
  }
  if (ctx.knowledgeByEntityId[edge.relationId]?.knowledgeState === 'verified') {
    return true;
  }

  return checkEndpoint(edge.sourceEntityId) || checkEndpoint(edge.targetEntityId);
}

export function getRelationTypeLabel(
  relationType: LoreRelationType,
  customLabels: Record<string, string> = {}
): string {
  return customLabels[relationType] ?? LORE_RELATION_LABELS[relationType] ?? relationType;
}

export function resolveGraphNodeMeta(
  entityId: string,
  depth: number,
  ctx: LoreGraphLookupContext
): LoreGraphNode {
  const entry = ctx.entriesById[entityId];
  if (entry) {
    const unlocked = isSecretUnlockedForPlayer(
      entityId,
      entry.secretTier,
      ctx.knowledgeByEntityId,
      ctx.actorRole
    );
    const hiddenIdentity = entry.secretTier === 'secret' && !unlocked;
    return {
      entityId,
      title: hiddenIdentity ? 'Thực thể bị niêm phong (Chưa mở khóa)' : entry.title,
      kind: 'lore_entry',
      verificationStatus: entry.verificationStatus,
      secretUnlocked: unlocked,
      depth,
    };
  }

  const evt = ctx.eventsById[entityId];
  if (evt) {
    const unlocked = isSecretUnlockedForPlayer(
      entityId,
      evt.secretTier,
      ctx.knowledgeByEntityId,
      ctx.actorRole
    );
    const hiddenIdentity = evt.secretTier === 'secret' && !unlocked;
    return {
      entityId,
      title: hiddenIdentity ? 'Sự kiện lịch sử ẩn (Chưa khám phá)' : evt.title,
      kind: 'historical_event',
      verificationStatus: evt.verificationStatus,
      secretUnlocked: unlocked,
      depth,
    };
  }

  const npc = ctx.npcsById[entityId];
  if (npc) {
    return {
      entityId,
      title: npc.fullName,
      kind: 'npc',
      verificationStatus: 'VERIFIED',
      secretUnlocked: true,
      depth,
    };
  }

  const loc = ctx.locationsById[entityId];
  if (loc) {
    return {
      entityId,
      title: loc.name,
      kind: 'location',
      verificationStatus: 'VERIFIED',
      secretUnlocked: true,
      depth,
    };
  }

  const grp = ctx.groupsById[entityId];
  if (grp) {
    return {
      entityId,
      title: grp.name,
      kind: 'group',
      verificationStatus: 'VERIFIED',
      secretUnlocked: true,
      depth,
    };
  }

  return {
    entityId,
    title: entityId,
    kind: 'lore_entry',
    verificationStatus: 'UNKNOWN',
    secretUnlocked: false,
    depth,
  };
}

/**
 * Truy vấn đồ thị cục bộ theo BFS giới hạn độ sâu & số lượng nút (tối ưu RAM 2GB).
 */
export function queryBoundedSubgraph(input: {
  rootEntityId: string;
  maxDepth?: number;
  maxNodes?: number;
  relationTypeFilter?: string;
  ctx: LoreGraphLookupContext;
}): LoreGraphSubgraph {
  const maxDepth = Math.max(1, Math.min(2, input.maxDepth ?? 2));
  const maxNodes = Math.max(4, Math.min(30, input.maxNodes ?? 18));

  const visitedDepth = new Map<string, number>();
  visitedDepth.set(input.rootEntityId, 0);

  const queue: Array<{ id: string; depth: number }> = [{ id: input.rootEntityId, depth: 0 }];
  const collectedEdges = new Map<string, LoreRelationEdge>();
  let truncatedForBudget = false;

  const allRelations = Object.values(input.ctx.relationsById);

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) {
      continue;
    }

    for (const edge of allRelations) {
      if (input.relationTypeFilter && edge.relationType !== input.relationTypeFilter) {
        continue;
      }
      if (!isRelationEdgeVisible(edge, input.ctx)) {
        continue;
      }

      let neighborId: string | null = null;
      if (edge.sourceEntityId === current.id) {
        neighborId = edge.targetEntityId;
      } else if (edge.targetEntityId === current.id) {
        neighborId = edge.sourceEntityId;
      }
      if (!neighborId) {
        continue;
      }

      if (!visitedDepth.has(neighborId)) {
        if (visitedDepth.size >= maxNodes) {
          truncatedForBudget = true;
          continue;
        }
        visitedDepth.set(neighborId, current.depth + 1);
        queue.push({ id: neighborId, depth: current.depth + 1 });
      }
      collectedEdges.set(edge.relationId, edge);
    }
  }

  const nodes: LoreGraphNode[] = [];
  for (const [entityId, depth] of visitedDepth.entries()) {
    nodes.push(resolveGraphNodeMeta(entityId, depth, input.ctx));
  }

  return {
    rootEntityId: input.rootEntityId,
    nodes,
    edges: Array.from(collectedEdges.values()),
    truncatedForBudget,
  };
}

export function findDirectRelationPaths(input: {
  fromEntityId: string;
  toEntityId: string;
  maxHops?: number;
  ctx: LoreGraphLookupContext;
}): LoreRelationEdge[] | null {
  const maxHops = Math.max(1, Math.min(4, input.maxHops ?? 3));
  if (input.fromEntityId === input.toEntityId) {
    return [];
  }

  const visited = new Set<string>([input.fromEntityId]);
  const queue: Array<{ id: string; path: LoreRelationEdge[] }> = [
    { id: input.fromEntityId, path: [] },
  ];
  const allRelations = Object.values(input.ctx.relationsById);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.path.length >= maxHops) {
      continue;
    }

    for (const edge of allRelations) {
      if (!isRelationEdgeVisible(edge, input.ctx)) {
        continue;
      }
      const nextId =
        edge.sourceEntityId === cur.id
          ? edge.targetEntityId
          : edge.targetEntityId === cur.id
            ? edge.sourceEntityId
            : null;
      if (!nextId) {
        continue;
      }
      const nextPath = [...cur.path, edge];
      if (nextId === input.toEntityId) {
        return nextPath;
      }
      if (!visited.has(nextId)) {
        visited.add(nextId);
        queue.push({ id: nextId, path: nextPath });
      }
    }
  }

  return null;
}
