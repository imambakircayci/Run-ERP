from pydantic import BaseModel, Field


class UiLayoutSectionPatch(BaseModel):
    pinned_route_ids: list[str] = Field(default_factory=list)


class UiLayoutPatchRequest(BaseModel):
    sections: dict[str, UiLayoutSectionPatch]
