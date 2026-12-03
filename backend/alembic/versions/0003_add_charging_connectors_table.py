"""add_charging_connectors_table

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-03 23:20:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0003'
down_revision: Union[str, Sequence[str], None] = '0002'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'charging_connectors',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('station_id', sa.Integer(), nullable=False),
        sa.Column('connector_type', sa.String(length=64), nullable=False),
        sa.Column('power_kw', sa.Float(), nullable=True),
        sa.Column('count', sa.Integer(), nullable=True),
        sa.Column(
            'provenance_status',
            sa.Enum(
                'verified',
                'estimated',
                'unknown',
                'unavailable',
                name='connector_provenance_status',
                native_enum=False,
            ),
            server_default='unknown',
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ['station_id'],
            ['charging_stations.id'],
            name=op.f('fk_charging_connectors_station_id_charging_stations'),
            ondelete='CASCADE',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_charging_connectors')),
    )
    with op.batch_alter_table('charging_connectors', schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f('ix_charging_connectors_connector_type'),
            ['connector_type'],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f('ix_charging_connectors_station_id'),
            ['station_id'],
            unique=False,
        )


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('charging_connectors', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_charging_connectors_station_id'))
        batch_op.drop_index(batch_op.f('ix_charging_connectors_connector_type'))

    op.drop_table('charging_connectors')
