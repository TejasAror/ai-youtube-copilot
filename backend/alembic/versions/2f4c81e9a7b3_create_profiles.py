"""Create public.profiles and its trigger + RLS policies.

This migration is intentionally scoped to the application-owned
``public.profiles`` table. Supabase-managed ``auth.users`` is NOT modified by
Alembic; we only attach a trigger that reacts to new ``auth.users`` rows.

Revision ID: 2f4c81e9a7b3
Revises: 13d4c58341d6
Create Date: 2026-09-06

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "2f4c81e9a7b3"
down_revision: Union[str, None] = "13d4c58341d6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "profiles",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            comment="Supabase Auth user ID (auth.users.id).",
        ),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("avatar_url", sa.String(length=2048), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["id"], ["auth.users.id"], name="profiles_auth_users_id_fkey", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="profiles_pkey"),
        sa.UniqueConstraint("email", name="profiles_email_key"),
        schema="public",
    )

    # Auto-create a profile whenever Supabase Auth creates a user.
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.handle_new_user()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = public
        AS $$
        BEGIN
          INSERT INTO public.profiles (id, email, name, avatar_url)
          VALUES (
            NEW.id,
            NEW.email,
            COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'name', ''), NEW.email),
            NEW.raw_user_meta_data ->> 'avatar_url'
          )
          ON CONFLICT (id) DO NOTHING;
          RETURN NEW;
        END;
        $$;
        """
    )
    op.execute(
        """
        CREATE TRIGGER on_auth_user_created
        AFTER INSERT ON auth.users
        FOR EACH ROW
        EXECUTE FUNCTION public.handle_new_user();
        """
    )

    # Row Level Security: users can only touch their own profile.
    op.execute("ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;")
    op.execute(
        """
        CREATE POLICY profiles_select_own ON public.profiles
        FOR SELECT
        USING (auth.uid() = id);
        """
    )
    op.execute(
        """
        CREATE POLICY profiles_update_own ON public.profiles
        FOR UPDATE
        USING (auth.uid() = id);
        """
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS profiles_update_own ON public.profiles;")
    op.execute("DROP POLICY IF EXISTS profiles_select_own ON public.profiles;")
    op.execute("ALTER TABLE public.profiles DISABLE ROW LEVEL SECURITY;")
    op.execute("DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;")
    op.execute("DROP FUNCTION IF EXISTS public.handle_new_user;")
    op.drop_table("profiles", schema="public")