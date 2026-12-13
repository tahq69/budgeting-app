"""Default categories (Russian) and auto-categorisation rules for a household."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    Category,
    CategoryKind,
    CategoryRule,
    Household,
    RuleAction,
    RuleDirection,
    RuleMatch,
    User,
)
from app.security import hash_password

# (Russian name, English name, icon, [(Russian, English) sub-categories]). The Russian name is
# the key that seeding, default rules and the migrations match on.
DEFAULT_CATEGORIES: dict[CategoryKind, list[tuple[str, str, str, list[tuple[str, str]]]]] = {
    CategoryKind.expense: [
        ("Продукты", "Groceries", "shopping-cart", []),
        (
            "Жильё",
            "Housing",
            "home",
            [
                ("Коммунальные услуги", "Utilities"),
                ("Аренда / ипотека", "Rent / mortgage"),
                ("Ремонт", "Repairs"),
            ],
        ),
        (
            "Транспорт",
            "Transport",
            "car",
            [
                ("Топливо", "Fuel"),
                ("Парковка", "Parking"),
                ("Обслуживание авто", "Car maintenance"),
                ("Общественный транспорт", "Public transport"),
            ],
        ),
        (
            "Связь и подписки",
            "Phone and subscriptions",
            "wifi",
            [("Телефон", "Phone"), ("Интернет", "Internet"), ("Подписки", "Subscriptions")],
        ),
        ("Здоровье", "Health", "heart", [("Аптека", "Pharmacy"), ("Врачи", "Doctors")]),
        ("Страхование", "Insurance", "shield", []),
        ("Дети", "Children", "baby", []),
        ("Кафе и рестораны", "Cafes and restaurants", "coffee", []),
        ("Развлечения", "Entertainment", "gamepad", []),
        ("Одежда", "Clothing", "shirt", []),
        ("Дом и быт", "Home and household", "sofa", []),
        ("Подарки", "Gifts", "gift", []),
        ("Снятие наличных", "Cash withdrawals", "banknote", []),
        ("Банковские комиссии", "Bank fees", "landmark", []),
        ("Проценты по долгам", "Debt interest", "percent", []),
        ("Налоги и пошлины", "Taxes and fees", "receipt", []),
        ("Прочее", "Other", "dots", []),
    ],
    CategoryKind.income: [
        ("Зарплата", "Salary", "briefcase", []),
        ("Пособия", "Benefits", "hand", []),
        ("Возвраты", "Refunds", "rotate", []),
        ("Проценты по вкладам", "Savings interest", "percent", []),
        ("Прочие доходы", "Other income", "dots", []),
    ],
}


# (category name, patterns). Patterns are matched case-insensitively against
# "counterparty + description". Tuned to Latvian merchants seen in Swedbank / Revolut statements.
DEFAULT_CATEGORY_RULES: list[tuple[str, list[str]]] = [
    ("Проценты по долгам", ["uzkrātie procenti", "uzkratie procenti"]),
    (
        "Банковские комиссии",
        [
            "komisija",
            "pamata komplekta",
            "mēneša maksa",
            "kartes maksa",
            "administratīvie izdevumi",  # Swedbank Life Insurance policy fee
        ],
    ),
    ("Снятие наличных", ["naudas izsn", "cash withdrawal", "atm withdrawal"]),
    (
        "Продукты",
        [
            "maxima",
            "rimi",
            "lidl",
            "elvi",
            "top!",
            "mego",
            "aibe",
            "spar",
            "coop",
            "citro",
            "nelda",
            "iecenu delikat",
        ],
    ),
    (
        "Топливо",
        [
            "circle k",
            "neste",
            "virši",
            "virsi",
            "viada",
            "kurši",
            "kursi",
            "dus ",
            "gotika",
            "astarte",
        ],
    ),
    ("Парковка", ["mobilly", "europark", "rīgas satiksme stāv", "parking"]),
    (
        "Общественный транспорт",
        ["bolt", "rīgas satiksme", "rigas satiksme", "pasazieru vilciens", "forus", "citybee"],
    ),
    ("Обслуживание авто", ["auto precu", "autoprecu", "riepu", "csdd tehn", "autoserviss"]),
    ("Телефон", ["bite latvija", "bite ", "lmt", "tele2", "tet "]),
    (
        "Подписки",
        [
            "apple.com/bill",
            "spotify",
            "netflix",
            "youtube",
            "google",
            "claude",
            "openai",
            "microsoft",
            "disney",
        ],
    ),
    (
        "Коммунальные услуги",
        [
            "enefit",
            "latvenergo",
            "elektrum",
            "rīgas ūdens",
            "rigas udens",
            "gaso",
            "eco baltia",
            "clean r",
            "namu pārvald",
            "dzīvokļu",
        ],
    ),
    ("Ремонт", ["depo", "optimera", "ksenukai", "buvmaterial", "būvmateriāl", "k-rauta", "ligo-"]),
    (
        "Страхование",
        [
            "insurance",
            "apdrošin",
            "apdrosin",
            "mans.if.lv",
            "balta",
            "ergo insurance",
            "gjensidige",
            "compensa",
            "bta ",
        ],
    ),
    ("Аптека", ["apotheka", "aptieka", "benu", "euroaptieka"]),
    (
        "Кафе и рестораны",
        [
            "coffee",
            "kafe",
            "cafe",
            "kafejn",
            "kebab",
            "street food",
            "taco",
            "pizza",
            "mcdonald",
            "hesburger",
            "lido",
            "wolt",
            "restor",
            "bistro",
        ],
    ),
    (
        "Развлечения",
        [
            "steam",
            "valve",
            "wargaming",
            "apollo kino",
            "forum cinemas",
            "playvibe",
            "playstation",
            "nintendo",
            "kino",
        ],
    ),
    ("Одежда", ["h&m", "zara", "lindex", "reserved", "sportland", "decathlon", "pepco"]),
    ("Подарки", ["flowers", "flowerful", "florely", "ziedi", "puķ"]),
    ("Страхование", ["dzīvības apdrošināšan", "dzivibas apdrosinasan"]),
    (
        "Налоги и пошлины",
        [
            "valsts kase",
            "valsts budzets",
            "valsts budžets",
            "(vid)",
            "csdd",
            "nodoklis no noguldījuma",
            "nodoklis no noguldijuma",
        ],
    ),
    ("Проценты по вкладам", ["depozīta procentu", "depozita procentu"]),
    ("Зарплата", ["darba alga", "alga par", "salary"]),
    ("Пособия", ["vsaa", "pabalsts"]),
]

# Exact matches (whole text equals pattern) for short merchant names that would be too broad.
DEFAULT_EXACT_RULES: list[tuple[str, list[str]]] = [
    ("Страхование", ["card payment: if"]),
]

# Money moved to own accounts that are usually not tracked: not spending.
DEFAULT_TRANSFER_RULES = [
    "starp saviem kontiem",
    "krājrīk",
    "krajrik",
    "iemaksa krājrīkā",
    "iemaksa krajrika",
    "to investment account",
    "from investment account",
    "to savings",
    "from savings",
    "krājkont",
    "ieguldījums fondā",
    "ieguldijums fonda",
]


def seed_categories(db: Session, household: Household, only: set[str] | None = None) -> None:
    """Add any default category that the household does not have yet (safe to run again).
    With `only`, just those top-level categories (by Russian name)."""
    existing = {
        (c.kind, c.parent_id, c.name_ru): c
        for c in db.scalars(select(Category).where(Category.household_id == household.id))
    }
    for kind, items in DEFAULT_CATEGORIES.items():
        for name_ru, name_en, icon, children in items:
            if only is not None and name_ru not in only:
                continue
            parent = existing.get((kind, None, name_ru))
            if parent is None:
                parent = Category(
                    household_id=household.id,
                    name_ru=name_ru,
                    name_en=name_en,
                    kind=kind,
                    icon=icon,
                )
                db.add(parent)
                db.flush()
            for child_ru, child_en in children:
                if (kind, parent.id, child_ru) not in existing:
                    db.add(
                        Category(
                            household_id=household.id,
                            parent_id=parent.id,
                            name_ru=child_ru,
                            name_en=child_en,
                            kind=kind,
                        )
                    )
    db.flush()


INCOME_RULE_CATEGORIES = ("Зарплата", "Пособия", "Проценты по вкладам")

# Built-in categories (Russian names) added in a DEFAULTS_VERSION, given once to older households.
CATEGORIES_ADDED_IN: dict[int, set[str]] = {3: {"Проценты по вкладам"}}

# Built-in rule patterns added in a DEFAULTS_VERSION, so households created earlier get them once.
RULES_ADDED_IN: dict[int, set[str]] = {
    3: {
        "starp saviem kontiem",
        "krājrīk",
        "krajrik",
        "nodoklis no noguldījuma",
        "nodoklis no noguldijuma",
        "depozīta procentu",
        "depozita procentu",
    },
    4: {"administratīvie izdevumi", "dzīvības apdrošināšan", "dzivibas apdrosinasan"},
}


def seed_rules(db: Session, household: Household, only: set[str] | None = None) -> None:
    """Create the built-in rules once per household (or, with `only`, just those patterns if
    missing: for rules added in a later DEFAULTS_VERSION). Users can delete or override them."""
    existing = set(
        db.scalars(
            select(CategoryRule.pattern).where(
                CategoryRule.household_id == household.id, CategoryRule.is_default.is_(True)
            )
        )
    )
    if existing and only is None:
        return
    by_name = {
        c.name_ru: c.id
        for c in db.scalars(select(Category).where(Category.household_id == household.id))
    }

    def add(pattern: str, **kw) -> None:
        if pattern in existing or (only is not None and pattern not in only):
            return
        existing.add(pattern)
        db.add(
            CategoryRule(
                household_id=household.id, pattern=pattern, priority=100, is_default=True, **kw
            )
        )

    for pattern in DEFAULT_TRANSFER_RULES:
        add(pattern, action=RuleAction.transfer)
    for name, patterns in DEFAULT_EXACT_RULES:
        if name not in by_name:  # the household deleted that category
            continue
        for p in patterns:
            add(p, match_type=RuleMatch.equals, category_id=by_name[name])
    for name, patterns in DEFAULT_CATEGORY_RULES:
        if name not in by_name:
            continue
        direction = RuleDirection.income if name in INCOME_RULE_CATEGORIES else RuleDirection.out
        for p in patterns:
            add(p, category_id=by_name[name], direction=direction)
    db.flush()


# Bump when DEFAULT_CATEGORIES or the default rules gain something existing households should get.
DEFAULTS_VERSION = 4


def ensure_defaults(db: Session, household: Household) -> None:
    """Give the household any built-in categories/rules added since it was last updated.

    Runs once per DEFAULTS_VERSION, so a default category or rule the user deleted stays deleted.
    """
    if household.defaults_version >= DEFAULTS_VERSION:
        return
    since = household.defaults_version
    if since < 2:  # new household (or one from before versioned additions): everything
        seed_categories(db, household)
        seed_rules(db, household)
    new_categories = set().union(*(c for v, c in CATEGORIES_ADDED_IN.items() if v > since))
    new_rules = set().union(*(r for v, r in RULES_ADDED_IN.items() if v > since))
    if since >= 2 and new_categories:
        seed_categories(db, household, only=new_categories)
    if new_rules:
        seed_rules(db, household, only=new_rules)
    household.defaults_version = DEFAULTS_VERSION
    db.flush()


def create_household(db: Session, name: str, currency: str = "EUR") -> Household:
    household = Household(name=name, currency=currency)
    db.add(household)
    db.flush()
    ensure_defaults(db, household)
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
