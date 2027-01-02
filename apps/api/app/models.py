from __future__ import annotations

# Import Base so its metadata is available for Alembic; downstream changes add model imports here.
from app.content import models as content_models  # noqa: F401
from app.content.author_data import models as author_data_models  # noqa: F401
from app.content.authors import models as author_models  # noqa: F401
from app.content.follows import models as follow_models  # noqa: F401
from app.content.interactions import models as interaction_models  # noqa: F401
from app.content.media import models as media_models  # noqa: F401
from app.content.review import models as review_models  # noqa: F401
from app.core.db.base import Base
from app.core.readers import models as reader_models  # noqa: F401
from app.core.writers import models as writer_models  # noqa: F401

__all__ = ["Base"]
