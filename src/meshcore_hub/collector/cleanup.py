"""Data retention and cleanup service for MeshCore Hub.

This module provides functionality to delete old event data and inactive nodes
based on configured retention policies.
"""

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import CompoundSelect, delete, func, select, union, update
from sqlalchemy.ext.asyncio import AsyncSession

from meshcore_hub.common.models import (
    Advertisement,
    EventLog,
    EventObserver,
    Message,
    Node,
    NodeActivityDaily,
    NodeTag,
    ObserverLinkDaily,
    PathHashObserverDaily,
    PathHopDaily,
    PathLinkDaily,
    PathNodeDaily,
    RawPacket,
    Telemetry,
    TracePath,
)
from meshcore_hub.common.models.user_profile_node import UserProfileNode

logger = logging.getLogger(__name__)


class CleanupStats:
    """Statistics from a cleanup operation."""

    def __init__(self) -> None:
        self.advertisements_deleted: int = 0
        self.messages_deleted: int = 0
        self.telemetry_deleted: int = 0
        self.trace_paths_deleted: int = 0
        self.event_logs_deleted: int = 0
        self.raw_packets_deleted: int = 0
        self.event_observers_deleted: int = 0
        self.path_stats_deleted: int = 0
        self.node_activity_deleted: int = 0
        self.nodes_deleted: int = 0
        self.observers_cleared: int = 0
        self.total_deleted: int = 0

    def __repr__(self) -> str:
        return (
            f"CleanupStats(total={self.total_deleted}, "
            f"advertisements={self.advertisements_deleted}, "
            f"messages={self.messages_deleted}, "
            f"telemetry={self.telemetry_deleted}, "
            f"trace_paths={self.trace_paths_deleted}, "
            f"event_logs={self.event_logs_deleted}, "
            f"raw_packets={self.raw_packets_deleted}, "
            f"event_observers={self.event_observers_deleted}, "
            f"path_stats={self.path_stats_deleted}, "
            f"node_activity={self.node_activity_deleted}, "
            f"nodes={self.nodes_deleted}, "
            f"observers_cleared={self.observers_cleared})"
        )


async def cleanup_old_data(
    db: AsyncSession,
    retention_days: int,
    dry_run: bool = False,
    raw_packet_retention_days: int | None = None,
    path_stats_retention_days: int | None = None,
    node_activity_retention_days: int = 0,
) -> CleanupStats:
    """Delete event data older than the retention period.

    Args:
        db: Database session
        retention_days: Number of days to retain data
        dry_run: If True, only count records without deleting
        raw_packet_retention_days: Days to retain raw packets (falls back to
            ``retention_days`` when None). Raw-packet cleanup runs whenever data
            cleanup runs, independent of whether capture is currently enabled.
        path_stats_retention_days: Days to retain daily relay/link summaries
            (left untouched when None).
        node_activity_retention_days: Days to retain per-node daily activity
            (kept forever when 0).

    Returns:
        CleanupStats object with deletion counts
    """
    stats = CleanupStats()
    cutoff_date = datetime.now(timezone.utc) - timedelta(days=retention_days)
    raw_packet_cutoff = datetime.now(timezone.utc) - timedelta(
        days=(
            raw_packet_retention_days
            if raw_packet_retention_days is not None
            else retention_days
        )
    )

    logger.info(
        "Starting data cleanup (dry_run=%s, retention_days=%d, cutoff=%s)",
        dry_run,
        retention_days,
        cutoff_date.isoformat(),
    )

    # Clean up advertisements
    stats.advertisements_deleted = await _cleanup_table(
        db, Advertisement, cutoff_date, "advertisements", dry_run
    )

    # Clean up messages
    stats.messages_deleted = await _cleanup_table(
        db, Message, cutoff_date, "messages", dry_run
    )

    # Clean up telemetry
    stats.telemetry_deleted = await _cleanup_table(
        db, Telemetry, cutoff_date, "telemetry", dry_run
    )

    # Clean up trace paths
    stats.trace_paths_deleted = await _cleanup_table(
        db, TracePath, cutoff_date, "trace_paths", dry_run
    )

    # Clean up event logs
    stats.event_logs_deleted = await _cleanup_table(
        db, EventLog, cutoff_date, "event_logs", dry_run
    )

    # Clean up raw packets (independent retention window)
    stats.raw_packets_deleted = await _cleanup_table(
        db, RawPacket, raw_packet_cutoff, "raw_packets", dry_run
    )

    # Clean up per-observer reception rows. They link to events by hash rather
    # than by foreign key, so deleting the events does not cascade to them.
    stats.event_observers_deleted = await _cleanup_table(
        db, EventObserver, cutoff_date, "event_observers", dry_run
    )

    # Clean up daily relay/link summaries (independent retention window)
    if path_stats_retention_days is not None:
        path_stats_cutoff = datetime.now(timezone.utc) - timedelta(
            days=path_stats_retention_days
        )
        for model in (
            PathHopDaily,
            PathNodeDaily,
            PathHashObserverDaily,
            PathLinkDaily,
            ObserverLinkDaily,
        ):
            stats.path_stats_deleted += await _cleanup_table(
                db, model, path_stats_cutoff, model.__tablename__, dry_run
            )

    # By the day described: days recorded late would otherwise outstay the limit.
    if node_activity_retention_days > 0:
        expired = (
            NodeActivityDaily.date
            < (
                datetime.now(timezone.utc)
                - timedelta(days=node_activity_retention_days)
            ).date()
        )
        if dry_run:
            stats.node_activity_deleted = (
                await db.scalar(
                    select(func.count()).select_from(NodeActivityDaily).where(expired)
                )
                or 0
            )
        else:
            result = await db.execute(delete(NodeActivityDaily).where(expired))
            stats.node_activity_deleted = result.rowcount or 0  # type: ignore[attr-defined]

    stats.total_deleted = (
        stats.advertisements_deleted
        + stats.messages_deleted
        + stats.telemetry_deleted
        + stats.trace_paths_deleted
        + stats.event_logs_deleted
        + stats.raw_packets_deleted
        + stats.event_observers_deleted
        + stats.path_stats_deleted
        + stats.node_activity_deleted
    )

    # Clear the is_observer flag for nodes whose events were all pruned above.
    stats.observers_cleared = await recompute_observer_flags(db, dry_run)

    if not dry_run:
        await db.commit()
        logger.info("Cleanup completed: %s", stats)
    else:
        logger.info("Cleanup dry run completed: %s", stats)

    return stats


