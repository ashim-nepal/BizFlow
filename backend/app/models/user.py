import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin
from app.models.enums import demo_type_enum, platform_role_enum


class User(Base, TimestampMixin):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(512), nullable=False)
    platform_role: Mapped[str] = mapped_column(
        platform_role_enum,
        nullable=False,
        default="user",
        server_default=text("'user'"),
    )
    is_demo: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    demo_type: Mapped[str | None] = mapped_column(demo_type_enum, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    deactivated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    __table_args__ = (
        CheckConstraint(
            "(is_demo AND expires_at IS NOT NULL) OR (NOT is_demo AND expires_at IS NULL)",
            name="demo_expiry",
        ),
        CheckConstraint(
            "(is_demo AND demo_type IS NOT NULL) OR (NOT is_demo AND demo_type IS NULL)",
            name="demo_type",
        ),
        CheckConstraint("NOT is_demo OR platform_role = 'user'", name="demo_role"),
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        Index(
            "idx_users_demo_expiry",
            "expires_at",
            postgresql_where=text("is_demo = TRUE"),
        ),
    )
