"""add observer sets to path statistics

Revision ID: c76ec8c5d260
Revises: 95c2155c4326
Create Date: 2027-01-01 09:00:00.000000+00:00

Splits ``path_node_daily`` by the set of observers that heard the packets, and
adds ``path_hash_observer_daily``, so repeater rankings can be filtered by
observer. Existing rows keep a NULL set; the collector re-summarises the days
still covered by raw packets.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "c76ec8c5d260"
down_revision: Union[str, None] = "95c2155c4326"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "path_node_daily",
        sa.Column("observer_ids", postgresql.ARRAY(sa.String(36)), nullable=True),
    )
    op.drop_constraint("uq_path_node_daily_date_node", "path_node_daily")
    op.create_index(
        "ix_path_node_daily_date_node_id", "path_node_daily", ["date", "node_id"]
    )
    op.create_table(
        "path_hash_observer_daily",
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
        sa.Column("node_hash", sa.String(6), nullable=False),
        sa.Column("unmatched", sa.Boolean, nullable=False),
        sa.Column("observer_ids", postgresql.ARRAY(sa.String(36)), nullable=False),
        sa.Column("packet_count", sa.Integer, nullable=False),
        sa.Column("last_seen", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_path_hash_observer_daily_date", "path_hash_observer_daily", ["date"]
    )


def downgrade() -> None:
    op.drop_table("path_hash_observer_daily")
    op.drop_index("ix_path_node_daily_date_node_id", "path_node_daily")
    # Merge the per-observer-set rows back into one per node and day.
    op.execute("""
        UPDATE path_node_daily AS p
        SET packet_count = t.packets, inferred_count = t.inferred, last_seen = t.seen
        FROM (
            SELECT min(id) AS id, sum(packet_count) AS packets,
                   sum(inferred_count) AS inferred, max(last_seen) AS seen
            FROM path_node_daily GROUP BY date, node_id
        ) AS t
        WHERE p.id = t.id
        """)
    op.execute("""
        DELETE FROM path_node_daily WHERE id NOT IN (
            SELECT min(id) FROM path_node_daily GROUP BY date, node_id
        )
        """)
    op.create_unique_constraint(
        "uq_path_node_daily_date_node", "path_node_daily", ["date", "node_id"]
    )
    op.drop_column("path_node_daily", "observer_ids")
