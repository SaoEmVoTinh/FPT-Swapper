"""Server-side CLI to bootstrap or promote a SUPER_ADMIN account safely.

Usage:
    python bootstrap_admin.py <username_or_email>

This replaces automatic email-based role promotion during public registration.
"""

import sys

from sqlalchemy import func

from app.common.enums import AccountStatus, UserRole
from app.database.models import AuditLog, Student
from app.database.session import SessionLocal


def promote_super_admin(identifier: str) -> None:
    cleaned = identifier.strip().lower()
    if not cleaned:
        raise SystemExit("Usage: python bootstrap_admin.py <username_or_email>")

    db = SessionLocal()
    try:
        student = (
            db.query(Student)
            .filter(func.lower(Student.email) == cleaned)
            .first()
        )
        if student is None:
            raise SystemExit(f"Account not found: {cleaned}")

        student.role = UserRole.SUPER_ADMIN
        student.status = AccountStatus.ACTIVE
        db.add(
            AuditLog(
                actor_id=student.id,
                action="BOOTSTRAP_SUPER_ADMIN",
                entity_type="student",
                entity_id=student.id,
                details={"email": student.email},
            )
        )
        db.commit()
        print(f"Promoted {student.email} ({student.id}) to SUPER_ADMIN.")
    finally:
        db.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python bootstrap_admin.py <username_or_email>")
    promote_super_admin(sys.argv[1])
