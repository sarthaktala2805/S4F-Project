"""add_vehicle_image_metadata

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-04 13:38:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0005'
down_revision: Union[str, Sequence[str], None] = '0004'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add nullable authentic vehicle photograph metadata columns to vehicles."""
    op.add_column('vehicles', sa.Column('image_url', sa.String(length=1024), nullable=True))
    op.add_column('vehicles', sa.Column('image_source_url', sa.String(length=1024), nullable=True))
    op.add_column('vehicles', sa.Column('image_attribution', sa.String(length=512), nullable=True))
    op.add_column('vehicles', sa.Column('image_license', sa.String(length=128), nullable=True))


def downgrade() -> None:
    """Remove vehicle photograph metadata columns."""
    op.drop_column('vehicles', 'image_license')
    op.drop_column('vehicles', 'image_attribution')
    op.drop_column('vehicles', 'image_source_url')
    op.drop_column('vehicles', 'image_url')
