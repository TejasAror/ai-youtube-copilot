"""Initial empty migration.

Establishes the Alembic version table. The real schema will be designed
and added in a later phase.

Revision ID: 13d4c58341d6
Revises:
Create Date: 2026-09-05

"""
from typing import Sequence, Union

# revision identifiers, used by Alembic.
revision: str = "13d4c58341d6"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass