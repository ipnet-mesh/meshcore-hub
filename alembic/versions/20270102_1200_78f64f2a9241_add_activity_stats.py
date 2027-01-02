"""add activity statistics

Revision ID: 78f64f2a9241
Revises: a2d0aea36474
Create Date: 2027-01-02 12:00:00.000000+00:00

Adds ``activity_hourly``, ``activity_day`` and ``node_activity_daily``: small
summaries of each completed day that are kept for good. The collector fills them
in, starting with the days it still holds, so there is no backfill here.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "78f64f2a9241"
down_revision: Union[str, None] = "a2d0aea36474"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "activity_hourly",
        sa.Column("date", sa.Date, primary_key=True),
        sa.Column("hour", sa.SmallInteger, primary_key=True, autoincrement=False),
        sa.Column("metric", sa.String(20), primary_key=True),
        sa.Column("key", sa.String(50), primary_key=True),
        sa.Column("count", sa.Integer, nullable=False),
    )
    op.create_table(
        "activity_day",
        sa.Column("date", sa.Date, primary_key=True),
        sa.Column("events_recorded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("packets_recorded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("nodes_total", sa.Integer, nullable=True),
        sa.Column("nodes_new", sa.Integer, nullable=True),
    )
    op.create_table(
        "node_activity_daily",
        sa.Column("date", sa.Date, primary_key=True),
        sa.Column("public_key", sa.String(64), primary_key=True),
        sa.Column("advert_count", sa.Integer, nullable=False),
        sa.Column("heard_count", sa.Integer, nullable=False),
    )
    op.create_index(
        "ix_node_activity_daily_public_key", "node_activity_daily", ["public_key"]
    )


def downgrade() -> None:
    op.drop_table("node_activity_daily")
    op.drop_table("activity_day")
    op.drop_table("activity_hourly")
