using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Planna.Infrastructure.Persistence.Migrations;

[DbContext(typeof(PlannaSchemaContext))]
[Migration("202612090001_ProjectListIcon")]
public sealed class ProjectListIcon : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE task_lists ADD COLUMN IF NOT EXISTS icon text;
            ALTER TABLE task_lists DROP CONSTRAINT IF EXISTS ck_task_lists_icon;
            ALTER TABLE task_lists ADD CONSTRAINT ck_task_lists_icon
                CHECK (icon IS NULL OR icon ~ '^[a-z0-9-]{1,40}$');
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE task_lists DROP CONSTRAINT IF EXISTS ck_task_lists_icon;
            ALTER TABLE task_lists DROP COLUMN IF EXISTS icon;
            """);
    }
}
