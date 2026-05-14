from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class NotePage(BaseModel):
    id: str = Field(max_length=64)
    title: str = Field(default="Not", max_length=100)
    content: str = Field(default="", max_length=50_000)


class NotesUpdateRequest(BaseModel):
    pages: list[NotePage] = Field(default_factory=list, max_length=20)


class NotesResponse(BaseModel):
    pages: list[NotePage] = Field(default_factory=list)


TaskLane = Literal["assigned", "in_progress", "delayed", "completed"]
TaskPriority = Literal["high", "medium", "low"]


class TaskItem(BaseModel):
    id: str = Field(max_length=64)
    text: str = Field(max_length=500)
    done: bool = False
    date: str = Field(max_length=10, description="ISO date: YYYY-MM-DD")
    lane: TaskLane | None = Field(
        default=None,
        description="Kanban sütunu; None ise istemci geriye dönük olarak date/done ile türetir.",
    )
    priority: TaskPriority | None = Field(default=None, description="Öncelik rozeti")

    @field_validator("date")
    @classmethod
    def validate_date(cls, v: str) -> str:
        if not _ISO_DATE_RE.match(v):
            raise ValueError("date must be in YYYY-MM-DD format")
        return v


class TasksUpdateRequest(BaseModel):
    tasks: list[TaskItem] = Field(default_factory=list, max_length=500)


class TasksResponse(BaseModel):
    tasks: list[TaskItem] = Field(default_factory=list)