def _observer_node_id_union() -> CompoundSelect:
    """Union of observer_node_id across every event source (excluding NULLs)."""
    return union(
        select(Advertisement.observer_node_id).where(
            Advertisement.observer_node_id.is_not(None)
        ),
        select(Message.observer_node_id).where(Message.observer_node_id.is_not(None)),
        select(Telemetry.observer_node_id).where(
            Telemetry.observer_node_id.is_not(None)
        ),
        select(TracePath.observer_node_id).where(
            TracePath.observer_node_id.is_not(None)
        ),
        select(RawPacket.observer_node_id).where(
            RawPacket.observer_node_id.is_not(None)
        ),
        select(EventObserver.observer_node_id),
    )


async def recompute_observer_flags(db: AsyncSession, dry_run: bool = False) -> int:
    """Clear nodes.is_observer for nodes that no longer have any events.

    The collector sets the flag when a node observes an event; this clears it
    again once retention has pruned all of a node's events, so stale observers
    drop off the API's ``observer=true`` listing.

    Args:
        db: Database session
        dry_run: If True, only count nodes without modifying them

    Returns:
        Number of nodes whose is_observer flag was (or would be) cleared.
    """
    observer_union = _observer_node_id_union().subquery()
    stale = Node.id.not_in(select(observer_union.c.observer_node_id))

    if dry_run:
        count_stmt = (
            select(func.count())
            .select_from(Node)
            .where(Node.is_observer.is_(True), stale)
        )
        result = await db.execute(count_stmt)
        count = result.scalar() or 0
    else:
        upd = (
            update(Node)
            .where(Node.is_observer.is_(True), stale)
            .values(is_observer=False)
        )
        result = await db.execute(upd)
        count = result.rowcount or 0  # type: ignore[attr-defined]

    if count > 0:
        logger.info(
            "is_observer: %s %d stale observer node(s)",
            "would clear" if dry_run else "cleared",
            count,
        )

    return count


