from __future__ import annotations

import ast
from pathlib import Path

# Root of the app package (apps/api/app/), three levels up from this test file
_APP_ROOT = Path(__file__).parent.parent.parent / "app"

# Allowlist: paths relative to _APP_ROOT → one-line reason
_ALLOWLIST: frozenset[str] = frozenset(
    {
        # SELECT 1 readiness probe — intentional direct SQL outside repository layer
        "core/db/health.py",
        # text("is_active IS TRUE") is a SQLAlchemy partial-index predicate in the table definition
        "core/legal/models.py",
    }
)


class _SqlViolationVisitor(ast.NodeVisitor):
    """Collect execute() attribute calls and sqlalchemy.text() calls."""

    def __init__(self) -> None:
        self.violations: list[tuple[int, str]] = []
        self._sqlalchemy_text_imported: bool = False

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:  # noqa: N802
        if node.module == "sqlalchemy" and any(a.name == "text" for a in node.names):
            self._sqlalchemy_text_imported = True
        self.generic_visit(node)

    def visit_Call(self, node: ast.Call) -> None:  # noqa: N802
        # (a) any .execute(...) attribute call — only repositories should do this
        if isinstance(node.func, ast.Attribute) and node.func.attr == "execute":
            self.violations.append((node.lineno, "execute() call"))
        # (b) text(...) where text is imported from sqlalchemy
        if (
            self._sqlalchemy_text_imported
            and isinstance(node.func, ast.Name)
            and node.func.id == "text"
        ):
            self.violations.append((node.lineno, "sqlalchemy.text() call"))
        self.generic_visit(node)


def test_layering__只有repositories发SQL() -> None:
    """Only repositories.py modules may call session.execute() or sqlalchemy.text()."""
    violations: list[str] = []

    for py_file in sorted(_APP_ROOT.rglob("*.py")):
        rel_path = py_file.relative_to(_APP_ROOT)
        rel_str = rel_path.as_posix()

        # Repositories are permitted to issue SQL
        if py_file.name == "repositories.py":
            continue

        # Allowlisted exceptions (see _ALLOWLIST above for reasons)
        if rel_str in _ALLOWLIST:
            continue

        source = py_file.read_text(encoding="utf-8")
        tree = ast.parse(source, filename=str(py_file))

        visitor = _SqlViolationVisitor()
        visitor.visit(tree)

        for lineno, reason in visitor.violations:
            violations.append(f"{rel_str}:{lineno}: {reason}")

    assert not violations, (
        "SQL must only be issued from repositories.py modules.\n"
        "Violations found:\n" + "\n".join(violations)
    )
