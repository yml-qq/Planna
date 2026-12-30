using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Planna.Infrastructure.Persistence.Migrations;

[DbContext(typeof(PlannaSchemaContext))]
[Migration("202612070001_ProjectListFields")]
public sealed class ProjectListFields : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE task_lists ADD COLUMN description text NOT NULL DEFAULT '';
            ALTER TABLE task_lists ADD COLUMN color text;
            ALTER TABLE task_lists ADD COLUMN parent_id uuid;
            ALTER TABLE task_lists ADD COLUMN layout text NOT NULL DEFAULT 'list';

            ALTER TABLE task_lists ADD CONSTRAINT ck_task_lists_description
                CHECK (length(description) <= 2000);
            ALTER TABLE task_lists ADD CONSTRAINT ck_task_lists_color
                CHECK (color IS NULL OR color ~ '^#[0-9A-Fa-f]{6}$');
            ALTER TABLE task_lists ADD CONSTRAINT ck_task_lists_layout
                CHECK (layout IN ('list','table','card','calendar'));
            ALTER TABLE task_lists ADD CONSTRAINT ck_task_lists_parent_not_self
                CHECK (parent_id IS NULL OR parent_id <> id);
            ALTER TABLE task_lists ADD CONSTRAINT fk_task_lists_parent
                FOREIGN KEY (owner_id, parent_id) REFERENCES task_lists(owner_id, id);
            CREATE INDEX idx_task_lists_owner_parent ON task_lists(owner_id, parent_id)
                WHERE deleted_at IS NULL;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            DROP INDEX IF EXISTS idx_task_lists_owner_parent;
            ALTER TABLE task_lists DROP CONSTRAINT IF EXISTS fk_task_lists_parent;
            ALTER TABLE task_lists DROP CONSTRAINT IF EXISTS ck_task_lists_parent_not_self;
            ALTER TABLE task_lists DROP CONSTRAINT IF EXISTS ck_task_lists_layout;
            ALTER TABLE task_lists DROP CONSTRAINT IF EXISTS ck_task_lists_color;
            ALTER TABLE task_lists DROP CONSTRAINT IF EXISTS ck_task_lists_description;
            ALTER TABLE task_lists DROP COLUMN IF EXISTS layout;
            ALTER TABLE task_lists DROP COLUMN IF EXISTS parent_id;
            ALTER TABLE task_lists DROP COLUMN IF EXISTS color;
            ALTER TABLE task_lists DROP COLUMN IF EXISTS description;
            """);
    }
}