async def _cleanup_table(
    db: AsyncSession,
    model: type,
    cutoff_date: datetime,
    table_name: str,
    dry_run: bool,
) -> int:
    """Delete old records from a specific table.

    Args:
        db: Database session
        model: SQLAlchemy model class
        cutoff_date: Delete records older than this date
        table_name: Name of table for logging
        dry_run: If True, only count without deleting

    Returns:
        Number of records deleted (or would be deleted in dry_run)
    """
    from sqlalchemy import select

    if dry_run:
        # Count records that would be deleted
        stmt = (
            select(func.count())
            .select_from(model)
            .where(model.created_at < cutoff_date)  # type: ignore[attr-defined]
        )
        result = await db.execute(stmt)
        count = result.scalar() or 0
        logger.debug(
            "[DRY RUN] Would delete %d records from %s older than %s",
            count,
            table_name,
            cutoff_date.isoformat(),
        )
        return count
    else:
        # Delete old records
        result = await db.execute(delete(model).where(model.created_at < cutoff_date))  # type: ignore[attr-defined]
        count = result.rowcount or 0  # type: ignore[attr-defined]
        logger.debug(
            "Deleted %d records from %s older than %s",
            count,
            table_name,
            cutoff_date.isoformat(),
        )
        return count


async def cleanup_inactive_nodes(
    db: AsyncSession,
    inactivity_days: int,
    dry_run: bool = False,
) -> int:
    """Delete nodes that haven't been seen for the specified number of days.

    Only deletes nodes where last_seen is older than the cutoff date.
    Nodes with last_seen=NULL are NOT deleted (never seen on network).

    Args:
        db: Database session
        inactivity_days: Delete nodes not seen for this many days
        dry_run: If True, only count without deleting

    Returns:
        Number of nodes deleted (or would be deleted in dry_run)
    """
    cutoff_date = datetime.now(timezone.utc) - timedelta(days=inactivity_days)

    logger.info(
        "Starting node cleanup (dry_run=%s, inactivity_days=%d, cutoff=%s)",
        dry_run,
        inactivity_days,
        cutoff_date.isoformat(),
    )

    if dry_run:
        # Count nodes that would be deleted
        # Only count nodes with last_seen < cutoff (excludes NULL last_seen)
        stmt = (
            select(func.count())
            .select_from(Node)
            .where(Node.last_seen < cutoff_date)
            .where(Node.last_seen.isnot(None))
        )
        result = await db.execute(stmt)
        count = result.scalar() or 0
        logger.info(
            "[DRY RUN] Would delete %d nodes not seen since %s",
            count,
            cutoff_date.isoformat(),
        )
        return count
    else:
        # Delete inactive nodes
        # Only delete nodes with last_seen < cutoff (excludes NULL last_seen)
        result = await db.execute(
            delete(Node)
            .where(Node.last_seen < cutoff_date)
            .where(Node.last_seen.isnot(None))
        )
        await db.commit()
        count = result.rowcount or 0  # type: ignore[attr-defined]
        logger.info(
            "Deleted %d nodes not seen since %s",
            count,
            cutoff_date.isoformat(),
        )
        return count


async def cleanup_orphaned_node_relations(
    db: AsyncSession,
    dry_run: bool = False,
) -> dict[str, int]:
    """Delete orphaned rows in node-dependent tables.

    Finds and deletes rows in user_profile_nodes, event_observers,
    and node_tags that reference node_id values not present in the
    nodes table.

    Args:
        db: Database session
        dry_run: If True, only count records without deleting

    Returns:
        Dict mapping table names to deletion counts
    """
    counts: dict[str, int] = {}
    tables = [
        ("user_profile_nodes", UserProfileNode, UserProfileNode.node_id),
        ("event_observers", EventObserver, EventObserver.observer_node_id),
        ("node_tags", NodeTag, NodeTag.node_id),
    ]

    for table_name, model, fk_column in tables:
        subq = select(Node.id).where(Node.id == fk_column)
        if dry_run:
            count_stmt = select(func.count()).select_from(model).where(~subq.exists())
            result = await db.execute(count_stmt)
            count = result.scalar() or 0
        else:
            del_stmt = delete(model).where(~subq.exists())
            result = await db.execute(del_stmt)
            count = result.rowcount or 0  # type: ignore[attr-defined]

        counts[table_name] = count
        if count > 0:
            logger.info(
                "%s: %s %d orphaned rows",
                table_name,
                "would delete" if dry_run else "deleted",
                count,
            )

    if not dry_run:
        await db.commit()

    return counts
