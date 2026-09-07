from fastapi import Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.session import get_db


def check_database_health(session: Session = Depends(get_db)) -> bool:
    """Return True if PostgreSQL answers a trivial query, False otherwise.

    The failure is intentionally swallowed here: health endpoints should
    report status rather than raise.
    """
    try:
        session.execute(text("SELECT 1"))
        return True
    except Exception:
        return False