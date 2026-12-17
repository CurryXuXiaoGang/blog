"""Export the FastAPI OpenAPI schema to a JSON file.

Run via: uv run python -m scripts.export_openapi [output_path]

A fake database_url is used so the app can be constructed without connecting
to a real database. The lifespan (and therefore the connection pool) is never
started; app.openapi() only inspects route metadata.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

# Default output is apps/api/openapi.json relative to this script's parent directory.
_HERE = Path(__file__).parent
_DEFAULT_OUTPUT = _HERE.parent / "openapi.json"


def main(output: Path) -> None:
    from app.core.config import Settings
    from app.main import create_app

    settings = Settings(
        app_env="local",
        database_url="postgresql+psycopg://openapi:openapi@localhost:5432/openapi",
    )
    # create_app does not run the lifespan; app.openapi() needs no DB connection.
    app = create_app(settings=settings)
    schema = app.openapi()

    output.write_text(
        json.dumps(schema, sort_keys=True, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else _DEFAULT_OUTPUT
    main(path)
