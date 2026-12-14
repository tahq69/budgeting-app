"""User-facing API messages in Russian and English.

The web app sends its UI language in `Accept-Language`; `LanguageMiddleware` stores it for the
request and `tr()` picks the message. The frontend shows the text as it arrives.
"""

from contextvars import ContextVar

from starlette.types import ASGIApp, Receive, Scope, Send

LANGUAGES = ("ru", "en")
DEFAULT_LANGUAGE = "ru"

_language: ContextVar[str] = ContextVar("language", default=DEFAULT_LANGUAGE)

MESSAGES: dict[str, dict[str, str]] = {
    "not_authenticated": {"ru": "Нужно войти", "en": "Not signed in"},
    "already_set_up": {"ru": "Бюджет уже создан", "en": "Already set up"},
    "invalid_login": {"ru": "Неверный логин или пароль", "en": "Wrong username or password"},
    "wrong_password": {"ru": "Текущий пароль неверный", "en": "The current password is wrong"},
    "username_taken": {"ru": "Такой логин уже занят", "en": "This username is taken"},
    "account_not_found": {"ru": "Счёт не найден", "en": "Account not found"},
    "account_exists": {
        "ru": "Счёт с таким названием уже есть",
        "en": "An account with this name exists",
    },
    "account_has_transactions": {
        "ru": "На счёте есть операции, его можно только отправить в архив",
        "en": "The account has transactions; archive it instead",
    },
    "unknown_owner": {"ru": "Неизвестный владелец", "en": "Unknown owner"},
    "category_not_found": {"ru": "Категория не найдена", "en": "Category not found"},
    "category_exists": {"ru": "Такая категория уже есть", "en": "This category already exists"},
    "unknown_parent": {"ru": "Неизвестная родительская категория", "en": "Unknown parent category"},
    "kind_must_match_parent": {
        "ru": "Тип должен совпадать с родительской категорией",
        "en": "The kind must match the parent category",
    },
    "unknown_category": {"ru": "Неизвестная категория", "en": "Unknown category"},
    "pick_category": {"ru": "Выберите категорию", "en": "Pick a category"},
    "debt_not_found": {"ru": "Долг не найден", "en": "Debt not found"},
    "backup_not_found": {"ru": "Резервная копия не найдена", "en": "Backup not found"},
    "backup_invalid": {
        "ru": "Это не резервная копия бюджета (нужен файл budget.db или копия из этого раздела).",
        "en": "This is not a budget backup (use a budget.db file or a backup from this page).",
    },
    "forbidden_client": {
        "ru": "Доступ только через Home Assistant.",
        "en": "Access only through Home Assistant.",
    },
    "schedule_empty": {
        "ru": (
            "В тексте не найдено ни одной строки графика (дата, остаток, основной долг, проценты)."
        ),
        "en": "No schedule rows found (date, balance, principal, interest).",
    },
    "schedule_needs_principal": {
        "ru": "Укажите столбец с основным долгом или с полной суммой платежа.",
        "en": "Choose the column with the principal or with the whole payment.",
    },
    "schedule_bad_line": {
        "ru": "Строка {line}: не удалось прочитать дату и суммы графика.",
        "en": "Line {line}: could not read the schedule date and amounts.",
    },
    "import_not_found": {"ru": "Импорт не найден", "en": "Import not found"},
    "rule_not_found": {"ru": "Правило не найдено", "en": "Rule not found"},
    "transaction_not_found": {"ru": "Операция не найдена", "en": "Transaction not found"},
    "transfer_not_found": {"ru": "Перевод не найден", "en": "Transfer not found"},
    "mirror_readonly": {
        "ru": "Эта запись создана по переводу. Меняйте исходный платёж.",
        "en": "This entry comes from a transfer. Change the original payment instead.",
    },
    "transfer_has_other_side": {
        "ru": "У этого перевода уже есть вторая сторона в другом счёте.",
        "en": "This transfer already has its other side in another account.",
    },
    "pick_two_accounts": {"ru": "Выберите два разных счёта", "en": "Pick two different accounts"},
    "bad_month": {"ru": "Месяц должен быть в формате ГГГГ-ММ", "en": "The month must be YYYY-MM"},
    "file_too_large": {"ru": "Файл больше 10 МБ", "en": "The file is larger than 10 MB"},
    "file_empty": {"ru": "Файл пустой", "en": "The file is empty"},
    "file_unknown_format": {
        "ru": (
            "Формат файла не распознан. Поддерживаются CSV-выписки Swedbank и Revolut "
            "и XLS-выписки Swedbank Life Insurance."
        ),
        "en": (
            "Unknown file format. Swedbank and Revolut CSV statements and Swedbank Life "
            "Insurance XLS statements are supported."
        ),
    },
    "file_unknown_encoding": {"ru": "Неизвестная кодировка файла", "en": "Unknown file encoding"},
    "bad_amount": {
        "ru": "Не удалось прочитать сумму: {value}",
        "en": "Can't read the amount: {value}",
    },
    "bad_date": {"ru": "Строка {line}: неверная дата", "en": "Line {line}: invalid date"},
    "too_few_columns": {
        "ru": "Строка {line}: ожидалось 10+ колонок, найдено {found}",
        "en": "Line {line}: expected 10+ columns, found {found}",
    },
}


def tr(key: str, **params: object) -> str:
    """The message `key` in the current request's language."""
    texts = MESSAGES[key]
    text = texts.get(_language.get()) or texts[DEFAULT_LANGUAGE]
    return text.format(**params) if params else text


def pick_language(accept_language: str | None) -> str:
    """First supported language in an Accept-Language header, e.g. "en-GB,en;q=0.9" -> "en"."""
    for part in (accept_language or "").split(","):
        code = part.split(";")[0].strip().lower()[:2]
        if code in LANGUAGES:
            return code
    return DEFAULT_LANGUAGE


class LanguageMiddleware:
    """Sets the language used by `tr()` from the request's Accept-Language header."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        header = dict(scope["headers"]).get(b"accept-language", b"").decode("latin-1")
        token = _language.set(pick_language(header))
        try:
            await self.app(scope, receive, send)
        finally:
            _language.reset(token)
