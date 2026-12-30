using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Planna.Infrastructure.Persistence.Migrations;

[DbContext(typeof(PlannaSchemaContext))]
[Migration("202612080001_PriorityFiveLevels")]
public sealed class PriorityFiveLevels : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_priority_check;
            ALTER TABLE tasks ADD CONSTRAINT tasks_priority_check
                CHECK (priority BETWEEN 0 AND 4);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_priority_check;
            ALTER TABLE tasks ADD CONSTRAINT tasks_priority_check
                CHECK (priority BETWEEN 0 AND 3);
            """);
    }
}
