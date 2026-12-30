"""add daily path statistics

Revision ID: 723605175b98
Revises: a59611449e2a
Create Date: 2026-12-30 13:16:41.528071+00:00

Adds ``path_hop_daily``, ``path_link_daily`` and ``observer_link_daily``: small
per-day summaries of flood packet paths that outlive ``raw_packets``. They are
filled by the collector's path statistics sweep, so there is no backfill here.
"""

from typing import Any, Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "723605175b98"
down_revision: Union[str, None] = "a59611449e2a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _base_columns() -> list[sa.Column[Any]]:
    """Columns shared by all three tables."""
    return [
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("date", sa.Date, nullable=False),
        sa.Column("packet_count", sa.Integer, nullable=False),
        sa.Column("last_seen", sa.DateTime(timezone=True), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "path_hop_daily",
        *_base_columns(),
        sa.Column("node_hash", sa.String(6), nullable=False),
        sa.Column("reception_count", sa.Integer, nullable=False),
        sa.Column("first_hop_count", sa.Integer, nullable=False),
        sa.Column("last_hop_count", sa.Integer, nullable=False),
        sa.UniqueConstraint("date", "node_hash", name="uq_path_hop_daily_date_hash"),
    )
    op.create_index(
        "ix_path_hop_daily_node_hash_date", "path_hop_daily", ["node_hash", "date"]
    )

    op.create_table(
        "path_link_daily",
        *_base_columns(),
        sa.Column("from_hash", sa.String(6), nullable=False),
        sa.Column("to_hash", sa.String(6), nullable=False),
        sa.UniqueConstraint(
            "date", "from_hash", "to_hash", name="uq_path_link_daily_date_link"
        ),
    )

    op.create_table(
        "observer_link_daily",
        *_base_columns(),
        sa.Column("from_hash", sa.String(6), nullable=False),
        sa.Column("observer_node_id", sa.String(36), nullable=False),
        sa.Column("snr_avg", sa.Float, nullable=True),
        sa.Column("snr_count", sa.Integer, nullable=False),
        sa.ForeignKeyConstraint(["observer_node_id"], ["nodes.id"], ondelete="CASCADE"),
        sa.UniqueConstraint(
            "date",
            "from_hash",
            "observer_node_id",
            name="uq_observer_link_daily_date_link",
        ),
    )
    op.create_index(
        "ix_observer_link_daily_observer_node_id",
        "observer_link_daily",
        ["observer_node_id"],
    )


def downgrade() -> None:
    op.drop_table("observer_link_daily")
    op.drop_table("path_link_daily")
    op.drop_table("path_hop_daily")
