"""grader manipulation flags on question evaluations.

`flags` records attempts to influence the AI grader: what the deterministic scanner found in the answer and whether the
grader itself reported one. Plain ADD COLUMN on every database, so it is safe on an existing desktop database.

Revision ID: 0008
Revises: 0007
"""
from alembic import op
import sqlalchemy as sa

revision = '0008'
down_revision = '0007'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('question_evaluations', sa.Column('flags', sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('question_evaluations') as b:
        b.drop_column('flags')
