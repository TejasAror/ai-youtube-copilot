"""Add video processing metadata columns and video_analysis table.

Adds FFmpeg-extracted metadata columns to public.videos and creates the
public.video_analysis table for storing transcription results.

Revision ID: a2b3c4d5e6f7
Revises: 1af3f798ddb6
Create Date: 2026-09-06
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "a2b3c4d5e6f7"
down_revision: Union[str, None] = "1af3f798ddb6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Add processing metadata columns to public.videos
    op.add_column(
        "videos",
        sa.Column("width", sa.Integer(), nullable=True),
        schema="public",
    )
    op.add_column(
        "videos",
        sa.Column("height", sa.Integer(), nullable=True),
        schema="public",
    )
    op.add_column(
        "videos",
        sa.Column("fps", sa.Numeric(8, 2), nullable=True),
        schema="public",
    )
    op.add_column(
        "videos",
        sa.Column("has_audio", sa.Boolean(), nullable=True),
        schema="public",
    )
    op.add_column(
        "videos",
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        schema="public",
    )
    op.add_column(
        "videos",
        sa.Column("processing_error", sa.Text(), nullable=True),
        schema="public",
    )

    # Create public.video_analysis table
    op.create_table(
        "video_analysis",
        sa.Column(
            "id",
            sa.dialects.postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "video_id",
            sa.dialects.postgresql.UUID(as_uuid=True),
            sa.ForeignKey("public.videos.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column("transcript", sa.Text(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("topic", sa.String(512), nullable=True),
        sa.Column("audience", sa.String(512), nullable=True),
        sa.Column("tone", sa.String(128), nullable=True),
        sa.Column("key_topics", sa.JSON(), nullable=True),
        sa.Column("key_moments", sa.JSON(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        schema="public",
    )

    # Enable RLS on video_analysis
    op.execute("ALTER TABLE public.video_analysis ENABLE ROW LEVEL SECURITY")

    # Create RLS policies for video_analysis
    op.execute(
        """
        CREATE POLICY video_analysis_select_own ON public.video_analysis
            FOR SELECT
            USING (
                video_id IN (
                    SELECT id FROM public.videos WHERE user_id = auth.uid()
                )
            )
        """
    )
    op.execute(
        """
        CREATE POLICY video_analysis_insert_own ON public.video_analysis
            FOR INSERT
            WITH CHECK (
                video_id IN (
                    SELECT id FROM public.videos WHERE user_id = auth.uid()
                )
            )
        """
    )
    op.execute(
        """
        CREATE POLICY video_analysis_update_own ON public.video_analysis
            FOR UPDATE
            USING (
                video_id IN (
                    SELECT id FROM public.videos WHERE user_id = auth.uid()
                )
            )
        """
    )


def downgrade() -> None:
    # Drop video_analysis policies and table
    op.execute("DROP POLICY IF EXISTS video_analysis_update_own ON public.video_analysis")
    op.execute("DROP POLICY IF EXISTS video_analysis_insert_own ON public.video_analysis")
    op.execute("DROP POLICY IF EXISTS video_analysis_select_own ON public.video_analysis")
    op.execute("ALTER TABLE public.video_analysis DISABLE ROW LEVEL SECURITY")
    op.drop_table("video_analysis", schema="public")

    # Remove processing metadata columns from public.videos
    op.drop_column("videos", "processing_error", schema="public")
    op.drop_column("videos", "processed_at", schema="public")
    op.drop_column("videos", "has_audio", schema="public")
    op.drop_column("videos", "fps", schema="public")
    op.drop_column("videos", "height", schema="public")
    op.drop_column("videos", "width", schema="public")
