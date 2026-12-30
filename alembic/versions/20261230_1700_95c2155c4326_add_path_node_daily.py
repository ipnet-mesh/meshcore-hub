"""add path_node_daily

Revision ID: 95c2155c4326
Revises: 723605175b98
Create Date: 2026-12-30 17:00:00.000000+00:00

Adds ``path_node_daily`` (packets credited to each node) and
``path_hop_daily.unmatched_count``. The collector re-summarises the days still
covered by raw packets, because their ``unmatched_count`` is NULL.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "95c2155c4326"
down_revision: Union[str, None] = "723605175b98"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "path_node_daily",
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
        sa.Column("node_id", sa.String(36), nullable=False),
        sa.Column("packet_count", sa.Integer, nullable=False),
        sa.Column("inferred_count", sa.Integer, nullable=False),
        sa.Column("last_seen", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["node_id"], ["nodes.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("date", "node_id", name="uq_path_node_daily_date_node"),
    )
    op.create_index("ix_path_node_daily_node_id", "path_node_daily", ["node_id"])
    op.add_column(
        "path_hop_daily", sa.Column("unmatched_count", sa.Integer, nullable=True)
    )


def downgrade() -> None:
    op.drop_column("path_hop_daily", "unmatched_count")
    op.drop_table("path_node_daily")
