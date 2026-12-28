from typing import Literal

VerificationStatus = Literal["已确认", "待确认", "已过期", "不采用"]
ResponsibilityLevel = Literal["参与", "负责模块", "主导方案或交付", "项目负责人"]
AudienceType = Literal["general", "hr", "tech"]
CommentAuthorType = Literal["user", "gate", "ai_match"]
CommentSeverity = Literal["info", "warning", "blocker"]
CommentStatus = Literal["open", "resolved", "dismissed"]
SnapshotTriggerType = Literal["manual", "auto", "export", "application"]
ExportFormat = Literal["html", "pdf", "latex"]
ExportMode = Literal["final", "draft"]
WorkspaceMode = Literal["real", "demo"]
