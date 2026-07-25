import uuid
from datetime import datetime
from pydantic import BaseModel, ConfigDict
from app.models.system_job import JobType, JobStatus

class SystemJobBase(BaseModel):
    job_type: JobType
    target_tenant_schema: str | None = None
    target_tenant_name: str | None = None
    target_snapshot_id: str | None = None

class SystemJobCreate(SystemJobBase):
    pass

class SystemJobUpdate(BaseModel):
    status: JobStatus | None = None
    logs: str | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None

class SystemJobInDBBase(SystemJobBase):
    id: uuid.UUID
    status: JobStatus
    logs: str | None = None
    created_by: uuid.UUID | None = None
    created_at: datetime
    started_at: datetime | None = None
    completed_at: datetime | None = None
    
    model_config = ConfigDict(from_attributes=True)

class SystemJobResponse(SystemJobInDBBase):
    pass

class ResticSnapshotResponse(BaseModel):
    id: str
    time: datetime
    tree: str
    paths: list[str]
    hostname: str
    username: str
    tags: list[str] | None = None

