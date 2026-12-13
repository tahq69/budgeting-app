from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """App settings, read from environment variables prefixed with BUDGET_."""

    model_config = SettingsConfigDict(env_prefix="BUDGET_", env_file=".env", extra="ignore")

    data_dir: Path = Path("./data")
    database_url: str | None = None
    # Change this in production: it signs the session cookie.
    secret_key: str = "dev-only-change-me"
    session_max_age_days: int = 30
    # Set to true when served over HTTPS so the session cookie is marked Secure.
    secure_cookies: bool = False
    static_dir: Path | None = None

    @property
    def db_url(self) -> str:
        if self.database_url:
            return self.database_url
        self.data_dir.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{(self.data_dir / 'budget.db').resolve()}"


settings = Settings()
