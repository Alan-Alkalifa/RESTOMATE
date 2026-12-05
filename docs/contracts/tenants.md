# Tenants contract

The platform admin's tenant pages. Result and code conventions are in [README.md](./README.md).

> This covers suspend and reactivate (M1-BE-05). The list, detail and password-reset actions are
> added by M1-BE-10.

## `setTenantStatus(input)`

Import from `@/lib/actions/platform/tenants/status`; the schema and limits from
`@/lib/actions/platform/tenants/status-schemas` (safe in a client component). Platform admins only.

| Input    | Type                      | Rules and message keys                                            |
| -------- | ------------------------- | ----------------------------------------------------------------- |
| `orgId`  | uuid                      | `platform.org.invalid`                                            |
| `status` | `"suspended"`, `"active"` | `platform.status.invalid`                                         |
| `reason` | string                    | Required, trimmed, 3 to 500 characters. `platform.reason.invalid` |

**The reason is visible to platform admins only.** Say so on the form. The restaurant sees only the
suspended notice, never the reason.

**Output:** `ok()`

| Code                                                              | `fieldErrors`                         | When                                    |
| ----------------------------------------------------------------- | ------------------------------------- | --------------------------------------- |
| `validation`                                                      | the field keys above                  | An input rule.                          |
| `conflict`                                                        | `form: ["platform.status.unchanged"]` | The restaurant already has that status. |
| `not_found`                                                       | none                                  | No such restaurant.                     |
| `unauthenticated`, `not_platform_admin`, `unavailable`, `unknown` | none                                  | As in [README.md](./README.md).         |

**Effect, from the next request:** the restaurant's admin pages answer `org_suspended` (the
suspended notice) and its customer site says "temporarily unavailable". Reactivating restores both.

**Audit:** one `platform.org_suspended` or `platform.org_reactivated` entry per change, with the
admin and the reason. Restaurants can't read `platform.*` audit entries.

**Cache tags refreshed:** the organization's package tag and each member's access tags.
