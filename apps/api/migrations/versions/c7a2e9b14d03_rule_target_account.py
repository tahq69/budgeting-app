"""transfer rules can target a savings account

Revision ID: c7a2e9b14d03
Revises: b5e1c0d2a7f4
Create Date: 2026-12-13 12:40:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c7a2e9b14d03"
down_revision: str | Sequence[str] | None = "b5e1c0d2a7f4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("category_rules", schema=None) as batch_op:
        batch_op.add_column(sa.Column("target_account_id", sa.Integer(), nullable=True))
        batch_op.create_foreign_key(
            "fk_category_rules_target_account_id_accounts",
            "accounts",
            ["target_account_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    op.execute("DELETE FROM transactions WHERE hint = 'mirror'")
    with op.batch_alter_table("category_rules", schema=None) as batch_op:
        batch_op.drop_constraint("fk_category_rules_target_account_id_accounts", type_="foreignkey")
        batch_op.drop_column("target_account_id")
