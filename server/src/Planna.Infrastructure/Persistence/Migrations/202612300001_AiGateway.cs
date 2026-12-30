using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Planna.Infrastructure.Persistence.Migrations;

[DbContext(typeof(PlannaSchemaContext))]
[Migration("202612300001_AiGateway")]
public sealed class AiGateway : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE ai_consents
                ADD COLUMN IF NOT EXISTS gateway_scopes text[] NOT NULL DEFAULT ARRAY[]::text[];

            CREATE TABLE IF NOT EXISTS ai_gateway_usage (
                id uuid PRIMARY KEY,
                owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                request_id uuid NOT NULL,
                purpose text NOT NULL,
                provider text NOT NULL,
                model text NOT NULL,
                stream boolean NOT NULL DEFAULT false,
                status text NOT NULL CHECK (status IN ('pending','completed','failed','timeout','cancelled','disconnected','invalid_output')),
                error_code text,
                input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
                output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
                total_tokens integer NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
                estimated_input_tokens integer NOT NULL DEFAULT 0 CHECK (estimated_input_tokens >= 0),
                reserved_output_tokens integer NOT NULL DEFAULT 0 CHECK (reserved_output_tokens >= 0),
                reserved_tokens integer NOT NULL DEFAULT 0 CHECK (reserved_tokens >= 0),
                reserved_cost_amount numeric(14,6) NOT NULL DEFAULT 0 CHECK (reserved_cost_amount >= 0),
                cost_amount numeric(14,6) NOT NULL DEFAULT 0 CHECK (cost_amount >= 0),
                currency text NOT NULL DEFAULT 'USD',
                cost_source text NOT NULL DEFAULT 'unknown' CHECK (cost_source IN ('provider','estimated','unknown')),
                latency_ms integer,
                created_at timestamptz NOT NULL,
                updated_at timestamptz NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_gateway_usage_owner_request
                ON ai_gateway_usage(owner_id, request_id);
            CREATE INDEX IF NOT EXISTS idx_ai_gateway_usage_owner_created
                ON ai_gateway_usage(owner_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_ai_gateway_usage_owner_day
                ON ai_gateway_usage(owner_id, created_at);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            DROP TABLE IF EXISTS ai_gateway_usage;
            ALTER TABLE ai_consents DROP COLUMN IF EXISTS gateway_scopes;
            """);
    }
}
