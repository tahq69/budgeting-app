"""Default categories (Russian) created with a new household."""

from sqlalchemy.orm import Session

from app.models import Category, CategoryKind, Household, User
from app.security import hash_password

DEFAULT_CATEGORIES: dict[CategoryKind, list[tuple[str, str, list[str]]]] = {
    CategoryKind.expense: [
        ("Продукты", "shopping-cart", []),
        ("Жильё", "home", ["Коммунальные услуги", "Аренда / ипотека", "Ремонт"]),
        (
            "Транспорт",
            "car",
            ["Топливо", "Парковка", "Обслуживание авто", "Общественный транспорт"],
        ),
        ("Связь и подписки", "wifi", ["Телефон", "Интернет", "Подписки"]),
        ("Здоровье", "heart", ["Аптека", "Врачи"]),
        ("Страхование", "shield", []),
        ("Дети", "baby", []),
        ("Кафе и рестораны", "coffee", []),
        ("Развлечения", "gamepad", []),
        ("Одежда", "shirt", []),
        ("Дом и быт", "sofa", []),
        ("Подарки", "gift", []),
        ("Банковские комиссии", "landmark", []),
        ("Проценты по долгам", "percent", []),
        ("Налоги и пошлины", "receipt", []),
        ("Прочее", "dots", []),
    ],
    CategoryKind.income: [
        ("Зарплата", "briefcase", []),
        ("Пособия", "hand", []),
        ("Возвраты", "rotate", []),
        ("Прочие доходы", "dots", []),
    ],
}


def seed_categories(db: Session, household: Household) -> None:
    for kind, items in DEFAULT_CATEGORIES.items():
        for name, icon, children in items:
            parent = Category(household_id=household.id, name=name, kind=kind, icon=icon)
            db.add(parent)
            db.flush()
            for child in children:
                db.add(
                    Category(household_id=household.id, parent_id=parent.id, name=child, kind=kind)
                )


def create_household(db: Session, name: str, currency: str = "EUR") -> Household:
    household = Household(name=name, currency=currency)
    db.add(household)
    db.flush()
    seed_categories(db, household)
    return household


def create_user(
    db: Session, household: Household, username: str, password: str, display_name: str
) -> User:
    user = User(
        household_id=household.id,
        username=username.strip().lower(),
        display_name=display_name,
        password_hash=hash_password(password),
    )
    db.add(user)
    db.flush()
    return user
