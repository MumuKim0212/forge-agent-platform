"""Text that every database we run on can store.

Postgres has no way to keep a NUL character in a text column, and nothing can encode a lone surrogate
as UTF-8, so either one makes the whole write fail. SQLite, the development store, takes the NUL: a
run there says nothing about it.

Text a user sends is refused (`schemas/types.RequestModel`). Text an agent wrote, or its program
printed, is cleaned here: there is nobody to ask for it again, and it must not cost the build."""

import re

_UNSTORABLE = re.compile("[\x00\ud800-\udfff]")


def storable(text: str) -> str:
    """`text` with every character no database can keep replaced by U+FFFD, one for one."""
    return _UNSTORABLE.sub("\ufffd", text)
