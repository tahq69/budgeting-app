import secrets
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET = "dev-only-change-me"


class Settings(BaseSettings):
    """App settings, read from environment variables prefixed with BUDGET_."""

    model_config = SettingsConfigDict(env_prefix="BUDGET_", env_file=".env", extra="ignore")

    data_dir: Path = Path("./data")
    database_url: str | None = None
    # Change this in production: it signs the session cookie.
    secret_key: str = DEV_SECRET
    session_max_age_days: int = 30
    # Set to true when served over HTTPS so the session cookie is marked Secure.
    secure_cookies: bool = False
    static_dir: Path | None = None
    # Home Assistant app: only this client address may connect (the Supervisor's ingress proxy,
    # 172.30.32.2). Unset elsewhere. 127.0.0.1 is always allowed for the container health check.
    trusted_client: str | None = None
    # Automatic database snapshots in <data_dir>/backups: once a day, keeping this many.
    backup_schedule: bool = True
    backup_keep_daily: int = 14
    backup_keep_monthly: int = 12

    @property
    def db_path(self) -> Path | None:
        """The SQLite file, or None when another database is configured."""
        url = self.db_url
        return Path(url.removeprefix("sqlite:///")) if url.startswith("sqlite:///") else None

    @property
    def backup_dir(self) -> Path:
        return self.data_dir / "backups"

    def session_secret(self) -> str:
        """The configured secret, or one generated once and kept in the data folder."""
        if self.secret_key != DEV_SECRET:
            return self.secret_key
        path = self.data_dir / "secret_key"
        if not path.exists():
            self.data_dir.mkdir(parents=True, exist_ok=True)
            path.write_text(secrets.token_urlsafe(48))
        return path.read_text().strip()

    @property
    def db_url(self) -> str:
        if self.database_url:
            return self.database_url
        self.data_dir.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{(self.data_dir / 'budget.db').resolve()}"


settings = Settings()
