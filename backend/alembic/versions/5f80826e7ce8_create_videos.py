"""Create public.videos with RLS.

This migration adds the application-owned video metadata table. It does NOT
touch ``auth.users``. The FK points at ``public.profiles.id`` (which itself
references ``auth.users.id``).

Storage (Supabase Storage bucket "videos") is managed separately — see the
application code. This migration only manages the database table and its RLS.

Revision ID: 5f80826e7ce8
Revises: 2f4c81e9a7b3
Create Date: 2026-09-06
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "5f80826e7ce8"
down_revision: Union[str, None] = "2f4c81e9a7b3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "videos",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("filename", sa.String(length=512), nullable=False),
        sa.Column("storage_url", sa.String(length=2048), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("duration", sa.Numeric(10, 3), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["public.profiles.id"], name="videos_user_id_fkey",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="videos_pkey"),
        schema="public",
    )
    op.create_index(
        "ix_videos_user_id", "videos", ["user_id"], schema="public"
    )

    # Row Level Security: users can only access their own videos.
    op.execute("ALTER TABLE public.videos ENABLE ROW LEVEL SECURITY;")
    op.execute(
        """
        CREATE POLICY videos_select_own ON public.videos
        FOR SELECT
        USING (auth.uid() = user_id);
        """
    )
    op.execute(
        """
        CREATE POLICY videos_insert_own ON public.videos
        FOR INSERT
        WITH CHECK (auth.uid() = user_id);
        """
    )
    op.execute(
        """
        CREATE POLICY videos_update_own ON public.videos
        FOR UPDATE
        USING (auth.uid() = user_id);
        """
    )
    op.execute(
        """
        CREATE POLICY videos_delete_own ON public.videos
        FOR DELETE
        USING (auth.uid() = user_id);
        """
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS videos_delete_own ON public.videos;")
    op.execute("DROP POLICY IF EXISTS videos_update_own ON public.videos;")
    op.execute("DROP POLICY IF EXISTS videos_insert_own ON public.videos;")
    op.execute("DROP POLICY IF EXISTS videos_select_own ON public.videos;")
    op.execute("ALTER TABLE public.videos DISABLE ROW LEVEL SECURITY;")
    op.drop_index("ix_videos_user_id", table_name="videos", schema="public")
    op.drop_table("videos", schema="public")
