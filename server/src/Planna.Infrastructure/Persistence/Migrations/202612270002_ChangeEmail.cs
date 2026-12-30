using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Planna.Infrastructure.Persistence.Migrations;

[DbContext(typeof(PlannaSchemaContext))]
[Migration("202612270002_ChangeEmail")]
public sealed class ChangeEmail : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE auth_login_challenges ADD COLUMN IF NOT EXISTS user_id uuid;
            ALTER TABLE auth_login_challenges DROP CONSTRAINT IF EXISTS fk_auth_challenges_user;
            ALTER TABLE auth_login_challenges ADD CONSTRAINT fk_auth_challenges_user
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
            CREATE INDEX IF NOT EXISTS idx_auth_challenges_user_created
                ON auth_login_challenges (user_id, created_at DESC) WHERE user_id IS NOT NULL;
            ALTER TABLE auth_login_challenges DROP CONSTRAINT IF EXISTS ck_auth_challenges_purpose;
            ALTER TABLE auth_login_challenges ADD CONSTRAINT ck_auth_challenges_purpose
                CHECK (purpose IN ('login_code','register','password_reset','email_change'));

            CREATE TABLE IF NOT EXISTS auth_email_change_results (
                request_key uuid PRIMARY KEY,
                request_hash text NOT NULL,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at timestamptz NOT NULL,
                CONSTRAINT ck_auth_email_change_results_hash CHECK (length(request_hash) = 64)
            );
            CREATE INDEX IF NOT EXISTS idx_auth_email_change_results_created
                ON auth_email_change_results (created_at);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            DROP TABLE IF EXISTS auth_email_change_results;
            DELETE FROM auth_login_challenges WHERE purpose = 'email_change';
            ALTER TABLE auth_login_challenges DROP CONSTRAINT IF EXISTS ck_auth_challenges_purpose;
            ALTER TABLE auth_login_challenges ADD CONSTRAINT ck_auth_challenges_purpose
                CHECK (purpose IN ('login_code','register','password_reset'));
            DROP INDEX IF EXISTS idx_auth_challenges_user_created;
            ALTER TABLE auth_login_challenges DROP CONSTRAINT IF EXISTS fk_auth_challenges_user;
            ALTER TABLE auth_login_challenges DROP COLUMN IF EXISTS user_id;
            """);
    }
}

