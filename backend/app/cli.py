"""BizFlow management CLI.

Usage:
    python -m app.cli seed-superadmin
    python -m app.cli purge-demo
"""

import argparse
import sys

from sqlalchemy import select


def cmd_seed_superadmin(_args: argparse.Namespace) -> int:
    from app.core.config import settings
    from app.core.database import SessionLocal
    from app.core.security import hash_password
    from app.models import User

    email = (settings.superadmin_email or "").strip().lower()
    password = settings.superadmin_password or ""
    full_name = settings.superadmin_full_name or "BizFlow Superadmin"

    if not email or not password:
        print(
            "ERROR: SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD must be set "
            "(see backend/.env.example).",
            file=sys.stderr,
        )
        return 1

    with SessionLocal() as db:
        user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
        if user is None:
            user = User(
                email=email,
                full_name=full_name,
                password_hash=hash_password(password),
                platform_role="superadmin",
                is_active=True,
            )
            db.add(user)
            db.commit()
            print(f"Created superadmin: {email}")
            return 0

        changed = False
        if user.platform_role != "superadmin":
            user.platform_role = "superadmin"
            changed = True
        if not user.is_active:
            user.is_active = True
            changed = True
        if changed:
            db.commit()
            print(f"Superadmin {email} updated (role/is_active ensured).")
        else:
            # Idempotent re-run: never rotates an existing password.
            print(f"Superadmin {email} already present; no changes.")
        return 0


def cmd_purge_demo(_args: argparse.Namespace) -> int:
    """T-235: cron-friendly purge trigger for hosts without long-lived
    workers (layer 3 of the expiry enforcement trio)."""
    from app.core.database import SessionLocal
    from app.modules.demo.service import purge_expired

    with SessionLocal() as db:
        purged = purge_expired(db)
        db.commit()
    print(f"Purged {purged} expired demo account(s).")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="app.cli", description="BizFlow management commands")
    sub = parser.add_subparsers(dest="command", required=True)

    seed = sub.add_parser(
        "seed-superadmin",
        help="Idempotently create/ensure the superadmin account from SUPERADMIN_* env",
    )
    seed.set_defaults(func=cmd_seed_superadmin)

    purge = sub.add_parser(
        "purge-demo",
        help="Delete expired demo accounts (set-based batch) and audit the purge",
    )
    purge.set_defaults(func=cmd_purge_demo)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
