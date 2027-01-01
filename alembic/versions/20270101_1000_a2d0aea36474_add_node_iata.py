"""add node iata

Revision ID: a2d0aea36474
Revises: c76ec8c5d260
Create Date: 2027-01-01 10:00:00.000000+00:00

Adds ``nodes.iata``, the area code an observer publishes under. The collector
fills it in as each observer next reports.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a2d0aea36474"
down_revision: Union[str, None] = "c76ec8c5d260"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("nodes", sa.Column("iata", sa.String(3), nullable=True))


def downgrade() -> None:
    op.drop_column("nodes", "iata")
