from typing import Optional

from pydantic import BaseModel, Field

from app.schemas.common import AudienceType


class FitSettings(BaseModel):
    spacing: str = "normal"
    line_height: str = "normal"
    scale: float = Field(default=1.0, ge=0.5, le=1.5)


class TemplateSettings(BaseModel):
    family: str = "asu"
    template_id: str = "asu-default"
    page_mode: str = "paged"
    layout: str = "one-page"
    fit: FitSettings = Field(default_factory=FitSettings)
    section_order: list[str] = Field(
        default_factory=lambda: ["education", "experience", "projects", "skills", "school"]
    )
    hidden_sections: list[str] = Field(default_factory=lambda: ["self_evaluation"])
    sidebar_sections: list[str] = Field(
        default_factory=lambda: ["education", "skills", "school"]
    )
    page_break_before: list[str] = Field(default_factory=list)


class ProfileInfo(BaseModel):
    name: str = ""
    target_role: str = ""
    headline_items: list[str] = Field(default_factory=list)
    city: str = ""
    birth_date: str = ""
    political_status: str = ""
    language: str = ""
    phone: str = ""
    email: str = ""
    wechat_or_portfolio: str = ""
    photo: str = ""


class BulletItem(BaseModel):
    id: str
    label: str = ""
    text: str = ""
    level: int = Field(default=0, ge=0, le=2)
    claim_id: Optional[str] = None


class EducationItem(BaseModel):
    id: str
    school: str = ""
    major_degree: str = ""
    dates: str = ""
    logo: str = ""
    bullets: list[BulletItem] = Field(default_factory=list)


class SubProjectItem(BaseModel):
    id: str
    name: str = ""
    subtitle: str = ""
    url: str = ""
    bullets: list[BulletItem] = Field(default_factory=list)


class ExperienceItem(BaseModel):
    id: str
    organization: str = ""
    logo: str = ""
    role: str = ""
    dates: str = ""
    bullets: list[BulletItem] = Field(default_factory=list)
    sub_projects: list[SubProjectItem] = Field(default_factory=list)


class ProjectItem(BaseModel):
    id: str
    organization: str = ""
    logo: str = ""
    name: str = ""
    subtitle: str = ""
    dates: str = ""
    url: str = ""
    bullets: list[BulletItem] = Field(default_factory=list)


class SkillItem(BaseModel):
    id: str
    label: str = ""
    text: str = ""
    claim_id: Optional[str] = None


class SchoolItem(BaseModel):
    id: str
    label: str = ""
    text: str = ""
    claim_id: Optional[str] = None


class SelfEvaluationItem(BaseModel):
    id: str
    label: str = ""
    text: str = ""
    claim_id: Optional[str] = None


class CanonicalResumeContent(BaseModel):
    schema_version: int = 1
    template: TemplateSettings = Field(default_factory=TemplateSettings)
    profile: ProfileInfo = Field(default_factory=ProfileInfo)
    education: list[EducationItem] = Field(default_factory=list)
    experience: list[ExperienceItem] = Field(default_factory=list)
    projects: list[ProjectItem] = Field(default_factory=list)
    skills: list[SkillItem] = Field(default_factory=list)
    school: list[SchoolItem] = Field(default_factory=list)
    self_evaluation: list[SelfEvaluationItem] = Field(default_factory=list)


class ResumeRecord(BaseModel):
    id: str
    title: str
    target_role: str = ""
    audience: AudienceType = "general"
    paired_resume_id: Optional[str] = None
    match_id: Optional[str] = None
    template_family: str = "asu"
    template_id: str = "asu-default"
    content: CanonicalResumeContent = Field(default_factory=CanonicalResumeContent)
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
