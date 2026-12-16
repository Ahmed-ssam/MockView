"""hiring platform: companies, positions, applicants, invitations, proctoring, recordings, e-mail outbox;
practice extras (daily challenges, goals); question types, response style and integrity scores.

Written to be safe on an existing desktop database: on SQLite only plain ADD COLUMN and CREATE INDEX are used (no
table rebuilds, so no data is copied or dropped). Check constraints and foreign keys on the new columns of existing
tables are added on PostgreSQL, where ALTER TABLE supports them.

Revision ID: 0007
Revises: 0006
"""
from alembic import op
import sqlalchemy as sa

revision = '0007'
down_revision = '0006'
branch_labels = None
depends_on = None

TZ = sa.DateTime(timezone=True)


def _id():
    return sa.Column('id', sa.String(36), primary_key=True)


def _pg() -> bool:
    return op.get_bind().dialect.name == 'postgresql'


def upgrade() -> None:
    pg = _pg()

    # ------------------------------------------------------------------ new tables
    op.create_table(
        'organizations', _id(),
        sa.Column('name', sa.String(160), nullable=False),
        sa.Column('slug', sa.String(80), nullable=False, unique=True),
        sa.Column('owner_id', sa.String(36), sa.ForeignKey('user_profiles.id', ondelete='RESTRICT'), nullable=False, index=True),
        sa.Column('website', sa.String(200)),
        sa.Column('timezone', sa.String(64), nullable=False, server_default='UTC'),
        sa.Column('settings', sa.JSON, nullable=False),
        sa.Column('created_at', TZ, nullable=False),
    )
    op.create_table(
        'organization_members', _id(),
        sa.Column('org_id', sa.String(36), sa.ForeignKey('organizations.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('user_id', sa.String(36), sa.ForeignKey('user_profiles.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('role', sa.String(12), nullable=False),
        sa.Column('created_at', TZ, nullable=False),
        sa.UniqueConstraint('org_id', 'user_id', name='uq_member_org_user'),
        sa.CheckConstraint("role IN ('owner','admin','recruiter','viewer')", name='ck_member_role'),
    )
    op.create_table(
        'job_positions', _id(),
        sa.Column('org_id', sa.String(36), sa.ForeignKey('organizations.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('title', sa.String(160), nullable=False),
        sa.Column('description', sa.Text, nullable=False),
        sa.Column('specialization_slug', sa.String(100), nullable=False),
        sa.Column('level', sa.String(20), nullable=False),
        sa.Column('difficulty', sa.String(20), nullable=False),
        sa.Column('language', sa.String(5), nullable=False),
        sa.Column('interview_types', sa.String(10), nullable=False),
        sa.Column('schedule_mode', sa.String(14), nullable=False),
        sa.Column('technical_duration_min', sa.Integer, nullable=False),
        sa.Column('hr_duration_min', sa.Integer, nullable=False),
        sa.Column('technical_questions', sa.Integer, nullable=False),
        sa.Column('hr_questions', sa.Integer, nullable=False),
        sa.Column('question_source', sa.String(10), nullable=False),
        sa.Column('coding_count', sa.Integer, nullable=False),
        sa.Column('coding_category', sa.String(40)),
        sa.Column('coding_language', sa.String(20)),
        sa.Column('coding_difficulty', sa.String(10)),
        sa.Column('scenario_count', sa.Integer, nullable=False),
        sa.Column('expected_applicants', sa.Integer),
        sa.Column('accept_count', sa.Integer),
        sa.Column('max_warnings', sa.Integer, nullable=False),
        sa.Column('require_camera', sa.Boolean, nullable=False),
        sa.Column('record_video', sa.Boolean, nullable=False),
        sa.Column('review_accuracy_threshold', sa.Float, nullable=False),
        sa.Column('review_integrity_threshold', sa.Float, nullable=False),
        sa.Column('status', sa.String(10), nullable=False),
        sa.Column('created_by', sa.String(36)),
        sa.Column('created_at', TZ, nullable=False),
        sa.Column('updated_at', TZ, nullable=False),
        sa.CheckConstraint("interview_types IN ('technical','hr','both')", name='ck_position_types'),
        sa.CheckConstraint("schedule_mode IN ('back_to_back','separate')", name='ck_position_schedule'),
        sa.CheckConstraint("question_source IN ('ai','company','mixed')", name='ck_position_source'),
        sa.CheckConstraint("status IN ('draft','open','closed')", name='ck_position_status'),
        sa.CheckConstraint("technical_questions BETWEEN 3 AND 10 AND hr_questions BETWEEN 3 AND 10", name='ck_position_counts'),
        sa.CheckConstraint("max_warnings BETWEEN 1 AND 20", name='ck_position_warnings'),
    )
    op.create_table(
        'position_questions', _id(),
        sa.Column('position_id', sa.String(36), sa.ForeignKey('job_positions.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('interview_kind', sa.String(10), nullable=False),
        sa.Column('qtype', sa.String(10), nullable=False),
        sa.Column('text', sa.Text, nullable=False),
        sa.Column('expected_answer', sa.Text),
        sa.Column('payload', sa.JSON),
        sa.Column('sort_order', sa.Integer, nullable=False),
        sa.Column('review_status', sa.String(16), nullable=False),
        sa.Column('review', sa.JSON),
        sa.Column('created_at', TZ, nullable=False),
        sa.CheckConstraint("interview_kind IN ('technical','hr')", name='ck_pq_kind'),
        sa.CheckConstraint("qtype IN ('verbal','coding','scenario')", name='ck_pq_qtype'),
        sa.CheckConstraint("review_status IN ('pending','valid','needs_revision','approved')", name='ck_pq_review'),
    )
    op.create_table(
        'applicant_imports', _id(),
        sa.Column('position_id', sa.String(36), sa.ForeignKey('job_positions.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('source', sa.String(20), nullable=False),
        sa.Column('filename', sa.String(200)),
        sa.Column('total_rows', sa.Integer, nullable=False),
        sa.Column('created_count', sa.Integer, nullable=False),
        sa.Column('skipped_count', sa.Integer, nullable=False),
        sa.Column('column_map', sa.JSON, nullable=False),
        sa.Column('errors', sa.JSON, nullable=False),
        sa.Column('created_by', sa.String(36)),
        sa.Column('created_at', TZ, nullable=False),
    )
    op.create_table(
        'applicants', _id(),
        sa.Column('org_id', sa.String(36), sa.ForeignKey('organizations.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('position_id', sa.String(36), sa.ForeignKey('job_positions.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('import_id', sa.String(36), sa.ForeignKey('applicant_imports.id', ondelete='SET NULL')),
        sa.Column('full_name', sa.String(160), nullable=False),
        sa.Column('email', sa.String(254), nullable=False),
        sa.Column('email_normalized', sa.String(254), nullable=False),
        sa.Column('phone', sa.String(40)),
        sa.Column('cv_url', sa.String(500)),
        sa.Column('cv_text', sa.Text),
        sa.Column('extra', sa.JSON, nullable=False),
        sa.Column('source', sa.String(20), nullable=False),
        sa.Column('status', sa.String(16), nullable=False),
        sa.Column('flags', sa.JSON, nullable=False),
        sa.Column('review_required', sa.Boolean, nullable=False),
        sa.Column('decision', sa.String(12)),
        sa.Column('decision_note', sa.Text),
        sa.Column('decided_by', sa.String(36)),
        sa.Column('decided_at', TZ),
        sa.Column('created_at', TZ, nullable=False),
        sa.UniqueConstraint('position_id', 'email_normalized', name='uq_applicant_position_email'),
        sa.CheckConstraint("status IN ('imported','invited','verified','in_progress','completed','needs_review',"
                           "'disqualified')", name='ck_applicant_status'),
        sa.CheckConstraint("decision IS NULL OR decision IN ('accepted','rejected','shortlisted')", name='ck_applicant_decision'),
    )
    op.create_table(
        'invitations', _id(),
        sa.Column('position_id', sa.String(36), sa.ForeignKey('job_positions.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('applicant_id', sa.String(36), sa.ForeignKey('applicants.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('kinds', sa.String(10), nullable=False),
        sa.Column('starts_at', TZ, nullable=False),
        sa.Column('duration_min', sa.Integer, nullable=False),
        sa.Column('join_early_min', sa.Integer, nullable=False),
        sa.Column('late_grace_min', sa.Integer, nullable=False),
        sa.Column('group_label', sa.String(80)),
        sa.Column('token_hash', sa.String(64), unique=True),
        sa.Column('code_hint', sa.String(8)),
        sa.Column('status', sa.String(12), nullable=False),
        sa.Column('email_status', sa.String(10), nullable=False),
        sa.Column('email_sent_at', TZ),
        sa.Column('otp_hash', sa.String(64)),
        sa.Column('otp_expires_at', TZ),
        sa.Column('otp_attempts', sa.Integer, nullable=False),
        sa.Column('otp_sends', sa.Integer, nullable=False),
        sa.Column('verified_at', TZ),
        sa.Column('verified_name', sa.String(160)),
        sa.Column('device_hash', sa.String(64), index=True),
        sa.Column('consent_at', TZ),
        sa.Column('identity_snapshot_path', sa.String(300)),
        sa.Column('created_at', TZ, nullable=False),
        sa.UniqueConstraint('applicant_id', 'kinds', name='uq_invitation_applicant_kinds'),
        sa.CheckConstraint("kinds IN ('technical','hr','both')", name='ck_invitation_kinds'),
        sa.CheckConstraint("status IN ('scheduled','sent','verified','in_progress','completed','expired','revoked',"
                           "'terminated')", name='ck_invitation_status'),
    )
    op.create_table(
        'email_outbox', _id(),
        sa.Column('to_email', sa.String(254), nullable=False),
        sa.Column('subject', sa.String(250), nullable=False),
        sa.Column('body_text', sa.Text, nullable=False),
        sa.Column('body_html', sa.Text),
        sa.Column('kind', sa.String(20), nullable=False),
        sa.Column('status', sa.String(10), nullable=False),
        sa.Column('attempts', sa.Integer, nullable=False),
        sa.Column('last_error', sa.Text),
        sa.Column('invitation_id', sa.String(36), sa.ForeignKey('invitations.id', ondelete='SET NULL'), index=True),
        sa.Column('created_at', TZ, nullable=False),
        sa.Column('sent_at', TZ),
        sa.CheckConstraint("status IN ('queued','sent','failed')", name='ck_outbox_status'),
    )
    op.create_index('ix_outbox_status_created', 'email_outbox', ['status', 'created_at'])
    op.create_table(
        'daily_challenges', _id(),
        sa.Column('day', sa.String(10), nullable=False),
        sa.Column('specialization_slug', sa.String(100), nullable=False),
        sa.Column('category', sa.String(30), nullable=False),
        sa.Column('qtype', sa.String(10), nullable=False),
        sa.Column('text', sa.Text, nullable=False),
        sa.Column('reference_elements', sa.JSON, nullable=False),
        sa.Column('payload', sa.JSON),
        sa.Column('demo_mode', sa.Boolean, nullable=False),
        sa.Column('created_at', TZ, nullable=False),
        sa.UniqueConstraint('day', 'specialization_slug', name='uq_challenge_day_field'),
    )
    op.create_table(
        'challenge_attempts', _id(),
        sa.Column('challenge_id', sa.String(36), sa.ForeignKey('daily_challenges.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('user_id', sa.String(36), sa.ForeignKey('user_profiles.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('day', sa.String(10), nullable=False, index=True),
        sa.Column('answer', sa.Text, nullable=False),
        sa.Column('code', sa.Text),
        sa.Column('score', sa.Float, nullable=False),
        sa.Column('verdict', sa.String(20), nullable=False),
        sa.Column('feedback', sa.JSON, nullable=False),
        sa.Column('demo_mode', sa.Boolean, nullable=False),
        sa.Column('created_at', TZ, nullable=False),
        sa.UniqueConstraint('challenge_id', 'user_id', name='uq_attempt_challenge_user'),
    )
    op.create_table(
        'practice_goals',
        sa.Column('user_id', sa.String(36), sa.ForeignKey('user_profiles.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('weekly_interviews', sa.Integer, nullable=False),
        sa.Column('weekly_challenges', sa.Integer, nullable=False),
        sa.Column('target_score', sa.Integer, nullable=False),
        sa.Column('focus_slug', sa.String(100)),
        sa.Column('updated_at', TZ, nullable=False),
    )

    # ------------------------------------------------------------------ new columns on existing tables
    op.add_column('user_profiles', sa.Column('account_type', sa.String(12), nullable=False, server_default='candidate'))
    op.add_column('user_profiles', sa.Column('email', sa.String(254)))

    def fk(col, target, ondelete):
        # SQLite cannot add a foreign key to an existing table without rebuilding it; PostgreSQL can.
        return [sa.ForeignKey(target, ondelete=ondelete)] if pg else []

    op.add_column('interview_sessions', sa.Column('context', sa.String(12), nullable=False, server_default='practice'))
    op.add_column('interview_sessions', sa.Column('org_id', sa.String(36), *fk('org_id', 'organizations.id', 'CASCADE')))
    op.add_column('interview_sessions', sa.Column('position_id', sa.String(36), *fk('position_id', 'job_positions.id', 'CASCADE')))
    op.add_column('interview_sessions', sa.Column('applicant_id', sa.String(36), *fk('applicant_id', 'applicants.id', 'CASCADE')))
    op.add_column('interview_sessions', sa.Column('invitation_id', sa.String(36), *fk('invitation_id', 'invitations.id', 'SET NULL')))
    op.add_column('interview_sessions', sa.Column('interview_kind', sa.String(10)))
    op.add_column('interview_sessions', sa.Column('total_main', sa.Integer, nullable=False, server_default='10'))
    op.add_column('interview_sessions', sa.Column('warning_count', sa.Integer, nullable=False, server_default='0'))
    op.add_column('interview_sessions', sa.Column('terminated_reason', sa.String(200)))
    op.create_index('ix_interview_sessions_position_id', 'interview_sessions', ['position_id'])
    op.create_index('ix_interview_sessions_applicant_id', 'interview_sessions', ['applicant_id'])
    op.create_index('ix_sessions_context_status', 'interview_sessions', ['context', 'status'])
    op.create_index('uq_session_invitation_kind', 'interview_sessions', ['invitation_id', 'interview_kind'], unique=True)

    op.add_column('interview_questions', sa.Column('qtype', sa.String(10), nullable=False, server_default='verbal'))
    op.add_column('interview_questions', sa.Column('payload', sa.JSON))
    op.add_column('interview_questions', sa.Column('source', sa.String(10), nullable=False, server_default='ai'))
    # The questions of a session were looked up by session_id with no index at all.
    op.create_index('ix_questions_session_position', 'interview_questions', ['session_id', 'position'])

    op.add_column('interview_answers', sa.Column('code', sa.Text))
    op.add_column('interview_answers', sa.Column('code_language', sa.String(20)))
    op.add_column('interview_answers', sa.Column('metrics', sa.JSON))

    op.add_column('question_evaluations', sa.Column('style', sa.JSON))
    op.add_column('question_evaluations', sa.Column('ai_text_likelihood', sa.Float))
    op.add_column('question_evaluations', sa.Column('code_review', sa.JSON))

    for name, typ in (('accuracy_pct', sa.Float), ('integrity_risk_pct', sa.Float), ('camera_risk_pct', sa.Float),
                      ('text_ai_risk_pct', sa.Float), ('style_pct', sa.Float), ('style_breakdown', sa.JSON),
                      ('integrity_detail', sa.JSON)):
        op.add_column('interview_reports', sa.Column(name, typ))
    # Existing reports: answer accuracy is the overall score they already have.
    op.execute("UPDATE interview_reports SET accuracy_pct = overall_score WHERE accuracy_pct IS NULL")

    # Skill rows and reports are read per session; index the lookups that history and progress run.
    op.create_index('ix_reports_created', 'interview_reports', ['created_at'])

    op.create_table(
        'proctoring_events', _id(),
        sa.Column('session_id', sa.String(36), sa.ForeignKey('interview_sessions.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('kind', sa.String(30), nullable=False),
        sa.Column('severity', sa.String(8), nullable=False),
        sa.Column('counted', sa.Boolean, nullable=False),
        sa.Column('detail', sa.JSON),
        sa.Column('client_ts', sa.Float),
        sa.Column('created_at', TZ, nullable=False),
        sa.CheckConstraint("severity IN ('info','warning','critical')", name='ck_proctor_severity'),
    )
    op.create_table(
        'interview_recordings', _id(),
        sa.Column('session_id', sa.String(36), sa.ForeignKey('interview_sessions.id', ondelete='CASCADE'), nullable=False, unique=True),
        sa.Column('storage_dir', sa.String(300), nullable=False),
        sa.Column('mime', sa.String(60), nullable=False),
        sa.Column('chunks', sa.Integer, nullable=False),
        sa.Column('bytes', sa.Integer, nullable=False),
        sa.Column('status', sa.String(10), nullable=False),
        sa.Column('retained_reason', sa.Text),
        sa.Column('expires_at', TZ),
        sa.Column('created_at', TZ, nullable=False),
        sa.Column('finalized_at', TZ),
        sa.CheckConstraint("status IN ('recording','stored','retained','deleted')", name='ck_recording_status'),
    )

    if pg:
        op.create_check_constraint('ck_profile_account_type', 'user_profiles', "account_type IN ('candidate','company','applicant')")
        op.create_check_constraint('ck_session_context', 'interview_sessions', "context IN ('practice','hiring','challenge')")
        op.create_check_constraint('ck_session_total_main', 'interview_sessions', "total_main BETWEEN 1 AND 10")
        op.create_check_constraint('ck_question_qtype', 'interview_questions', "qtype IN ('verbal','coding','scenario')")


def downgrade() -> None:
    pg = _pg()
    if pg:
        for name, table in (('ck_question_qtype', 'interview_questions'), ('ck_session_total_main', 'interview_sessions'),
                            ('ck_session_context', 'interview_sessions'), ('ck_profile_account_type', 'user_profiles')):
            op.drop_constraint(name, table, type_='check')
    op.drop_table('interview_recordings')
    op.drop_table('proctoring_events')
    op.drop_index('ix_reports_created', 'interview_reports')
    with op.batch_alter_table('interview_reports') as b:
        for name in ('integrity_detail', 'style_breakdown', 'style_pct', 'text_ai_risk_pct', 'camera_risk_pct',
                     'integrity_risk_pct', 'accuracy_pct'):
            b.drop_column(name)
    with op.batch_alter_table('question_evaluations') as b:
        for name in ('code_review', 'ai_text_likelihood', 'style'):
            b.drop_column(name)
    with op.batch_alter_table('interview_answers') as b:
        for name in ('metrics', 'code_language', 'code'):
            b.drop_column(name)
    op.drop_index('ix_questions_session_position', 'interview_questions')
    with op.batch_alter_table('interview_questions') as b:
        for name in ('source', 'payload', 'qtype'):
            b.drop_column(name)
    for ix in ('uq_session_invitation_kind', 'ix_sessions_context_status', 'ix_interview_sessions_applicant_id',
               'ix_interview_sessions_position_id'):
        op.drop_index(ix, 'interview_sessions')
    with op.batch_alter_table('interview_sessions') as b:
        for name in ('terminated_reason', 'warning_count', 'total_main', 'interview_kind', 'invitation_id',
                     'applicant_id', 'position_id', 'org_id', 'context'):
            b.drop_column(name)
    with op.batch_alter_table('user_profiles') as b:
        b.drop_column('email')
        b.drop_column('account_type')
    for t in ('practice_goals', 'challenge_attempts', 'daily_challenges'):
        op.drop_table(t)
    op.drop_index('ix_outbox_status_created', 'email_outbox')
    for t in ('email_outbox', 'invitations', 'applicants', 'applicant_imports', 'position_questions', 'job_positions',
              'organization_members', 'organizations'):
        op.drop_table(t)
