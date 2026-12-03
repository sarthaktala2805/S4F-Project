"""add_ml_models_table

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-03 22:05:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0002'
down_revision: Union[str, Sequence[str], None] = '0001'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'ml_models',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('version', sa.String(length=64), nullable=False),
        sa.Column('algorithm', sa.String(length=128), nullable=False),
        sa.Column('training_dataset_name', sa.String(length=255), nullable=False),
        sa.Column('training_dataset_license', sa.String(length=512), nullable=False),
        sa.Column('covered_categories', sa.JSON(), nullable=False),
        sa.Column('real_validation_metrics', sa.JSON(), nullable=False),
        sa.Column('limitations_disclosure', sa.Text(), nullable=False),
        sa.Column('artifact_path', sa.String(length=512), nullable=True),
        sa.Column('is_active', sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column('trained_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_ml_models')),
    )
    with op.batch_alter_table('ml_models', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_ml_models_version'), ['version'], unique=True)


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('ml_models', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_ml_models_version'))

    op.drop_table('ml_models')
