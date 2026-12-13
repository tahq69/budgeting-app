from app.importers import revolut, swedbank
from app.importers.base import ParsedStatement, StatementError, decode

PARSERS = (swedbank, revolut)


def parse_statement(data: bytes) -> ParsedStatement:
    """Detect the bank by the file's header and parse it."""
    if not data.strip():
        raise StatementError("Файл пустой")
    text = decode(data)
    for parser in PARSERS:
        if parser.looks_like(text):
            return parser.parse(text)
    raise StatementError(
        "Формат файла не распознан. Поддерживаются CSV-выписки Swedbank и Revolut."
    )
