"""add_phase5_ecosystem_tables

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-04 03:15:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0004'
down_revision: Union[str, Sequence[str], None] = '0003'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema with Phase 5 User Dashboard, SDG 17 Hub, and Reports tables."""
    op.create_table(
        'user_vehicles',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('vehicle_id', sa.Integer(), nullable=False),
        sa.Column('nickname', sa.String(length=120), nullable=True),
        sa.Column('current_soc_percent', sa.Float(), nullable=True),
        sa.Column('is_primary', sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ['user_id'],
            ['users.id'],
            name=op.f('fk_user_vehicles_user_id_users'),
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(
            ['vehicle_id'],
            ['vehicles.id'],
            name=op.f('fk_user_vehicles_vehicle_id_vehicles'),
            ondelete='CASCADE',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_user_vehicles')),
    )
    with op.batch_alter_table('user_vehicles', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_user_vehicles_user_id'), ['user_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_user_vehicles_vehicle_id'), ['vehicle_id'], unique=False)

    op.create_table(
        'saved_routes',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('vehicle_id', sa.Integer(), nullable=True),
        sa.Column('name', sa.String(length=160), nullable=False),
        sa.Column('origin_label', sa.String(length=255), nullable=False),
        sa.Column('destination_label', sa.String(length=255), nullable=False),
        sa.Column('origin_lat', sa.Float(), nullable=False),
        sa.Column('origin_lon', sa.Float(), nullable=False),
        sa.Column('destination_lat', sa.Float(), nullable=False),
        sa.Column('destination_lon', sa.Float(), nullable=False),
        sa.Column('route_geojson', sa.JSON(), nullable=False),
        sa.Column(
            'strategy',
            sa.Enum(
                'shortest',
                'fastest',
                'energy_efficient',
                'balanced',
                name='saved_route_strategy',
                native_enum=False,
            ),
            server_default='energy_efficient',
            nullable=False,
        ),
        sa.Column('provider', sa.String(length=64), server_default='osrm', nullable=False),
        sa.Column('distance_km', sa.Float(), nullable=False),
        sa.Column('duration_min', sa.Float(), nullable=False),
        sa.Column('predicted_kwh', sa.Float(), nullable=False),
        sa.Column(
            'calculation_method',
            sa.Enum(
                'physics',
                'ml_empirical',
                name='saved_route_calc_method',
                native_enum=False,
            ),
            server_default='physics',
            nullable=False,
        ),
        sa.Column('starting_soc_percent', sa.Float(), nullable=True),
        sa.Column('estimated_end_soc_percent', sa.Float(), nullable=True),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ['user_id'],
            ['users.id'],
            name=op.f('fk_saved_routes_user_id_users'),
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(
            ['vehicle_id'],
            ['vehicles.id'],
            name=op.f('fk_saved_routes_vehicle_id_vehicles'),
            ondelete='SET NULL',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_saved_routes')),
    )
    with op.batch_alter_table('saved_routes', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_saved_routes_user_id'), ['user_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_saved_routes_vehicle_id'), ['vehicle_id'], unique=False)

    op.create_table(
        'journeys',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('vehicle_id', sa.Integer(), nullable=True),
        sa.Column('saved_route_id', sa.Integer(), nullable=True),
        sa.Column('title', sa.String(length=160), nullable=False),
        sa.Column('origin_label', sa.String(length=255), nullable=False),
        sa.Column('destination_label', sa.String(length=255), nullable=False),
        sa.Column('route_geojson', sa.JSON(), nullable=True),
        sa.Column(
            'strategy',
            sa.Enum(
                'shortest',
                'fastest',
                'energy_efficient',
                'balanced',
                name='journey_strategy',
                native_enum=False,
            ),
            nullable=True,
        ),
        sa.Column('distance_km', sa.Float(), nullable=False),
        sa.Column('duration_min', sa.Float(), nullable=True),
        sa.Column('predicted_kwh', sa.Float(), nullable=False),
        sa.Column('actual_kwh', sa.Float(), nullable=True),
        sa.Column(
            'calculation_method',
            sa.Enum(
                'physics',
                'ml_empirical',
                name='journey_calc_method',
                native_enum=False,
            ),
            server_default='physics',
            nullable=False,
        ),
        sa.Column('start_soc_percent', sa.Float(), nullable=True),
        sa.Column('end_soc_percent', sa.Float(), nullable=True),
        sa.Column('ambient_temp_c', sa.Float(), nullable=True),
        sa.Column('road_condition', sa.String(length=64), nullable=True),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('traveled_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ['saved_route_id'],
            ['saved_routes.id'],
            name=op.f('fk_journeys_saved_route_id_saved_routes'),
            ondelete='SET NULL',
        ),
        sa.ForeignKeyConstraint(
            ['user_id'],
            ['users.id'],
            name=op.f('fk_journeys_user_id_users'),
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(
            ['vehicle_id'],
            ['vehicles.id'],
            name=op.f('fk_journeys_vehicle_id_vehicles'),
            ondelete='SET NULL',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_journeys')),
    )
    with op.batch_alter_table('journeys', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_journeys_saved_route_id'), ['saved_route_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_journeys_user_id'), ['user_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_journeys_vehicle_id'), ['vehicle_id'], unique=False)

    op.create_table(
        'sdg_partners',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('owner_user_id', sa.Integer(), nullable=True),
        sa.Column('organization_name', sa.String(length=200), nullable=False),
        sa.Column(
            'sector',
            sa.Enum(
                'ev_manufacturer',
                'charging_provider',
                'university',
                'research_institute',
                'renewable_energy',
                'policy_ngo',
                'fleet_operator',
                name='sdg_partner_sector',
                native_enum=False,
            ),
            nullable=False,
        ),
        sa.Column(
            'sdg_focus_area',
            sa.Enum(
                'clean_energy_grid',
                'charging_infrastructure',
                'open_telemetry_research',
                'battery_lifecycle',
                'fleet_electrification',
                'policy_standards',
                name='sdg_partner_focus_area',
                native_enum=False,
            ),
            nullable=False,
        ),
        sa.Column('country', sa.String(length=100), server_default='India', nullable=False),
        sa.Column('city', sa.String(length=120), nullable=True),
        sa.Column('website_url', sa.String(length=512), nullable=True),
        sa.Column('contact_email', sa.String(length=255), nullable=True),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column(
            'verification_status',
            sa.Enum(
                'pending',
                'verified',
                'rejected',
                name='sdg_verification_status',
                native_enum=False,
            ),
            server_default='pending',
            nullable=False,
        ),
        sa.Column('is_seed_sample', sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ['owner_user_id'],
            ['users.id'],
            name=op.f('fk_sdg_partners_owner_user_id_users'),
            ondelete='SET NULL',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_sdg_partners')),
    )
    with op.batch_alter_table('sdg_partners', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_sdg_partners_country'), ['country'], unique=False)
        batch_op.create_index(batch_op.f('ix_sdg_partners_organization_name'), ['organization_name'], unique=False)
        batch_op.create_index(batch_op.f('ix_sdg_partners_owner_user_id'), ['owner_user_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_sdg_partners_sdg_focus_area'), ['sdg_focus_area'], unique=False)
        batch_op.create_index(batch_op.f('ix_sdg_partners_sector'), ['sector'], unique=False)
        batch_op.create_index(batch_op.f('ix_sdg_partners_verification_status'), ['verification_status'], unique=False)

    op.create_table(
        'sdg_collaborations',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('partner_id', sa.Integer(), nullable=True),
        sa.Column('created_by_user_id', sa.Integer(), nullable=True),
        sa.Column('title', sa.String(length=200), nullable=False),
        sa.Column('summary', sa.Text(), nullable=False),
        sa.Column(
            'sector',
            sa.Enum(
                'ev_manufacturer',
                'charging_provider',
                'university',
                'research_institute',
                'renewable_energy',
                'policy_ngo',
                'fleet_operator',
                name='sdg_collab_sector',
                native_enum=False,
            ),
            nullable=False,
        ),
        sa.Column(
            'sdg_focus_area',
            sa.Enum(
                'clean_energy_grid',
                'charging_infrastructure',
                'open_telemetry_research',
                'battery_lifecycle',
                'fleet_electrification',
                'policy_standards',
                name='sdg_collab_focus_area',
                native_enum=False,
            ),
            nullable=False,
        ),
        sa.Column(
            'collaboration_type',
            sa.Enum(
                'research_data',
                'pilot_deployment',
                'charging_corridor',
                'curriculum_training',
                'renewable_integration',
                'policy_working_group',
                name='sdg_collab_type',
                native_enum=False,
            ),
            nullable=False,
        ),
        sa.Column('region_focus', sa.String(length=160), server_default='India', nullable=False),
        sa.Column(
            'status',
            sa.Enum(
                'open',
                'in_progress',
                'closed',
                name='sdg_collab_status',
                native_enum=False,
            ),
            server_default='open',
            nullable=False,
        ),
        sa.Column('contact_email', sa.String(length=255), nullable=True),
        sa.Column('external_url', sa.String(length=512), nullable=True),
        sa.Column('is_seed_sample', sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ['created_by_user_id'],
            ['users.id'],
            name=op.f('fk_sdg_collaborations_created_by_user_id_users'),
            ondelete='SET NULL',
        ),
        sa.ForeignKeyConstraint(
            ['partner_id'],
            ['sdg_partners.id'],
            name=op.f('fk_sdg_collaborations_partner_id_sdg_partners'),
            ondelete='CASCADE',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_sdg_collaborations')),
    )
    with op.batch_alter_table('sdg_collaborations', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_sdg_collaborations_created_by_user_id'), ['created_by_user_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_sdg_collaborations_partner_id'), ['partner_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_sdg_collaborations_sdg_focus_area'), ['sdg_focus_area'], unique=False)
        batch_op.create_index(batch_op.f('ix_sdg_collaborations_sector'), ['sector'], unique=False)
        batch_op.create_index(batch_op.f('ix_sdg_collaborations_status'), ['status'], unique=False)

    op.create_table(
        'reports',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('reporter_user_id', sa.Integer(), nullable=True),
        sa.Column(
            'target_type',
            sa.Enum(
                'vehicle',
                'station',
                'route',
                name='report_target_type',
                native_enum=False,
            ),
            nullable=False,
        ),
        sa.Column('target_id', sa.Integer(), nullable=True),
        sa.Column('field_name', sa.String(length=100), nullable=True),
        sa.Column('suggested_value', sa.String(length=512), nullable=True),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column('source_url', sa.String(length=1024), nullable=True),
        sa.Column(
            'status',
            sa.Enum(
                'open',
                'under_review',
                'resolved',
                'rejected',
                name='report_status',
                native_enum=False,
            ),
            server_default='open',
            nullable=False,
        ),
        sa.Column('admin_notes', sa.Text(), nullable=True),
        sa.Column('reviewed_by_user_id', sa.Integer(), nullable=True),
        sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ['reporter_user_id'],
            ['users.id'],
            name=op.f('fk_reports_reporter_user_id_users'),
            ondelete='SET NULL',
        ),
        sa.ForeignKeyConstraint(
            ['reviewed_by_user_id'],
            ['users.id'],
            name=op.f('fk_reports_reviewed_by_user_id_users'),
            ondelete='SET NULL',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_reports')),
    )
    with op.batch_alter_table('reports', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_reports_reporter_user_id'), ['reporter_user_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_reports_status'), ['status'], unique=False)
        batch_op.create_index(batch_op.f('ix_reports_target_id'), ['target_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_reports_target_type'), ['target_type'], unique=False)


def downgrade() -> None:
    """Downgrade schema by removing Phase 5 tables in reverse dependency order."""
    with op.batch_alter_table('reports', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_reports_target_type'))
        batch_op.drop_index(batch_op.f('ix_reports_target_id'))
        batch_op.drop_index(batch_op.f('ix_reports_status'))
        batch_op.drop_index(batch_op.f('ix_reports_reporter_user_id'))
    op.drop_table('reports')

    with op.batch_alter_table('sdg_collaborations', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sdg_collaborations_status'))
        batch_op.drop_index(batch_op.f('ix_sdg_collaborations_sector'))
        batch_op.drop_index(batch_op.f('ix_sdg_collaborations_sdg_focus_area'))
        batch_op.drop_index(batch_op.f('ix_sdg_collaborations_partner_id'))
        batch_op.drop_index(batch_op.f('ix_sdg_collaborations_created_by_user_id'))
    op.drop_table('sdg_collaborations')

    with op.batch_alter_table('sdg_partners', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_sdg_partners_verification_status'))
        batch_op.drop_index(batch_op.f('ix_sdg_partners_sector'))
        batch_op.drop_index(batch_op.f('ix_sdg_partners_sdg_focus_area'))
        batch_op.drop_index(batch_op.f('ix_sdg_partners_owner_user_id'))
        batch_op.drop_index(batch_op.f('ix_sdg_partners_organization_name'))
        batch_op.drop_index(batch_op.f('ix_sdg_partners_country'))
    op.drop_table('sdg_partners')

    with op.batch_alter_table('journeys', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_journeys_vehicle_id'))
        batch_op.drop_index(batch_op.f('ix_journeys_user_id'))
        batch_op.drop_index(batch_op.f('ix_journeys_saved_route_id'))
    op.drop_table('journeys')

    with op.batch_alter_table('saved_routes', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_saved_routes_vehicle_id'))
        batch_op.drop_index(batch_op.f('ix_saved_routes_user_id'))
    op.drop_table('saved_routes')

    with op.batch_alter_table('user_vehicles', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_user_vehicles_vehicle_id'))
        batch_op.drop_index(batch_op.f('ix_user_vehicles_user_id'))
    op.drop_table('user_vehicles')
