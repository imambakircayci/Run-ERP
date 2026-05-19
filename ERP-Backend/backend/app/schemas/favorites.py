from pydantic import BaseModel, Field


class FavoritesResponse(BaseModel):
    favorite_route_ids: list[str] = Field(default_factory=list)


class FavoritesUpdateRequest(BaseModel):
    favorite_route_ids: list[str] = Field(default_factory=list)
