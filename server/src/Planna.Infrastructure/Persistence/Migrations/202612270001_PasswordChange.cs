using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Planna.Infrastructure.Persistence.Migrations;

[DbContext(typeof(PlannaSchemaContext))]
[Migration("202612270001_PasswordChange")]
public sealed class PasswordChange : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS auth_password_change_results (
                request_key uuid PRIMARY KEY,
                request_hash text NOT NULL,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at timestamptz NOT NULL,
                CONSTRAINT ck_auth_password_change_results_hash CHECK (length(request_hash) = 64)
            );
            CREATE INDEX IF NOT EXISTS idx_auth_password_change_results_created
                ON auth_password_change_results (created_at);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TABLE IF EXISTS auth_password_change_results;");
    }
}
