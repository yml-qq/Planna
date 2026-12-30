"""Static SPEC-01 contract checks; no server or database is required."""

import json
import unittest
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource


ROOT = Path(__file__).resolve().parents[2]
SCHEMAS = {
    path.name: json.loads(path.read_text(encoding="utf-8"))
    for path in (ROOT / "spec").glob("*.schema.json")
}
REGISTRY = Registry().with_resources(
    (schema["$id"], Resource.from_contents(schema)) for schema in SCHEMAS.values()
)
REGISTRY = REGISTRY.with_resource(
    "https://schemas.example.com/planna/task.schema.json",
    Resource.from_contents(SCHEMAS["task.schema.json"]),
)


def validate(name: str, file: str) -> None:
    schema = SCHEMAS[name]
    data = json.loads((ROOT / file).read_text(encoding="utf-8"))
    Draft202012Validator(schema, registry=REGISTRY, format_checker=FormatChecker()).validate(data)


class Spec01Contracts(unittest.TestCase):
    def test_schemas_are_valid_draft_2020_12(self):
        for schema in SCHEMAS.values():
            with self.subTest(schema=schema["$id"]):
                Draft202012Validator.check_schema(schema)

    def test_examples_match_versioned_schemas(self):
        samples = {
            "ai-plan.schema.json": "examples/ai-plan-preview.json",
            "ai-breakdown.schema.json": "examples/spec-01/ai-breakdown-preview.json",
            "account-export-v3.schema.json": "examples/spec-01/account-export-local.json",
            "account-deletion.schema.json": "examples/spec-01/account-deletion-accepted.json",
        }
        for schema, file in samples.items():
            with self.subTest(file=file):
                validate(schema, file)
        validate("account-export-v3.schema.json", "examples/spec-01/account-export-cloud.json")

    def test_cloud_export_cannot_claim_pending_mutations(self):
        value = json.loads((ROOT / "examples/spec-01/account-export-cloud.json").read_text(encoding="utf-8"))
        value["pending_mutation_ids"] = ["018f4400-1234-7000-8000-000000000041"]
        errors = list(Draft202012Validator(SCHEMAS["account-export-v3.schema.json"], registry=REGISTRY).iter_errors(value))
        self.assertTrue(errors)
        v3 = SCHEMAS["account-export-v3.schema.json"]
        self.assertIn("notes", v3["properties"]["data"]["required"])
        self.assertEqual(v3["$defs"]["note"]["properties"]["content"]["maxLength"], 20000)

    def test_breakdown_rejects_more_than_20_steps(self):
        value = json.loads((ROOT / "examples/spec-01/ai-breakdown-preview.json").read_text(encoding="utf-8"))
        value["steps"] = value["steps"] * 11
        errors = list(Draft202012Validator(SCHEMAS["ai-breakdown.schema.json"]).iter_errors(value))
        self.assertTrue(errors)

    def test_openapi_references_and_required_operations(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        self.assertEqual(api["openapi"], "3.1.0")
        for path, method in (
            ("/auth/step-up/challenges", "post"),
            ("/auth/step-up", "post"),
            ("/auth/register/challenges", "post"),
            ("/auth/register", "post"),
            ("/auth/password/reset/challenges", "post"),
            ("/auth/password/reset", "post"),
            ("/auth/password/change", "post"),
            ("/auth/email/change/challenges", "post"),
            ("/auth/email/change", "post"),
            ("/auth/login", "post"),
            ("/auth/login/code/challenges", "post"),
            ("/auth/login/code", "post"),
            ("/auth/refresh", "post"),
            ("/auth/devices", "get"),
            ("/auth/devices/{id}/revoke", "post"),
            ("/auth/logout", "post"),
            ("/ai/tasks/{id}/breakdowns", "post"),
            ("/ai/breakdowns/{id}", "put"),
            ("/ai/breakdowns/{id}/apply", "post"),
            ("/me/exports", "post"),
            ("/me/exports/{id}/download", "get"),
            ("/me/deletion-requests", "post"),
        ):
            with self.subTest(path=path):
                self.assertIn(method, api["paths"][path])

        def check_refs(value):
            if isinstance(value, dict):
                for key, item in value.items():
                    if key == "$ref":
                        if item.startswith("#/"):
                            target = api
                            for segment in item[2:].split("/"):
                                target = target[segment.replace("~1", "/").replace("~0", "~")]
                            self.assertIsNotNone(target)
                        else:
                            self.assertTrue((ROOT / "spec" / item).is_file(), item)
                    check_refs(item)
            elif isinstance(value, list):
                for item in value:
                    check_refs(item)

        check_refs(api)

    def test_writes_require_idempotency_and_plan_full_set(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        for path in ("/auth/login/code/challenges", "/auth/register/challenges"):
            challenge = api["paths"][path]["post"]
            self.assertIn("202", challenge["responses"])
            self.assertIn("pending", challenge["responses"]["202"]["description"])
            self.assertIn("24 hours", challenge["description"])
            self.assertIn({"$ref": "#/components/parameters/DeviceId"}, challenge["parameters"])
            self.assertIn("Retry-After", challenge["responses"]["429"]["headers"])
            self.assertNotIn("503", challenge["responses"])
        login = api["paths"]["/auth/login"]["post"]
        self.assertIn({"$ref": "#/components/parameters/DeviceId"}, login["parameters"])
        self.assertIn("Retry-After", login["responses"]["429"]["headers"])
        self.assertIn("401", login["responses"])
        for path, method in (
            ("/auth/login/code/challenges", "post"),
            ("/auth/register/challenges", "post"),
            ("/auth/register", "post"),
            ("/auth/password/reset/challenges", "post"),
            ("/auth/password/reset", "post"),
            ("/auth/password/change", "post"),
            ("/auth/email/change/challenges", "post"),
            ("/auth/email/change", "post"),
            ("/auth/step-up/challenges", "post"),
            ("/ai/tasks/{id}/breakdowns", "post"),
            ("/ai/breakdowns/{id}", "put"),
            ("/ai/breakdowns/{id}/apply", "post"),
            ("/me/exports", "post"),
            ("/me/deletion-requests", "post"),
        ):
            params = api["paths"][path][method]["parameters"]
            self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, params)
        apply = api["paths"]["/ai/plans/{id}/apply"]["post"]
        ids = apply["requestBody"]["content"]["application/json"]["schema"]["properties"]["accepted_operation_ids"]
        self.assertTrue(ids["uniqueItems"])
        self.assertEqual(ids["maxItems"], 20)
        self.assertIn("exact equality", ids["description"])

    def test_password_account_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        self.assertNotIn("/auth/login/challenges", api["paths"])
        register = api["paths"]["/auth/register"]["post"]
        self.assertEqual(set(register["responses"]), {"201", "400", "401", "409", "422", "429"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, register["parameters"])
        self.assertIn({"$ref": "#/components/parameters/DeviceId"}, register["parameters"])
        self.assertEqual(register["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/RegisterRequest")
        request = api["components"]["schemas"]["RegisterRequest"]
        self.assertEqual(set(request["required"]), {"nickname", "email", "password", "code"})
        self.assertFalse(request["additionalProperties"])
        self.assertEqual(request["properties"]["password"]["minLength"], 12)
        self.assertEqual(request["properties"]["password"]["maxLength"], 128)
        self.assertEqual(request["properties"]["nickname"]["maxLength"], 30)
        registration = api["components"]["schemas"]["RegistrationResponse"]
        self.assertEqual(set(registration["required"]), {"user"})
        self.assertIn("never returns tokens", register["description"])

        login = api["paths"]["/auth/login"]["post"]
        self.assertEqual(login["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/PasswordLoginRequest")
        login_request = api["components"]["schemas"]["PasswordLoginRequest"]
        self.assertEqual(set(login_request["required"]), {"email", "password", "device_name", "platform"})
        self.assertFalse(login_request["additionalProperties"])
        code_login = api["paths"]["/auth/login/code"]["post"]
        self.assertEqual(code_login["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/CodeLoginRequest")
        self.assertIn("never creates an account", code_login["description"])

        auth = api["components"]["schemas"]["AuthResponse"]
        self.assertEqual(set(auth["required"]),
                         {"access_token", "refresh_token", "expires_in", "refresh_expires_at", "user"})
        self.assertEqual(auth["properties"]["expires_in"]["const"], 43200)
        self.assertEqual(auth["properties"]["user"]["$ref"], "#/components/schemas/AuthUser")
        user = api["components"]["schemas"]["AuthUser"]
        self.assertEqual(set(user["required"]), {"id", "email", "nickname"})
        refresh = api["paths"]["/auth/refresh"]["post"]
        self.assertIn("30 days", refresh["description"])
        self.assertIn("12-hour", refresh["description"])

        reset_challenge = api["paths"]["/auth/password/reset/challenges"]["post"]
        self.assertEqual(set(reset_challenge["responses"]), {"202", "400", "422", "429"})
        self.assertIn("Unknown emails receive the same 202", reset_challenge["description"])
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, reset_challenge["parameters"])
        self.assertIn("Retry-After", reset_challenge["responses"]["429"]["headers"])
        reset = api["paths"]["/auth/password/reset"]["post"]
        self.assertEqual(set(reset["responses"]), {"200", "400", "401", "409", "422", "429"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, reset["parameters"])
        self.assertIn({"$ref": "#/components/parameters/DeviceId"}, reset["parameters"])
        self.assertEqual(reset["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/PasswordResetRequest")
        reset_schema = api["components"]["schemas"]["PasswordResetRequest"]
        self.assertEqual(set(reset_schema["required"]), {"email", "password", "code"})
        self.assertFalse(reset_schema["additionalProperties"])
        self.assertEqual(reset_schema["properties"]["password"]["minLength"], 12)
        self.assertEqual(reset_schema["properties"]["password"]["maxLength"], 128)
        self.assertEqual(api["components"]["schemas"]["PasswordResetResponse"]["required"], ["user"])
        self.assertIn("revokes all active device sessions", reset["description"])
        self.assertIn("24 hours", reset["description"])

        change = api["paths"]["/auth/password/change"]["post"]
        self.assertEqual(set(change["responses"]), {"200", "400", "401", "409", "422", "429"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, change["parameters"])
        self.assertIn({"$ref": "#/components/parameters/DeviceId"}, change["parameters"])
        self.assertEqual(change["security"], [{"bearerAuth": []}])
        self.assertEqual(change["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/ChangePasswordRequest")
        change_schema = api["components"]["schemas"]["ChangePasswordRequest"]
        self.assertEqual(set(change_schema["required"]), {"current_password", "new_password"})
        self.assertFalse(change_schema["additionalProperties"])
        self.assertEqual(change_schema["properties"]["new_password"]["minLength"], 12)
        self.assertIn("revokes every other active device session", change["description"])
        self.assertIn("INVALID_CURRENT_PASSWORD", change["description"])

        email_challenge = api["paths"]["/auth/email/change/challenges"]["post"]
        self.assertEqual(set(email_challenge["responses"]), {"202", "400", "401", "409", "422", "429"})
        self.assertEqual(email_challenge["security"], [{"bearerAuth": []}])
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, email_challenge["parameters"])
        self.assertIn({"$ref": "#/components/parameters/DeviceId"}, email_challenge["parameters"])
        self.assertEqual(email_challenge["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/RequestEmailChangeCodeRequest")
        email_change = api["paths"]["/auth/email/change"]["post"]
        self.assertEqual(set(email_change["responses"]), {"200", "400", "401", "409", "422", "429"})
        self.assertEqual(email_change["security"], [{"bearerAuth": []}])
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, email_change["parameters"])
        self.assertIn({"$ref": "#/components/parameters/DeviceId"}, email_change["parameters"])
        self.assertEqual(email_change["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/ChangeEmailRequest")
        change_email_schema = api["components"]["schemas"]["ChangeEmailRequest"]
        self.assertEqual(set(change_email_schema["required"]), {"new_email", "current_password", "code"})
        self.assertFalse(change_email_schema["additionalProperties"])
        self.assertIn("revokes every other active device session", email_change["description"])
        self.assertIn("EMAIL_UNAVAILABLE", email_change["description"])
    def test_fault_cases_are_named(self):
        cases = json.loads((ROOT / "examples/spec-01/contract-cases.json").read_text(encoding="utf-8"))["cases"]
        ids = [case["id"] for case in cases]
        self.assertEqual(len(ids), len(set(ids)))
        for prefix in ("BREAKDOWN", "EXPORT", "DELETE", "PLAN"):
            self.assertTrue(any(item.startswith(prefix) for item in ids))

    def test_device_session_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        listing = api["paths"]["/auth/devices"]["get"]
        self.assertEqual(set(listing["responses"]), {"200", "400", "401"})
        self.assertEqual(listing["responses"]["200"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/DeviceSessionPage")
        self.assertEqual({p["name"] for p in listing["parameters"]}, {"limit", "cursor"})
        for path in ("/auth/devices/{id}/revoke", "/auth/logout"):
            operation = api["paths"][path]["post"]
            self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, operation["parameters"])
            self.assertIn({"$ref": "#/components/parameters/DeviceIfMatch"}, operation["parameters"])
            for status in ("204", "400", "401", "409"):
                self.assertIn(status, operation["responses"])
        self.assertIn("404", api["paths"]["/auth/devices/{id}/revoke"]["post"]["responses"])

    def test_task_read_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        listing = api["paths"]["/tasks"]["get"]
        self.assertEqual({p["name"] for p in listing["parameters"]},
                         {"limit", "cursor", "list_id", "status", "tag_id"})
        self.assertEqual(set(listing["responses"]), {"200", "400", "401", "404"})
        page = listing["responses"]["200"]["content"]["application/json"]["schema"]["$ref"]
        self.assertEqual(page, "#/components/schemas/TaskPage")
        schema = api["components"]["schemas"]["TaskPage"]
        self.assertEqual(set(schema["required"]), {"items", "next_cursor"})
        self.assertEqual(schema["properties"]["items"]["items"]["$ref"], "#/components/schemas/Task")
        self.assertEqual(schema["properties"]["next_cursor"]["type"], ["string", "null"])
        params = {p["name"]: p for p in listing["parameters"]}
        self.assertEqual(params["limit"]["schema"]["minimum"], 1)
        self.assertEqual(params["limit"]["schema"]["maximum"], 200)
        self.assertEqual(params["limit"]["schema"]["default"], 50)
        self.assertEqual(params["list_id"]["schema"]["format"], "uuid")
        self.assertEqual(params["status"]["schema"]["enum"], ["todo", "in_progress", "done", "archived"])

    def test_task_update_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        detail = api["paths"]["/tasks/{id}"]
        self.assertEqual(detail["parameters"], [{"$ref": "#/components/parameters/TaskId"}])
        self.assertEqual(set(detail["get"]["responses"]), {"200", "400", "401", "404"})
        patch = detail["patch"]
        self.assertEqual(set(patch["responses"]), {"200", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, patch["parameters"])
        patch_schema = api["components"]["schemas"]["UpdateTask"]
        self.assertTrue(patch_schema["additionalProperties"] is False)
        self.assertEqual(set(patch_schema["required"]), {"expected_version", "patch"})
        self.assertEqual(set(patch_schema["properties"]["patch"]["properties"]),
                         {"title", "description", "priority", "due_at",
                          "due_local_date", "time_zone", "estimate_minutes"})
        self.assertEqual(patch_schema["properties"]["patch"]["minProperties"], 1)
        delete = detail["delete"]
        self.assertEqual(set(delete["responses"]), {"204", "400", "401", "404", "409"})
        params = {}
        for p in delete["parameters"]:
            name = p["$ref"].rsplit("/", 1)[-1] if "$ref" in p else p["name"]
            params[name] = p
        self.assertEqual(params["IdempotencyKey"]["$ref"], "#/components/parameters/IdempotencyKey")
        self.assertEqual(params["If-Match"]["schema"]["pattern"], '^"v[0-9]+"$')
        self.assertIn("changed_fields", patch["description"])

    def test_task_complete_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        for path in ("/tasks/{id}/complete", "/tasks/{id}/reopen"):
            operation = api["paths"][path]["post"]
            self.assertEqual(set(operation["responses"]), {"200", "400", "401", "404", "409", "422"})
            params = {p["$ref"] if "$ref" in p else p.get("name"): p for p in operation["parameters"]}
            self.assertIn("#/components/parameters/IdempotencyKey", params)
            self.assertIn("#/components/parameters/TaskId", params)
            body = operation["requestBody"]["content"]["application/json"]["schema"]
            self.assertEqual(set(body["required"]), {"expected_version"})
            self.assertFalse(body["additionalProperties"])
        complete = api["paths"]["/tasks/{id}/complete"]["post"]
        props = complete["requestBody"]["content"]["application/json"]["schema"]["properties"]
        self.assertEqual(props["occurrence_id"]["type"], ["string", "null"])
        self.assertEqual(props["completed_at"]["type"], ["string", "null"])
        self.assertIn("ALREADY_COMPLETED", complete["description"])
        self.assertIn("clamped", complete["description"])
        completion_schema = complete["responses"]["200"]["content"]["application/json"]["schema"]
        self.assertEqual({item["$ref"] for item in completion_schema["oneOf"]},
                         {"#/components/schemas/Task", "#/components/schemas/Occurrence"})
        reopen = api["paths"]["/tasks/{id}/reopen"]["post"]
        self.assertIn("occurrence_id", reopen["requestBody"]["content"]["application/json"]["schema"]["properties"])
        reopen_schema = reopen["responses"]["200"]["content"]["application/json"]["schema"]
        self.assertEqual({item["$ref"] for item in reopen_schema["oneOf"]},
                         {"#/components/schemas/Task", "#/components/schemas/Occurrence"})
        reopen = api["paths"]["/tasks/{id}/reopen"]["post"]
        self.assertIn("NOT_COMPLETED", reopen["description"])

    def test_list_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        listing = api["paths"]["/lists"]["get"]
        self.assertEqual(set(listing["responses"]), {"200", "401"})
        items = listing["responses"]["200"]["content"]["application/json"]["schema"]["properties"]["items"]["items"]
        self.assertEqual(items["$ref"], "#/components/schemas/TaskList")
        create = api["paths"]["/lists"]["post"]
        self.assertEqual(set(create["responses"]), {"201", "400", "401", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, create["parameters"])
        body = create["requestBody"]["content"]["application/json"]["schema"]
        self.assertFalse(body["additionalProperties"])
        self.assertEqual(set(body["required"]), {"id", "name"})
        self.assertEqual(set(body["properties"]) - {"id", "name"},
                         {"description", "color", "icon", "parent_id", "layout", "sort_order"})
        self.assertEqual(body["properties"]["icon"]["pattern"], '^[a-z0-9-]{1,40}$')
        detail = api["paths"]["/lists/{id}"]
        self.assertEqual(set(detail["get"]["responses"]), {"200", "400", "401", "404"})
        patch = detail["patch"]
        self.assertEqual(set(patch["responses"]), {"200", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, patch["parameters"])
        patch_body = patch["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(patch_body["required"]), {"expected_version", "patch"})
        self.assertEqual(set(patch_body["properties"]["patch"]["required"]), {"name"})
        delete = detail["delete"]
        self.assertEqual(set(delete["responses"]), {"204", "400", "401", "404", "409", "422"})
        self.assertIn("LIST_NOT_EMPTY", delete["description"])
        self.assertIn("LIST_INBOX_PROTECTED", delete["description"])
        schema = api["components"]["schemas"]["TaskList"]
        self.assertEqual(set(schema["required"]),
                         {"id", "name", "kind", "description", "color", "icon", "parent_id", "layout", "sort_order", "version"})
        self.assertEqual(schema["properties"]["kind"]["enum"], ["inbox", "custom"])
        self.assertEqual(schema["properties"]["layout"]["enum"],
                         ["list", "table", "card", "calendar"])

    def test_tag_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        listing = api["paths"]["/tags"]["get"]
        self.assertEqual(set(listing["responses"]), {"200", "401"})
        items = listing["responses"]["200"]["content"]["application/json"]["schema"]["properties"]["items"]["items"]
        self.assertEqual(items["$ref"], "#/components/schemas/Tag")
        create = api["paths"]["/tags"]["post"]
        self.assertEqual(set(create["responses"]), {"201", "400", "401", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, create["parameters"])
        body = create["requestBody"]["content"]["application/json"]["schema"]
        self.assertFalse(body["additionalProperties"])
        self.assertEqual(set(body["required"]), {"id", "name"})
        detail = api["paths"]["/tags/{id}"]
        self.assertEqual(set(detail["get"]["responses"]), {"200", "400", "401", "404"})
        patch = detail["patch"]
        self.assertEqual(set(patch["responses"]), {"200", "400", "401", "404", "409", "422"})
        patch_schema = patch["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(patch_schema["required"]), {"expected_version", "patch"})
        self.assertEqual(patch_schema["properties"]["patch"]["minProperties"], 1)
        self.assertIn("TAG_NAME_CONFLICT", patch["description"])
        delete = detail["delete"]
        self.assertEqual(set(delete["responses"]), {"204", "400", "401", "404", "409"})
        params = {}
        for p in delete["parameters"]:
            name = p["$ref"].rsplit("/", 1)[-1] if "$ref" in p else p["name"]
            params[name] = p
        self.assertEqual(params["If-Match"]["schema"]["pattern"], '^"v[0-9]+"$')
        schema = api["components"]["schemas"]["Tag"]
        self.assertEqual(set(schema["required"]), {"id", "name", "version"})
        self.assertEqual(schema["properties"]["color"]["type"], ["string", "null"])

    def test_task_tags_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        detail = api["paths"]["/tasks/{id}/tags"]
        self.assertEqual(detail["parameters"], [{"$ref": "#/components/parameters/TaskId"}])
        self.assertEqual(set(detail["get"]["responses"]), {"200", "400", "401", "404"})
        put = detail["put"]
        self.assertEqual(set(put["responses"]), {"200", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, put["parameters"])
        body = put["requestBody"]["content"]["application/json"]["schema"]
        self.assertFalse(body["additionalProperties"])
        self.assertEqual(set(body["required"]), {"expected_version", "tag_ids"})
        self.assertEqual(body["properties"]["tag_ids"]["maxItems"], 20)
        self.assertTrue(body["properties"]["tag_ids"]["uniqueItems"])
        set_schema = api["components"]["schemas"]["TaskTagSet"]
        self.assertEqual(set(set_schema["required"]), {"task_id", "version", "tag_ids"})

    def test_step_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        task_steps = api["paths"]["/tasks/{id}/steps"]
        self.assertEqual(task_steps["parameters"], [{"$ref": "#/components/parameters/TaskId"}])
        self.assertEqual(set(task_steps["get"]["responses"]), {"200", "400", "401", "404"})
        post = task_steps["post"]
        self.assertEqual(set(post["responses"]), {"201", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, post["parameters"])
        body = post["requestBody"]["content"]["application/json"]["schema"]
        self.assertFalse(body["additionalProperties"])
        self.assertEqual(set(body["required"]), {"id", "title"})
        step = api["paths"]["/steps/{id}"]
        patch = step["patch"]
        self.assertEqual(set(patch["responses"]), {"200", "400", "401", "404", "409", "422"})
        patch_body = patch["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(patch_body["required"]), {"expected_version", "patch"})
        self.assertEqual(set(patch_body["properties"]["patch"]["properties"]),
                         {"title", "is_done", "position", "estimate_minutes"})
        delete = step["delete"]
        self.assertEqual(set(delete["responses"]), {"204", "400", "401", "404", "409"})
        params = {}
        for p in delete["parameters"]:
            name = p["$ref"].rsplit("/", 1)[-1] if "$ref" in p else p["name"]
            params[name] = p
        self.assertEqual(params["If-Match"]["schema"]["pattern"], '^"v[0-9]+"$')
        schema = api["components"]["schemas"]["TaskStep"]
        self.assertEqual(set(schema["required"]), {"id", "title", "is_done", "position", "version"})

    def test_recurrence_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        rule = api["paths"]["/tasks/{id}/recurrence"]
        self.assertEqual(set(rule["get"]["responses"]), {"200", "400", "401", "404"})
        put = rule["put"]
        self.assertEqual(set(put["responses"]), {"200", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, put["parameters"])
        body = put["requestBody"]["content"]["application/json"]["schema"]
        self.assertFalse(body["additionalProperties"])
        self.assertEqual(set(body["required"]),
                         {"expected_version", "kind", "time_zone", "dtstart_local"})
        self.assertEqual(body["properties"]["kind"]["enum"], ["rrule", "after_completion"])
        self.assertEqual(body["properties"]["expected_version"]["minimum"], 0)
        self.assertEqual(body["properties"]["interval_days"]["maximum"], 3650)
        recurrence = api["components"]["schemas"]["Recurrence"]
        self.assertEqual(set(recurrence["required"]),
                         {"task_id", "kind", "time_zone", "dtstart_local", "version"})
        self.assertEqual(recurrence["properties"]["kind"]["enum"], ["rrule", "after_completion"])

        delete = rule["delete"]
        self.assertEqual(set(delete["responses"]), {"204", "400", "401", "404", "409"})
        occurrences = api["paths"]["/tasks/{id}/occurrences"]["get"]
        self.assertEqual(set(occurrences["responses"]), {"200", "400", "401", "404"})
        params = {p["name"]: p for p in occurrences["parameters"]}
        self.assertEqual(set(params), {"from", "to"})
        schema = api["components"]["schemas"]["Occurrence"]
        self.assertEqual(set(schema["required"]),
                         {"id", "task_id", "original_local_start", "time_zone", "status", "version"})
        self.assertEqual(schema["properties"]["status"]["enum"], ["todo", "done", "skipped"])

    def test_ai_parse_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        parse = api["paths"]["/ai/parse"]["post"]
        self.assertEqual(set(parse["responses"]), {"200", "400", "401", "403", "429", "503"})
        self.assertIn("AI_UNAVAILABLE", parse["description"])
        request = api["components"]["schemas"]["AiParseRequest"]
        self.assertEqual(set(request["required"]), {"input", "context", "allowed_scopes"})
        self.assertEqual(request["properties"]["allowed_scopes"]["minItems"], 1)
        self.assertEqual(set(request["properties"]["context"]["required"]), {"time_zone", "now"})
        response = api["components"]["schemas"]["AiParseResponse"]
        self.assertEqual(set(response["required"]),
                         {"intent", "drafts", "assumptions", "unresolved_fields"})
        draft = response["properties"]["drafts"]["items"]
        self.assertEqual(set(draft["required"]), {"title"})
        self.assertEqual(response["properties"]["intent"]["enum"],
                         ["create_task", "multi_task", "clarify", "unsupported"])

    def test_ai_breakdown_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        create = api["paths"]["/ai/tasks/{id}/breakdowns"]["post"]
        self.assertEqual(set(create["responses"]), {"201", "400", "401", "403", "404", "409", "429", "503"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, create["parameters"])
        body = create["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(body["required"]), {"expected_version"})
        self.assertFalse(body["additionalProperties"])
        edit = api["paths"]["/ai/breakdowns/{id}"]["put"]
        self.assertEqual(set(edit["responses"]), {"200", "400", "401", "403", "404", "409", "422", "429"})
        edit_body = edit["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(edit_body["properties"]["steps"]["maxItems"], 20)
        self.assertEqual(edit_body["properties"]["steps"]["minItems"], 1)
        apply_op = api["paths"]["/ai/breakdowns/{id}/apply"]["post"]
        self.assertEqual(set(apply_op["responses"]), {"200", "400", "401", "403", "404", "409", "429"})
        applied = apply_op["responses"]["200"]["content"]["application/json"]["schema"]
        self.assertEqual(set(applied["required"]), {"status", "task_id", "step_ids"})
        self.assertEqual(applied["properties"]["step_ids"]["maxItems"], 20)
        self.assertIn("same idempotency key", apply_op["responses"]["200"]["description"])

    def test_ai_plan_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        propose = api["paths"]["/ai/plans"]["post"]
        self.assertEqual(set(propose["responses"]), {"200", "400", "401", "403", "404", "422", "429"})
        body = propose["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(body["required"]), {"task_ids", "range_start", "range_end"})
        self.assertEqual(body["properties"]["task_ids"]["maxItems"], 100)
        self.assertTrue(body["properties"]["task_ids"]["uniqueItems"])
        apply_op = api["paths"]["/ai/plans/{id}/apply"]["post"]
        self.assertEqual(set(apply_op["responses"]), {"200", "400", "401", "403", "404", "409", "429"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, apply_op["parameters"])
        apply_body = apply_op["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(apply_body["required"]),
                         {"snapshot_hash", "accepted_operation_ids", "confirmation_token"})
        accepted = apply_body["properties"]["accepted_operation_ids"]
        self.assertTrue(accepted["uniqueItems"])
        self.assertEqual(accepted["maxItems"], 20)
        self.assertIn("exact equality", accepted["description"])

    def test_export_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        create = api["paths"]["/me/exports"]["post"]
        self.assertEqual(set(create["responses"]), {"202", "400", "401", "409"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, create["parameters"])
        listing = api["paths"]["/me/exports"]["get"]
        self.assertEqual(set(listing["responses"]), {"200", "401"})
        get = api["paths"]["/me/exports/{id}"]["get"]
        self.assertEqual(set(get["responses"]), {"200", "400", "401", "404"})
        download = api["paths"]["/me/exports/{id}/download"]["get"]
        self.assertEqual(set(download["responses"]), {"200", "400", "401", "404", "409", "410"})
        self.assertIn("EXPORT_EXPIRED", download["description"])
        schema_ref = download["responses"]["200"]["content"]["application/json"]["schema"]["$ref"]
        self.assertEqual(schema_ref, "./account-export-v2.schema.json")
        job = api["components"]["schemas"]["AccountExportJob"]
        self.assertEqual(set(job["required"]),
                         {"export_id", "status", "requested_at", "snapshot_at", "expires_at"})

    def test_step_up_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        challenge = api["paths"]["/auth/step-up/challenges"]["post"]
        self.assertEqual(set(challenge["responses"]), {"202", "400", "401", "422", "429"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, challenge["parameters"])
        verify = api["paths"]["/auth/step-up"]["post"]
        self.assertEqual(set(verify["responses"]), {"200", "400", "401", "429"})
        body = verify["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(body["required"]), {"purpose", "code"})
        self.assertEqual(body["properties"]["code"]["minLength"], 6)
        token = verify["responses"]["200"]["content"]["application/json"]["schema"]
        self.assertEqual(set(token["required"]), {"confirmation_token", "expires_at"})
        self.assertEqual(token["properties"]["confirmation_token"]["minLength"], 16)
        self.assertIn("account-deletion", challenge["description"])

    def test_deletion_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        deletion = api["paths"]["/me/deletion-requests"]["post"]
        self.assertEqual(set(deletion["responses"]), {"202", "400", "401", "403", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, deletion["parameters"])
        body = deletion["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(body["required"]), {"confirmation_token", "acknowledge_offline_devices"})
        self.assertFalse(body["properties"]["acknowledge_offline_devices"]["const"] is False)
        schema = json.loads((ROOT / "spec/account-deletion.schema.json").read_text(encoding="utf-8"))
        self.assertEqual(set(schema["required"]),
                         {"deletion_request_id", "status", "requested_at", "policy_version"})
        self.assertEqual(schema["properties"]["status"]["const"], "accepted")
        response_ref = deletion["responses"]["202"]["content"]["application/json"]["schema"]["$ref"]
        self.assertEqual(response_ref, "./account-deletion.schema.json")

    def test_habit_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        habits = api["paths"]["/habits"]
        self.assertEqual(set(habits["get"]["responses"]), {"200", "401"})
        post = habits["post"]
        self.assertEqual(set(post["responses"]), {"201", "400", "401", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, post["parameters"])
        body = post["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(body["required"]), {"title", "schedule_type", "time_zone"})
        self.assertEqual(body["properties"]["schedule_type"]["enum"], ["daily", "weekly", "weekdays"])
        self.assertEqual(body["properties"]["weekdays"]["maxItems"], 7)
        habit = api["components"]["schemas"]["Habit"]
        self.assertEqual(set(habit["required"]),
                         {"id", "title", "schedule_type", "target_quantity", "unit", "time_zone",
                          "version", "created_at", "updated_at"})
        self.assertEqual(habit["properties"]["schedule_type"]["enum"], ["daily", "weekly", "weekdays"])
        by_id = api["paths"]["/habits/{id}"]
        self.assertEqual(set(by_id["get"]["responses"]), {"200", "400", "401", "404"})
        patch = by_id["patch"]
        self.assertEqual(set(patch["responses"]), {"200", "400", "401", "404", "409", "422"})
        patch_body = patch["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(patch_body["required"]), {"expected_version", "patch"})
        self.assertEqual(api["components"]["schemas"]["HabitPatch"]["minProperties"], 1)
        delete = by_id["delete"]
        self.assertEqual(set(delete["responses"]), {"204", "400", "401", "404", "409"})
        if_match = {parameter["name"]: parameter for parameter in delete["parameters"]
                    if parameter.get("name") == "If-Match"}
        self.assertEqual(if_match["If-Match"]["schema"]["pattern"], '^"v[0-9]+"$')

    def test_habit_log_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        logs = api["paths"]["/habits/{id}/logs"]["get"]
        self.assertEqual(set(logs["responses"]), {"200", "400", "401", "404", "422"})
        params = {parameter["name"]: parameter for parameter in logs["parameters"]}
        self.assertEqual(set(params), {"id", "from", "to"})
        self.assertEqual(params["from"]["schema"]["format"], "date")
        self.assertTrue(params["from"]["required"])
        upsert = api["paths"]["/habits/{id}/logs/{date}"]["put"]
        self.assertEqual(set(upsert["responses"]), {"200", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, upsert["parameters"])
        body = upsert["requestBody"]["content"]["application/json"]["schema"]
        self.assertFalse(body["additionalProperties"])
        self.assertEqual(body["properties"]["status"]["enum"], ["done", "skipped"])
        self.assertEqual(body["properties"]["quantity"]["maximum"], 1000)
        streak = api["paths"]["/habits/{id}/streak"]["get"]
        self.assertEqual(set(streak["responses"]), {"200", "400", "401", "404", "422"})
        streak_params = {parameter["name"]: parameter for parameter in streak["parameters"]}
        self.assertEqual(set(streak_params), {"id", "through"})
        self.assertTrue(streak_params["through"]["required"])
        streak_schema = api["components"]["schemas"]["HabitStreak"]
        self.assertEqual(set(streak_schema["required"]),
                         {"habit_id", "through", "current_streak", "longest_streak", "target_quantity"})
        log = api["components"]["schemas"]["HabitLog"]
        self.assertEqual(set(log["required"]),
                         {"id", "habit_id", "log_date", "quantity", "status", "version",
                          "created_at", "updated_at"})
        self.assertEqual(log["properties"]["status"]["enum"], ["done", "skipped"])

    def test_ai_consent_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        consent = api["paths"]["/ai/consent"]
        self.assertEqual(set(consent["get"]["responses"]), {"200", "401", "429"})
        put = consent["put"]
        self.assertEqual(set(put["responses"]), {"200", "400", "401", "409", "422", "429"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, put["parameters"])
        body = put["requestBody"]["content"]["application/json"]["schema"]
        self.assertEqual(set(body["required"]), {"allowed_scopes"})
        scopes = body["properties"]["allowed_scopes"]
        self.assertEqual(scopes["maxItems"], 4)
        self.assertTrue(scopes["uniqueItems"])
        self.assertEqual(api["components"]["schemas"]["AiConsentScope"]["enum"],
                         ["task_drafts", "plan_preview", "task_notes", "calendar_free_slots"])
        self.assertIn("gateway_scopes", body["properties"])
        gateway_scopes = body["properties"]["gateway_scopes"]
        self.assertEqual(gateway_scopes["maxItems"], 5)
        self.assertTrue(gateway_scopes["uniqueItems"])
        self.assertEqual(gateway_scopes["items"]["$ref"], "#/components/schemas/AiGatewayScope")
        self.assertEqual(api["components"]["schemas"]["AiGatewayScope"]["enum"],
                         ["input.current", "tasks.read", "calendar.read", "notes.content", "goals.read"])
        view = api["components"]["schemas"]["AiConsent"]
        self.assertEqual(set(view["required"]), {"allowed_scopes", "updated_at", "gateway_scopes"})
        self.assertEqual(view["properties"]["gateway_scopes"]["maxItems"], 5)
        self.assertEqual(view["properties"]["gateway_scopes"]["items"]["$ref"],
                         "#/components/schemas/AiGatewayScope")

    def test_sync_pull_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        pull = api["paths"]["/sync/pull"]["get"]
        self.assertEqual({p["name"] for p in pull["parameters"]}, {"cursor", "limit"})
        self.assertEqual(set(pull["responses"]), {"200", "400", "401", "410"})
        params = {p["name"]: p for p in pull["parameters"]}
        self.assertEqual(params["limit"]["schema"]["maximum"], 200)
        self.assertEqual(params["limit"]["schema"]["default"], 100)
        self.assertIn("CURSOR_EXPIRED", pull["description"])
        response = api["components"]["schemas"]["SyncPullResponse"]
        self.assertEqual(set(response["required"]), {"changes", "next_cursor", "has_more", "server_time"})
        change = api["components"]["schemas"]["SyncChange"]
        self.assertEqual(set(change["required"]),
                         {"revision", "change_index", "entity_type", "entity_id", "op", "version"})
        self.assertEqual(change["properties"]["payload"]["type"], ["object", "null"])

    def test_sync_push_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        push = api["paths"]["/sync/push"]["post"]
        self.assertEqual(set(push["responses"]), {"200", "400", "401"})
        request = api["components"]["schemas"]["SyncPushRequest"]
        self.assertEqual(set(request["required"]), {"device_id", "mutations"})
        self.assertEqual(request["properties"]["mutations"]["maxItems"], 100)
        self.assertEqual(request["properties"]["mutations"]["minItems"], 1)
        mutation = api["components"]["schemas"]["SyncMutation"]
        self.assertEqual(set(mutation["required"]),
                         {"mutation_id", "entity_type", "entity_id", "op", "base_version", "payload"})
        self.assertEqual(mutation["properties"]["op"]["enum"], ["upsert", "delete"])
        self.assertEqual(set(mutation["properties"]["entity_type"]["enum"]),
                         {"task", "list", "tag", "step", "reminder", "time_block", "habit", "habit_log", "note"})
        response = api["components"]["schemas"]["SyncPushResponse"]
        self.assertEqual(set(response["required"]), {"results"})
        result = response["properties"]["results"]["items"]
        self.assertEqual(set(result["required"]), {"mutation_id", "status"})
        self.assertEqual(result["properties"]["status"]["enum"],
                         ["accepted", "duplicate", "conflict", "rejected"])

    def test_sync_bootstrap_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        bootstrap = api["paths"]["/sync/bootstrap"]["post"]
        self.assertEqual(set(bootstrap["responses"]), {"200", "401"})
        self.assertIn("snapshot_cursor", bootstrap["description"])
        schema = bootstrap["responses"]["200"]["content"]["application/json"]["schema"]
        self.assertEqual(set(schema["required"]), {"snapshot_cursor", "tasks", "lists"})
        self.assertEqual(schema["properties"]["tasks"]["items"]["$ref"], "#/components/schemas/Task")
        self.assertEqual(schema["properties"]["lists"]["items"]["$ref"], "#/components/schemas/TaskList")
        self.assertEqual(schema["properties"]["next_page_token"]["type"], ["string", "null"])


    def test_note_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        notes = api["paths"]["/notes"]
        self.assertEqual(set(notes["get"]["responses"]), {"200", "400", "401"})
        self.assertEqual(set(notes["post"]["responses"]),
                         {"200", "201", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, notes["post"]["parameters"])
        params = {parameter["name"]: parameter for parameter in notes["get"]["parameters"]}
        self.assertEqual(set(params), {"query", "task_id", "limit"})
        self.assertEqual(params["limit"]["schema"],
                         {"type": "integer", "minimum": 1, "maximum": 100, "default": 50})

        by_id = api["paths"]["/notes/{id}"]
        self.assertEqual(set(by_id["get"]["responses"]), {"200", "400", "401", "404"})
        self.assertEqual(set(by_id["patch"]["responses"]), {"200", "400", "401", "404", "409", "422"})
        self.assertEqual(set(by_id["delete"]["responses"]), {"204", "400", "401", "404", "409"})
        delete_params = {parameter.get("name"): parameter for parameter in by_id["delete"]["parameters"]}
        self.assertEqual(delete_params["If-Match"]["schema"]["pattern"], '^"v[0-9]+"$')

        note = api["components"]["schemas"]["Note"]
        self.assertEqual(set(note["required"]),
                         {"id", "title", "content", "task_id", "version", "created_at", "updated_at"})
        self.assertEqual(note["properties"]["content"]["maxLength"], 20000)
        self.assertEqual(api["components"]["schemas"]["UpdateNoteRequest"]["required"],
                         ["expected_version", "patch"])

    def test_reminder_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        task_reminders = api["paths"]["/tasks/{taskId}/reminders"]
        self.assertEqual(set(task_reminders["get"]["responses"]), {"200", "400", "401", "404"})
        self.assertEqual(set(task_reminders["post"]["responses"]),
                         {"200", "201", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"},
                      task_reminders["post"]["parameters"])
        by_id = api["paths"]["/tasks/{taskId}/reminders/{reminderId}"]
        self.assertEqual(set(by_id["patch"]["responses"]), {"200", "400", "401", "404", "409", "422"})
        self.assertEqual(set(by_id["delete"]["responses"]), {"204", "400", "401", "404", "409"})
        params = {parameter.get("name"): parameter for parameter in by_id["delete"]["parameters"]}
        self.assertEqual(params["If-Match"]["schema"]["pattern"], '^"v[0-9]+"$')

        upcoming = api["paths"]["/reminders/upcoming"]["get"]
        self.assertEqual(set(upcoming["responses"]), {"200", "400", "401", "422"})
        params = {parameter["name"]: parameter for parameter in upcoming["parameters"]}
        self.assertEqual(set(params), {"from", "to", "limit"})
        self.assertEqual(params["limit"]["schema"],
                         {"type": "integer", "minimum": 1, "maximum": 200, "default": 100})

        reminder = api["components"]["schemas"]["Reminder"]
        self.assertEqual(set(reminder["required"]),
                         {"id", "task_id", "occurrence_id", "channel", "scheduled_at",
                          "offset_minutes", "enabled", "version"})
        self.assertEqual(reminder["properties"]["channel"]["enum"], ["local", "push", "in_app"])
        self.assertEqual(api["components"]["schemas"]["CreateReminderRequest"]["required"],
                         ["scheduled_at"])
        self.assertEqual(api["components"]["schemas"]["UpdateReminderRequest"]["required"],
                         ["expected_version", "patch"])

    def test_goal_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        order = api["paths"]["/goals/{id}/milestones/order"]["put"]
        self.assertEqual(set(order["responses"]), {"200", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, order["parameters"])
        order_schema = api["components"]["schemas"]["ReorderMilestonesRequest"]
        self.assertEqual(set(order_schema["required"]), {"expected_version", "milestone_ids"})
        self.assertEqual(order_schema["properties"]["milestone_ids"]["minItems"], 1)
        self.assertTrue(order_schema["properties"]["milestone_ids"]["uniqueItems"])

        goals = api["paths"]["/goals"]
        self.assertEqual(set(goals["get"]["responses"]), {"200", "401"})
        create = goals["post"]
        self.assertEqual(set(create["responses"]), {"200", "201", "400", "401", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, create["parameters"])

        by_id = api["paths"]["/goals/{id}"]
        self.assertEqual(set(by_id["get"]["responses"]), {"200", "400", "401", "404"})
        self.assertEqual(set(by_id["patch"]["responses"]), {"200", "400", "401", "404", "409", "422"})
        self.assertEqual(set(by_id["delete"]["responses"]), {"204", "400", "401", "404", "409"})
        params = {parameter.get("name"): parameter for parameter in by_id["delete"]["parameters"]}
        self.assertEqual(params["If-Match"]["schema"]["pattern"], '^"v[0-9]+"$')

        milestones = api["paths"]["/goals/{id}/milestones"]["post"]
        self.assertEqual(set(milestones["responses"]), {"200", "201", "400", "401", "404", "409", "422"})
        milestone = api["paths"]["/goals/{id}/milestones/{milestoneId}"]
        self.assertEqual(set(milestone["patch"]["responses"]), {"200", "400", "401", "404", "409", "422"})
        self.assertEqual(set(milestone["delete"]["responses"]), {"204", "400", "401", "404", "409"})

        goal = api["components"]["schemas"]["Goal"]
        self.assertEqual(set(goal["required"]),
                         {"id", "title", "description", "target_date", "status", "version",
                          "created_at", "updated_at", "progress", "milestones"})
        self.assertEqual(goal["properties"]["status"]["enum"], ["active", "completed", "archived"])
        self.assertEqual(set(api["components"]["schemas"]["GoalProgress"]["required"]),
                         {"completed_milestones", "total_milestones", "percent"})
        self.assertEqual(set(api["components"]["schemas"]["Milestone"]["required"]),
                         {"id", "goal_id", "title", "due_date", "completed", "position", "version",
                          "created_at", "updated_at"})

    def test_note_attachment_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        collection = api["paths"]["/notes/{id}/attachments"]
        upload = collection["post"]
        self.assertEqual(set(upload["responses"]),
                         {"200", "201", "400", "401", "404", "413", "415", "429"})
        self.assertIn("Retry-After", upload["responses"]["429"]["headers"])
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, upload["parameters"])
        form = upload["requestBody"]["content"]["multipart/form-data"]["schema"]
        self.assertEqual(form["required"], ["file"])
        self.assertEqual(form["properties"]["file"]["format"], "binary")
        attachment = api["components"]["schemas"]["NoteAttachment"]
        self.assertEqual(set(attachment["required"]),
                         {"id", "note_id", "filename", "content_type", "size_bytes", "created_at"})
        self.assertEqual(attachment["properties"]["size_bytes"]["maximum"], 5242880)
        download = api["paths"]["/notes/{id}/attachments/{attachmentId}"]["get"]
        self.assertIn("application/octet-stream", download["responses"]["200"]["content"])

    def test_focus_report_schema(self):
        schema = json.loads((ROOT / "spec/focus-report-v1.schema.json").read_text(encoding="utf-8"))
        example = json.loads((ROOT / "examples/spec-01/focus-report.json").read_text(encoding="utf-8"))
        Draft202012Validator(schema, format_checker=FormatChecker()).validate(example)
        self.assertEqual(schema["properties"]["schema_version"]["const"], "planna-focus-report-v1")
        self.assertEqual(set(schema["required"]),
                         {"schema_version", "from", "to", "timeZone", "totalSessions",
                          "completedSessions", "abandonedSessions", "actualSeconds", "days"})

    def test_workday_override_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        collection = api["paths"]["/calendar/workday-overrides"]["get"]
        self.assertEqual(set(collection["responses"]), {"200", "400", "401"})
        params = {parameter["name"]: parameter for parameter in collection["parameters"]}
        self.assertEqual(set(params), {"from", "to", "jurisdiction"})
        self.assertEqual(params["jurisdiction"]["schema"]["default"], "CN")
        upsert = api["paths"]["/calendar/workday-overrides/{date}"]["put"]
        self.assertEqual(set(upsert["responses"]), {"200", "201", "400", "401", "422"})
        self.assertEqual(upsert["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/UpsertWorkdayOverrideRequest")
        override = api["components"]["schemas"]["WorkdayOverride"]
        self.assertEqual(override["properties"]["kind"]["enum"], ["holiday", "workday"])
        self.assertEqual(override["properties"]["note"]["maxLength"], 200)
        delete = api["paths"]["/calendar/workday-overrides/{date}"]["delete"]
        self.assertEqual(set(delete["responses"]), {"204", "400", "401", "404"})
        imported = api["paths"]["/calendar/workday-overrides/import"]["post"]
        self.assertEqual(set(imported["responses"]), {"200", "401", "422"})
        import_schema = api["components"]["schemas"]["ImportWorkdayOverridesRequest"]
        self.assertEqual(import_schema["properties"]["overrides"]["minItems"], 1)
        self.assertEqual(import_schema["properties"]["overrides"]["maxItems"], 366)
        self.assertEqual(api["components"]["schemas"]["ImportWorkdayOverrideItem"]
                         ["properties"]["kind"]["enum"], ["holiday", "workday"])
        evaluated = api["paths"]["/calendar/workdays"]["get"]
        self.assertEqual(set(evaluated["responses"]), {"200", "400", "401"})
        days = api["components"]["schemas"]["WorkdayDays"]
        self.assertEqual(set(days["required"]), {"from", "to", "jurisdiction", "days"})
        self.assertEqual(api["components"]["schemas"]["WorkdayDay"]["properties"]["kind"]["enum"],
                         ["holiday", "workday"])

    def test_goal_breakdown_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        operation = api["paths"]["/ai/goals/{goalId}/breakdowns/preview"]["post"]
        self.assertEqual(set(operation["responses"]), {"200", "400", "401", "403", "404", "422", "429", "503"})
        self.assertIn("never writes", operation["description"])
        self.assertEqual(operation["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/GoalBreakdownRequest")
        preview = api["components"]["schemas"]["GoalBreakdownPreview"]
        self.assertEqual(set(preview["required"]), {"goal_id", "suggestions", "assumptions"})
        suggestion = api["components"]["schemas"]["GoalBreakdownSuggestion"]
        self.assertEqual(set(suggestion["required"]), {"title", "estimate_minutes", "position"})
        self.assertEqual(api["components"]["schemas"]["GoalBreakdownRequest"]["properties"]
                         ["guidance"]["maxLength"], 2000)

    def test_occurrence_patch_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        operation = api["paths"]["/tasks/{id}/occurrences/{occurrenceId}"]["patch"]
        self.assertEqual(set(operation["responses"]),
                         {"200", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, operation["parameters"])
        patch = api["components"]["schemas"]["OccurrencePatch"]
        self.assertEqual(patch["properties"]["status"]["enum"], ["todo", "skipped"])
        self.assertEqual(patch["minProperties"], 1)
        update = api["components"]["schemas"]["UpdateOccurrenceRequest"]
        self.assertEqual(set(update["required"]), {"expected_version", "patch"})
        self.assertEqual(operation["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/UpdateOccurrenceRequest")

    def test_focus_session_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        collection = api["paths"]["/focus-sessions"]
        list_op = collection["get"]
        self.assertEqual(set(list_op["responses"]), {"200", "400", "401", "404"})
        self.assertEqual(list_op["responses"]["200"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/FocusSessionList")
        params = {parameter["name"]: parameter for parameter in list_op["parameters"]}
        self.assertEqual(params["limit"]["schema"],
                         {"type": "integer", "minimum": 1, "maximum": 100, "default": 20})
        self.assertEqual(params["task_id"]["schema"], {"type": "string", "format": "uuid"})
        self.assertEqual(params["cursor"]["schema"], {"type": "string", "maxLength": 256})
        session_list = api["components"]["schemas"]["FocusSessionList"]
        self.assertEqual(set(session_list["required"]), {"items"})
        self.assertEqual(session_list["properties"]["next_cursor"]["type"], ["string", "null"])
        create = collection["post"]
        self.assertEqual(set(create["responses"]), {"200", "201", "400", "401", "404", "409", "422"})
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, create["parameters"])
        self.assertEqual(create["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/CreateFocusSessionRequest")

        by_id = api["paths"]["/focus-sessions/{id}"]
        self.assertEqual(set(by_id["get"]["responses"]), {"200", "400", "401", "404"})
        patch = by_id["patch"]
        self.assertEqual(set(patch["responses"]), {"200", "400", "401", "404", "409", "422"})
        params = {parameter.get("name"): parameter for parameter in patch["parameters"]}
        self.assertEqual(params["If-Match"]["schema"]["pattern"], '^"v[0-9]+"$')
        self.assertIn({"$ref": "#/components/parameters/IdempotencyKey"}, patch["parameters"])

        session = api["components"]["schemas"]["FocusSession"]
        self.assertEqual(set(session["required"]),
                         {"id", "task_id", "started_at", "ended_at", "planned_seconds", "actual_seconds",
                          "break_seconds", "state", "version", "created_at", "updated_at"})
        self.assertEqual(session["properties"]["state"]["enum"],
                         ["active", "paused", "completed", "abandoned"])
        self.assertEqual(api["components"]["schemas"]["UpdateFocusSessionRequest"]["required"], ["state"])
        self.assertEqual(api["components"]["schemas"]["CreateFocusSessionRequest"]["properties"]
                         ["planned_seconds"]["default"], 1500)

        stats = api["paths"]["/focus-sessions/stats"]["get"]
        self.assertEqual(set(stats["responses"]), {"200", "400", "401", "422"})
        params = {parameter["name"]: parameter for parameter in stats["parameters"]}
        self.assertEqual(set(params), {"from", "to", "time_zone"})
        self.assertTrue(params["from"]["required"])
        self.assertEqual(params["time_zone"]["schema"], {"type": "string", "default": "Asia/Shanghai"})
        schema = api["components"]["schemas"]["FocusStats"]
        self.assertEqual(set(schema["required"]),
                         {"from", "to", "time_zone", "total_sessions", "completed_sessions",
                          "abandoned_sessions", "actual_seconds", "days"})
        self.assertEqual(api["components"]["schemas"]["FocusDayStat"]["required"],
                         ["date", "completed_sessions", "actual_seconds"])

    def test_ai_gateway_openapi_contract(self):
        api = yaml.safe_load((ROOT / "spec/openapi.yaml").read_text(encoding="utf-8"))
        capabilities = api["paths"]["/ai/capabilities"]["get"]
        self.assertEqual(set(capabilities["responses"]), {"200", "401", "429"})
        self.assertEqual(capabilities["responses"]["200"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/AiGatewayCapabilities")
        config = api["paths"]["/ai/config"]["get"]
        self.assertEqual(set(config["responses"]), {"200", "401", "429"})
        self.assertEqual(config["responses"]["200"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/AiGatewayConfig")
        usage = api["paths"]["/ai/usage"]["get"]
        self.assertEqual(set(usage["responses"]), {"200", "400", "401", "429"})
        params = {parameter["name"]: parameter for parameter in usage["parameters"]}
        self.assertEqual(params["limit"]["schema"]["maximum"], 100)
        self.assertEqual(params["limit"]["schema"]["default"], 20)

        inference = api["paths"]["/ai/inference"]["post"]
        self.assertEqual(set(inference["responses"]),
                         {"200", "400", "401", "403", "409", "422", "429", "502", "503", "504"})
        self.assertEqual(inference["requestBody"]["content"]["application/json"]["schema"]["$ref"],
                         "./ai-gateway-request.schema.json")
        ok = inference["responses"]["200"]["content"]
        self.assertEqual(ok["application/json"]["schema"]["$ref"], "./ai-gateway-response.schema.json")
        self.assertIn("text/event-stream", ok)
        self.assertEqual(ok["text/event-stream"]["x-stream-event-schema"],
                         "./ai-gateway-stream-event.schema.json")
        self.assertIn("user_input", inference["description"])
        self.assertIn("task_projection", inference["description"])
        self.assertIn("note_content", inference["description"])
        self.assertIn("persisted gateway_scopes", inference["description"])
        self.assertIn("AI_SCOPE_DENIED", inference["description"])
        self.assertIn("BUDGET_EXCEEDED", inference["description"])
        self.assertIn("admission quota", inference["description"])
        self.assertIn("no delta is emitted until", inference["description"])
        limits = api["components"]["schemas"]["AiGatewayLimits"]
        self.assertIn("budget_policy", limits["required"])
        self.assertEqual(limits["properties"]["budget_policy"]["enum"], ["admission"])

        cancel = api["paths"]["/ai/inference/{id}/cancel"]["post"]
        self.assertEqual(set(cancel["responses"]), {"200", "400", "401", "404", "429"})
        self.assertEqual(cancel["parameters"][0]["schema"]["format"], "uuid")
        self.assertEqual(cancel["responses"]["200"]["content"]["application/json"]["schema"]["$ref"],
                         "#/components/schemas/AiGatewayCancelResponse")
        for name in ("AiGatewayCapabilities", "AiGatewayConfig", "AiGatewayUsage",
                     "AiGatewayCancelResponse", "AiGatewayModel", "AiGatewayLimits",
                     "AiGatewayDataCategory", "AiGatewayUserBudget", "AiGatewayScope"):
            self.assertIn(name, api["components"]["schemas"])

        for path, method in (("/ai/parse", "post"),
                             ("/ai/tasks/{id}/breakdowns", "post"),
                             ("/ai/plans", "post"),
                             ("/ai/goals/{goalId}/breakdowns/preview", "post")):
            operation = api["paths"][path][method]
            self.assertIn("external", operation["description"])
            self.assertIn("403", operation["responses"])

    def test_ai_gateway_schemas_and_shared_fixtures(self):
        for name in ("ai-gateway-request.schema.json", "ai-gateway-response.schema.json",
                     "ai-gateway-stream-event.schema.json", "ai-gateway-meta.schema.json"):
            schema = SCHEMAS[name]
            with self.subTest(schema=name):
                Draft202012Validator.check_schema(schema)

        request_schema = SCHEMAS["ai-gateway-request.schema.json"]
        response_schema = SCHEMAS["ai-gateway-response.schema.json"]
        stream_schema = SCHEMAS["ai-gateway-stream-event.schema.json"]
        meta_schema = SCHEMAS["ai-gateway-meta.schema.json"]

        request = json.loads((ROOT / "examples/agt-01/inference-request.json").read_text(encoding="utf-8"))
        Draft202012Validator(request_schema, registry=REGISTRY,
                             format_checker=FormatChecker()).validate(request)
        response = json.loads((ROOT / "examples/agt-01/inference-response.json").read_text(encoding="utf-8"))
        Draft202012Validator(response_schema, registry=REGISTRY,
                             format_checker=FormatChecker()).validate(response)

        stream_events = json.loads((ROOT / "examples/agt-01/stream-events.json").read_text(encoding="utf-8"))
        self.assertEqual([item["event"] for item in stream_events],
                         ["start", "delta", "usage", "final", "error"])
        for item in stream_events:
            with self.subTest(event=item["event"]):
                Draft202012Validator(stream_schema, registry=REGISTRY,
                                     format_checker=FormatChecker()).validate(item["data"])

        for definition, filename in (("capabilities", "capabilities.json"),
                                     ("config", "config.json"),
                                     ("usage", "usage.json"),
                                     ("cancel", "cancel-response.json")):
            value = json.loads((ROOT / "examples/agt-01" / filename).read_text(encoding="utf-8"))
            with self.subTest(definition=definition):
                Draft202012Validator(meta_schema["$defs"][definition], registry=REGISTRY,
                                     format_checker=FormatChecker()).validate(value)

        bad = json.loads(json.dumps(request))
        bad["data"]["system_prompt"] = "override"
        self.assertTrue(list(Draft202012Validator(request_schema, registry=REGISTRY).iter_errors(bad)))
        bad = json.loads(json.dumps(request))
        del bad["allowed_scopes"]
        self.assertTrue(list(Draft202012Validator(request_schema, registry=REGISTRY).iter_errors(bad)))
        bad = json.loads(json.dumps(request))
        bad["data"] = {}
        self.assertTrue(list(Draft202012Validator(request_schema, registry=REGISTRY).iter_errors(bad)))
        bad = json.loads(json.dumps(request))
        bad["allowed_scopes"] = []
        self.assertTrue(list(Draft202012Validator(request_schema, registry=REGISTRY).iter_errors(bad)))
        bad_response = json.loads(json.dumps(response))
        bad_response["status"] = "failed"
        self.assertTrue(list(Draft202012Validator(response_schema, registry=REGISTRY).iter_errors(bad_response)))
        bad_event = {"request_id": stream_events[1]["data"]["request_id"], "delta": "x"}
        self.assertTrue(list(Draft202012Validator(stream_schema, registry=REGISTRY).iter_errors(bad_event)))

        cases = json.loads((ROOT / "examples/agt-01/contract-cases.json").read_text(encoding="utf-8"))["cases"]
        ids = {case["id"] for case in cases}
        for expected in ("AGT01-01", "AGT01-02", "AGT01-03", "AGT01-04", "AGT01-05",
                         "AGT01-06", "AGT01-07", "AGT01-08", "AGT01-09", "AGT01-10",
                         "AGT01-11", "AGT01-12"):
            self.assertIn(expected, ids)

    def test_ai_gateway_shared_fixture_scope_semantics(self):
        request = json.loads((ROOT / "examples/agt-01/inference-request.json").read_text(encoding="utf-8"))
        self.assertEqual(request["allowed_scopes"], ["input.current"])
        self.assertEqual(set(request["data"]), {"user_input"})
        self.assertNotIn("note_content", request["data"])
        response = json.loads((ROOT / "examples/agt-01/inference-response.json").read_text(encoding="utf-8"))
        self.assertEqual(response["usage"]["total_tokens"],
                         response["usage"]["input_tokens"] + response["usage"]["output_tokens"])
        usage = json.loads((ROOT / "examples/agt-01/usage.json").read_text(encoding="utf-8"))
        record = usage["records"][0]
        self.assertNotIn("content", record)
        self.assertNotIn("prompt", record)
        self.assertNotIn("api_key", record)


if __name__ == "__main__":
    unittest.main()
