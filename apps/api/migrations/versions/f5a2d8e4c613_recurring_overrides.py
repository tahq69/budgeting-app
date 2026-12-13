"""user overrides for detected recurring payments

Revision ID: f5a2d8e4c613
Revises: e1f3a7c9b402
Create Date: 2026-12-13 17:20:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f5a2d8e4c613"
down_revision: str | Sequence[str] | None = "e1f3a7c9b402"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "recurring_overrides",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("household_id", sa.Integer(), nullable=False),
        sa.Column("key", sa.String(200), nullable=False),
        sa.Column("name", sa.String(100), nullable=True),
        sa.Column("hidden", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.ForeignKeyConstraint(
            ["household_id"], ["households.id"], name="fk_recurring_overrides_household_id"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_recurring_overrides"),
        sa.UniqueConstraint("household_id", "key", name="uq_recurring_overrides_household_key"),
    )
    op.create_index(
        "ix_recurring_overrides_household_id", "recurring_overrides", ["household_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_recurring_overrides_household_id", table_name="recurring_overrides")
    op.drop_table("recurring_overrides")
