"""household debt payoff plan: extra monthly payment and strategy

Revision ID: d4b8f1a6c205
Revises: c7a2e9b14d03
Create Date: 2026-12-13 15:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d4b8f1a6c205"
down_revision: str | Sequence[str] | None = "c7a2e9b14d03"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("households", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("payoff_extra_cents", sa.Integer(), nullable=False, server_default="0")
        )
        batch_op.add_column(
            sa.Column(
                "payoff_strategy", sa.String(20), nullable=False, server_default="avalanche"
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("households", schema=None) as batch_op:
        batch_op.drop_column("payoff_strategy")
        batch_op.drop_column("payoff_extra_cents")
