"""Settings come only from backend/.env (gitignored) or the environment."""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    db_server: str
    db_name: str
    db_user: str
    db_password: str
    db_driver: str = "ODBC Driver 17 for SQL Server"

    jwt_secret: str
    jwt_hours: int = 14

    sales_counter_id: int = 1
    default_added_by: str = "ADMIN"
    writes_enabled: bool = False

    kds_overdue_min: int = 15
    poll_seconds: int = 5
    upi_vpa: str = ""

    frontend_dist: Path = ROOT_DIR / "frontend" / "dist"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
