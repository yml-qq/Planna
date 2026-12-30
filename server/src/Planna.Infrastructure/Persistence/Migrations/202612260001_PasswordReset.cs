using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Planna.Infrastructure.Persistence.Migrations;

[DbContext(typeof(PlannaSchemaContext))]
[Migration("202612260001_PasswordReset")]
public sealed class PasswordReset : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE auth_login_challenges DROP CONSTRAINT IF EXISTS ck_auth_challenges_purpose;
            ALTER TABLE auth_login_challenges ADD CONSTRAINT ck_auth_challenges_purpose
                CHECK (purpose IN ('login_code','register','password_reset'));

            CREATE TABLE IF NOT EXISTS auth_password_reset_results (
                request_key uuid PRIMARY KEY,
                request_hash text NOT NULL,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at timestamptz NOT NULL,
                CONSTRAINT ck_auth_password_reset_results_hash CHECK (length(request_hash) = 64)
            );
            CREATE INDEX IF NOT EXISTS idx_auth_password_reset_results_created
                ON auth_password_reset_results (created_at);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            DROP TABLE IF EXISTS auth_password_reset_results;
            DELETE FROM auth_login_challenges WHERE purpose = 'password_reset';
            ALTER TABLE auth_login_challenges DROP CONSTRAINT IF EXISTS ck_auth_challenges_purpose;
            ALTER TABLE auth_login_challenges ADD CONSTRAINT ck_auth_challenges_purpose
                CHECK (purpose IN ('login_code','register'));
            """);
    }
}
