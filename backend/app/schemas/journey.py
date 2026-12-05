from datetime import datetime
from typing import Any, Dict, Optional
from pydantic import BaseModel


class JourneySaveRequest(BaseModel):
    """Payload for persisting a user's workspace/journey state."""

    state: Dict[str, Any]


class JourneyResponse(BaseModel):
    """Response representing the stored workspace/journey state."""

    exists: bool
    user_id: Optional[int] = None
    stage: Optional[str] = None
    project_title: Optional[str] = None
    xp: int = 0
    state: Optional[Dict[str, Any]] = None
    updated_at: Optional[datetime] = None
