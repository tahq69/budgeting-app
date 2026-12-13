from app.i18n import tr
from app.importers import revolut, swedbank, swedbank_life
from app.importers.base import ParsedStatement, StatementError, decode

PARSERS = (swedbank, revolut)  # text (CSV) statements
BINARY_PARSERS = (swedbank_life,)  # Excel 97 (.xls) statements

OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"  # .xls (and other old Office files)


def parse_statement(data: bytes) -> ParsedStatement:
    """Detect the bank by the file's header and parse it."""
    if not data.strip():
        raise StatementError(tr("file_empty"))
    if data.startswith(OLE_MAGIC):
        for parser in BINARY_PARSERS:
            if parser.looks_like(data):
                return parser.parse(data)
        raise StatementError(tr("file_unknown_format"))
    text = decode(data)
    for parser in PARSERS:
        if parser.looks_like(text):
            return parser.parse(text)
    raise StatementError(tr("file_unknown_format"))
