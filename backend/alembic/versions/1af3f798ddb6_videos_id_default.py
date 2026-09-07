"""Add server default for public.videos.id.

The initial videos migration did not give ``id`` a default, which broke inserts
that relied on the database to generate the UUID. This migration sets a server
default of ``gen_random_uuid()`` on the existing column.

Revision ID: 1af3f798ddb6
Revises: 5f80826e7ce8
Create Date: 2026-09-06
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "1af3f798ddb6"
down_revision: Union[str, None] = "5f80826e7ce8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE public.videos ALTER COLUMN id SET DEFAULT gen_random_uuid();"
    )


def downgrade() -> None:
    op.execute(
        "ALTER TABLE public.videos ALTER COLUMN id DROP DEFAULT;"
    )
