"""What the API's schemas share: one annotated type and the base of the request bodies.

``UtcDateTime``: every timestamp the API serialises carries a UTC offset.
SQLite drops tzinfo on reload, so a stored UTC value comes back naive; this
type treats a naive value as UTC and converts an aware value to UTC, both on
validation and on serialisation (so a model built without validation is
covered too). Every ``datetime`` field under ``app/schemas/`` must use it;
``tests/test_api_timestamps_carry_utc_offset.py`` fails otherwise.
"""

from datetime import datetime, timezone
from typing import Annotated

from pydantic import AfterValidator, BaseModel, PlainSerializer, field_validator

from app.text import storable


class RequestModel(BaseModel):
    """Base of every request body. A string no database can keep (`app/text.py`) is refused with a
    422; it used to come back as a 500 out of the write."""

    @field_validator("*")
    @classmethod
    def _can_be_stored(cls, value):
        if isinstance(value, str) and storable(value) != value:
            raise ValueError("must not contain a NUL character or half of a surrogate pair")
        return value


def to_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


UtcDateTime = Annotated[
    datetime,
    AfterValidator(to_utc),
    PlainSerializer(to_utc, return_type=datetime),
]
