from typing import Literal

from pydantic import BaseModel


class HealthSchema(BaseModel):
    status: Literal["ok", "degraded"]
    database: Literal["connected", "unavailable"]
    version: str