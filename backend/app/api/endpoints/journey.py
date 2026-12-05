import re
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.activity_logger import log_activity
from app.core.security import get_current_user
from app.db.database import get_db
from app.models.journey import UserJourney
from app.models.student import Student
from app.models.user import User
from app.schemas.journey import JourneyResponse, JourneySaveRequest

router = APIRouter()


def _extract_project_title(state: Dict[str, Any]) -> Optional[str]:
    """Extract a readable project title from the journey payload."""
    for key in ("blueprint", "setupSpec", "backendContract"):
        section = state.get(key)
        if isinstance(section, dict):
            title = section.get("title")
            if isinstance(title, str) and title.strip():
                return title.strip()

    selected_id = state.get("selectedIdeaId")
    ideas = state.get("ideas")
    if isinstance(selected_id, str) and isinstance(ideas, list):
        for idea in ideas:
            if isinstance(idea, dict) and idea.get("id") == selected_id:
                name = idea.get("name")
                if isinstance(name, str) and name.strip():
                    return name.strip()
    return None


def _parse_team_size(raw: Any) -> int:
    """Convert UI teamSize strings (e.g. 'Solo', '2-3') to an integer."""
    if isinstance(raw, int) and raw > 0:
        return raw
    if isinstance(raw, str):
        if raw.strip().lower() == "solo":
            return 1
        match = re.search(r"\d+", raw)
        if match:
            return max(1, int(match.group(0)))
    return 1


def _sync_student_profile(db: Session, user_id: int, profile: Dict[str, Any]) -> None:
    """Upsert the authenticated user's structured Student row alongside their journey JSON."""
    student = db.query(Student).filter(Student.user_id == user_id).first()
    if student is None:
        student = Student(user_id=user_id)
        db.add(student)

    hours = profile.get("hoursPerWeek")
    weeks = profile.get("weeks")
    available_time = None
    if hours is not None or weeks is not None:
        available_time = f"{hours or '?'} hrs/week · {weeks or '?'} weeks"

    resources = profile.get("resources")
    resources_str = ", ".join(str(r) for r in resources) if isinstance(resources, list) else str(resources or "")

    student.field_of_study = str(profile.get("fieldOfStudy") or "General")
    student.year_of_study = str(profile.get("yearOfStudy") or "")
    student.technical_skills = profile.get("skills") if isinstance(profile.get("skills"), list) else []
    student.programming_languages = profile.get("languages") if isinstance(profile.get("languages"), list) else []
    student.frameworks_and_tools = profile.get("frameworks") if isinstance(profile.get("frameworks"), list) else []
    student.ai_ml_knowledge = str(profile.get("aiKnowledge") or "")
    student.previous_projects = str(profile.get("previousProjects") or "")
    student.experience_level = str(profile.get("experienceLevel") or "")
    student.areas_of_interest = profile.get("interests") if isinstance(profile.get("interests"), list) else []
    student.preferred_project_domains = profile.get("domains") if isinstance(profile.get("domains"), list) else []
    student.career_goals = str(profile.get("careerGoal") or "")
    student.project_preferences = str(profile.get("projectType") or "")
    student.available_time = available_time or ""
    student.team_size = _parse_team_size(profile.get("teamSize"))
    student.available_resources = resources_str
    student.preferred_project_complexity = str(profile.get("complexity") or "")


@router.get("", response_model=JourneyResponse)
@router.get("/", response_model=JourneyResponse)
def get_journey(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Load the authenticated user's persisted journey workspace from PostgreSQL."""
    record = db.query(UserJourney).filter(UserJourney.user_id == current_user.id).first()
    if not record:
        return JourneyResponse(exists=False, user_id=current_user.id)

    return JourneyResponse(
        exists=True,
        user_id=record.user_id,
        stage=record.stage,
        project_title=record.project_title,
        xp=record.xp,
        state=record.state,
        updated_at=record.updated_at,
    )


@router.put("", response_model=JourneyResponse)
@router.put("/", response_model=JourneyResponse)
@router.post("", response_model=JourneyResponse)
@router.post("/", response_model=JourneyResponse)
def save_journey(
    req: JourneySaveRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Persist the authenticated user's journey workspace and student profile to PostgreSQL."""
    state = req.state or {}
    stage = str(state.get("stage") or "intro")
    raw_xp = state.get("xp", 0)
    xp = int(raw_xp) if isinstance(raw_xp, (int, float)) else 0
    project_title = _extract_project_title(state)

    try:
        record = db.query(UserJourney).filter(UserJourney.user_id == current_user.id).first()
        if record is None:
            record = UserJourney(
                user_id=current_user.id,
                stage=stage,
                project_title=project_title,
                xp=xp,
                state=state,
            )
            db.add(record)
        else:
            record.stage = stage
            record.project_title = project_title
            record.xp = xp
            record.state = state

        profile = state.get("profile")
        if isinstance(profile, dict) and profile:
            _sync_student_profile(db, current_user.id, profile)

        db.commit()
        db.refresh(record)
        log_activity(
            agent="Journey Persistence Agent [Neon Postgres]",
            success=True,
            error=None,
            warning_reason=None,
        )
        return JourneyResponse(
            exists=True,
            user_id=record.user_id,
            stage=record.stage,
            project_title=record.project_title,
            xp=record.xp,
            state=record.state,
            updated_at=record.updated_at,
        )
    except Exception as exc:
        db.rollback()
        log_activity(
            agent="Journey Persistence Agent [Neon Postgres]",
            success=False,
            error=f"{type(exc).__name__}: {str(exc)}",
            warning_reason="Reason: Failed to save user journey in PostgreSQL",
        )
        raise HTTPException(status_code=500, detail=f"Failed to save journey: {str(exc)}")


@router.delete("")
@router.delete("/")
def delete_journey(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Delete the authenticated user's saved journey workspace (e.g. on explicit flow reset)."""
    try:
        deleted = (
            db.query(UserJourney)
            .filter(UserJourney.user_id == current_user.id)
            .delete(synchronize_session=False)
        )
        db.commit()
        return {"deleted": bool(deleted)}
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to delete journey: {str(exc)}")
