using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Planna.Infrastructure.Persistence.Migrations;

[DbContext(typeof(PlannaSchemaContext))]
[Migration("202612220001_PasswordAccounts")]
public sealed class PasswordAccounts : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE users ADD COLUMN IF NOT EXISTS nickname text NOT NULL DEFAULT '';
            ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
            ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_nickname_length;
            ALTER TABLE users ADD CONSTRAINT ck_users_nickname_length
                CHECK (char_length(nickname) <= 30);
            ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_password_hash_format;
            ALTER TABLE users ADD CONSTRAINT ck_users_password_hash_format
                CHECK (password_hash IS NULL OR
                    (char_length(password_hash) <= 255 AND password_hash LIKE '$argon2id$%'));

            ALTER TABLE auth_login_challenges ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'login_code';
            ALTER TABLE auth_login_challenges DROP CONSTRAINT IF EXISTS ck_auth_challenges_purpose;
            ALTER TABLE auth_login_challenges ADD CONSTRAINT ck_auth_challenges_purpose
                CHECK (purpose IN ('login_code','register'));

            ALTER TABLE device_sessions ADD COLUMN IF NOT EXISTS refresh_expires_at timestamptz;
            UPDATE device_sessions
            SET refresh_expires_at = created_at + interval '30 days'
            WHERE refresh_expires_at IS NULL;
            ALTER TABLE device_sessions ALTER COLUMN refresh_expires_at SET DEFAULT (now() + interval '30 days');
            ALTER TABLE device_sessions ALTER COLUMN refresh_expires_at SET NOT NULL;
            ALTER TABLE device_sessions DROP CONSTRAINT IF EXISTS ck_device_sessions_refresh_expiry;
            ALTER TABLE device_sessions ADD CONSTRAINT ck_device_sessions_refresh_expiry
                CHECK (refresh_expires_at > created_at);

            ALTER TABLE auth_login_failures ADD COLUMN IF NOT EXISTS email_hash text;
            ALTER TABLE auth_login_failures DROP CONSTRAINT IF EXISTS ck_auth_login_failures_email_hash;
            ALTER TABLE auth_login_failures ADD CONSTRAINT ck_auth_login_failures_email_hash
                CHECK (email_hash IS NULL OR length(email_hash) = 64);
            CREATE INDEX IF NOT EXISTS idx_auth_login_failures_email_created
                ON auth_login_failures (email_hash, created_at)
                WHERE email_hash IS NOT NULL;

            CREATE TABLE IF NOT EXISTS auth_registration_results (
                request_key uuid PRIMARY KEY,
                request_hash text NOT NULL,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at timestamptz NOT NULL,
                CONSTRAINT ck_auth_registration_results_hash CHECK (length(request_hash) = 64)
            );
            CREATE INDEX IF NOT EXISTS idx_auth_registration_results_created
                ON auth_registration_results (created_at);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            DROP TABLE IF EXISTS auth_registration_results;
            DROP INDEX IF EXISTS idx_auth_login_failures_email_created;
            ALTER TABLE auth_login_failures DROP CONSTRAINT IF EXISTS ck_auth_login_failures_email_hash;
            ALTER TABLE auth_login_failures DROP COLUMN IF EXISTS email_hash;
            ALTER TABLE device_sessions DROP CONSTRAINT IF EXISTS ck_device_sessions_refresh_expiry;
            ALTER TABLE device_sessions DROP COLUMN IF EXISTS refresh_expires_at;
            ALTER TABLE auth_login_challenges DROP CONSTRAINT IF EXISTS ck_auth_challenges_purpose;
            ALTER TABLE auth_login_challenges DROP COLUMN IF EXISTS purpose;
            ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_password_hash_format;
            ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_nickname_length;
            ALTER TABLE users DROP COLUMN IF EXISTS email_verified_at;
            ALTER TABLE users DROP COLUMN IF EXISTS password_hash;
            ALTER TABLE users DROP COLUMN IF EXISTS nickname;
            """);
    }
}
