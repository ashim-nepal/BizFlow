
import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import URL, create_engine

# Load environment variables from backend/.env
BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env")

# Load PostgreSQL credentials
database_url = URL.create(
    drivername="postgresql+psycopg",
    username=os.environ["DB_USER"],
    password=os.environ["DB_PASSWORD"],
    host=os.environ["DB_HOST"],
    port=int(os.environ["DB_PORT"]),
    database=os.environ["DB_NAME"],
)

# Aiven CA certificate
CA_CERT_PATH = BACKEND_DIR / "certificates" / "ca.pem"

if not CA_CERT_PATH.is_file():
    raise FileNotFoundError(
        f"Aiven CA certificate not found: {CA_CERT_PATH}"
    )

# Create SQLAlchemy engine
engine = create_engine(
    database_url,
    connect_args={
        "sslmode": "verify-ca",
        "sslrootcert": str(CA_CERT_PATH),
    },
    pool_pre_ping=True,
    pool_size=2,
    max_overflow=1,
)

print("BizFlow database engine initialized. ",database_url)
