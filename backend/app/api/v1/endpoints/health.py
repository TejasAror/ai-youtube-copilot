from typing import Literal

from fastapi import APIRouter, Depends

from app.core.config import settings
from app.db.health import check_database_health
from app.schemas.health import HealthSchema

router = APIRouter(prefix="/health", tags=["health"])


@router.get("", response_model=HealthSchema)
async def health(database_ok: bool = Depends(check_database_health)) -> HealthSchema:
    """Report application and database health."""
    db_status: Literal["connected", "unavailable"] = "connected" if database_ok else "unavailable"
    return HealthSchema(
        status="ok" if database_ok else "degraded",
        database=db_status,
        version=settings.app_version,
    )