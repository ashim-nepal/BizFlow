from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings


def _build_connect_args() -> dict:
    args: dict = {}
    sslmode = settings.db_sslmode
    sslrootcert = settings.db_sslrootcert
    if not sslrootcert:
        default_cert = Path(__file__).resolve().parents[2] / "certificates" / "ca.pem"
        if default_cert.is_file():
            sslrootcert = str(default_cert)
            if sslmode == "prefer":
                sslmode = "verify-ca"
    if sslmode:
        args["sslmode"] = sslmode
    if sslrootcert:
        args["sslrootcert"] = sslrootcert
    return args


engine = create_engine(
    settings.sql_alchemy_database_url,
    connect_args=_build_connect_args(),
    pool_pre_ping=True,
    pool_size=5,
    max_overflow=5,
    future=True,
)


@event.listens_for(Engine, "connect")
def _set_connection_timezone(dbapi_connection, connection_record) -> None:
    """Force UTC on every connection so server-side timestamps are UTC."""
    cursor = dbapi_connection.cursor()
    cursor.execute("SET TIME ZONE 'UTC'")
    cursor.close()


SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False, class_=Session)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
