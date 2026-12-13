"""category names in Russian and English

Revision ID: b5e1c0d2a7f4
Revises: 3a1623f2faff
Create Date: 2026-12-13 12:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b5e1c0d2a7f4"
down_revision: str | Sequence[str] | None = "3a1623f2faff"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# English names of the built-in categories when this migration was written (a frozen copy of
# seed.py). Categories a household created itself start with their Russian name, to be edited.
DEFAULT_EN = {
    "Продукты": "Groceries",
    "Жильё": "Housing",
    "Коммунальные услуги": "Utilities",
    "Аренда / ипотека": "Rent / mortgage",
    "Ремонт": "Repairs",
    "Транспорт": "Transport",
    "Топливо": "Fuel",
    "Парковка": "Parking",
    "Обслуживание авто": "Car maintenance",
    "Общественный транспорт": "Public transport",
    "Связь и подписки": "Phone and subscriptions",
    "Телефон": "Phone",
    "Интернет": "Internet",
    "Подписки": "Subscriptions",
    "Здоровье": "Health",
    "Аптека": "Pharmacy",
    "Врачи": "Doctors",
    "Страхование": "Insurance",
    "Дети": "Children",
    "Кафе и рестораны": "Cafes and restaurants",
    "Развлечения": "Entertainment",
    "Одежда": "Clothing",
    "Дом и быт": "Home and household",
    "Подарки": "Gifts",
    "Снятие наличных": "Cash withdrawals",
    "Банковские комиссии": "Bank fees",
    "Проценты по долгам": "Debt interest",
    "Налоги и пошлины": "Taxes and fees",
    "Прочее": "Other",
    "Зарплата": "Salary",
    "Пособия": "Benefits",
    "Возвраты": "Refunds",
    "Прочие доходы": "Other income",
}


def upgrade() -> None:
    with op.batch_alter_table("categories", schema=None) as batch_op:
        batch_op.alter_column("name", new_column_name="name_ru", existing_type=sa.String(100))
        batch_op.add_column(sa.Column("name_en", sa.String(100), nullable=True))

    categories = sa.table(
        "categories", sa.column("name_ru", sa.String), sa.column("name_en", sa.String)
    )
    for ru, en in DEFAULT_EN.items():
        op.execute(categories.update().where(categories.c.name_ru == ru).values(name_en=en))
    op.execute(
        categories.update()
        .where(categories.c.name_en.is_(None))
        .values(name_en=categories.c.name_ru)
    )

    with op.batch_alter_table("categories", schema=None) as batch_op:
        batch_op.alter_column("name_en", existing_type=sa.String(100), nullable=False)


def downgrade() -> None:
    with op.batch_alter_table("categories", schema=None) as batch_op:
        batch_op.drop_column("name_en")
        batch_op.alter_column("name_ru", new_column_name="name", existing_type=sa.String(100))
