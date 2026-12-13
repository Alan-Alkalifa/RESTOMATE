# Contract: menu images (M2-BE-09)

One image per menu item, in the public Storage bucket `menu-images`. `docs/contracts/menu.md` (M2-BE-13) will fold this in.

```ts
import { setMenuItemImage, removeMenuItemImage } from "@/lib/actions/menu/actions";
```

## `setMenuItemImage(formData)`

Send `FormData` (an image is a file, so not a plain object): `orgId` (uuid), `id` (the item's uuid), `image` (the file).

**Rules:** JPEG, PNG or WebP; at most **2 MB** (2,097,152 bytes); no SVG. The server checks the declared type **and the file's first bytes**, and they must agree. A client should pre-check size and type for a faster answer; the server is the authority.

**Output:** `ok({ imagePath })`, the object name `<org id>/<item id>/<32 hex>.<png|jpg|webp>` (a new name every time). Show it with `supabase.storage.from("menu-images").getPublicUrl(imagePath)`; the menu read also returns `imagePath` per item. Replacing deletes the old object, and the cache tag of the menu is refreshed.

**Permission:** `menu.manage`.

| Code                                                                                     | `fieldErrors`                     | When                                                                  |
| ---------------------------------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------- |
| `validation`                                                                             | `image: ["menu.image.invalid"]`   | No file, an empty file, or not a file.                                |
| `validation`                                                                             | `image: ["menu.image.too_large"]` | Over 2 MB.                                                            |
| `validation`                                                                             | `image: ["menu.image.type"]`      | Not JPEG, PNG or WebP by its declared type or by its bytes (SVG too). |
| `validation`                                                                             | `id`, `orgId` keys                | Not a uuid.                                                           |
| `not_found`                                                                              | `form: ["menu.item.not_found"]`   | The item is not in this organization.                                 |
| `forbidden`                                                                              |                                   | No `menu.manage`, or Storage refused the write.                       |
| `unauthenticated`, `no_membership`, `org_suspended`, `member_deactivated`, `unavailable` |                                   | Like every action.                                                    |

Add `menu.image.invalid`, `menu.image.too_large`, `menu.image.type` to the en and id message files.

## `removeMenuItemImage({ orgId, id })`

Clears the item's image and deletes the object. Removing when there is none is not an error. Output `ok()`. Errors and permission as above.

## Storage rules (database)

- Bucket `menu-images`: public read **by URL only**; limit 2 MB; MIME `image/png`, `image/jpeg`, `image/webp`.
- Object name `<org id>/<item id>/<name>.<png|jpg|webp>`, exactly two folders. Anything else is refused.
- Policies on `storage.objects`: **select, insert and delete** for members with `menu.manage` in the path's organization. Insert also needs the item to belong to that organization. No update policy (an image is replaced by a new name). `anon` has no policy, so listing is closed; another organization can't write, overwrite, list or delete.
- `menu_items.image_path` has a check: it must start with `<org id>/<item id>/`.

## Clean-up

- **Replace or remove:** the old object is deleted right after the item points at the new one (or at nothing).
- **Archived items keep their image** for 30 days. There is no cron: **the next image write in the same organization** (`setMenuItemImage` or `removeMenuItemImage`) asks `stale_menu_images(org)` for images of items archived more than 30 days ago (at most 50 per write), removes them from Storage, then `clear_menu_image_paths`. A restored item within 30 days keeps its image. Failures here never fail the write; they are tried again at the next one.

## Database functions

`public.set_menu_item_image(p_org_id, p_item_id, p_path default null)` returns the previous path (null when none or unchanged); `public.stale_menu_images(p_org_id)`; `public.clear_menu_image_paths(p_org_id, p_paths)` returns the number cleared. All security definer, `menu.manage` checked inside, execute for `authenticated` only. Errors (raise messages): `FORBIDDEN`, `UNAUTHENTICATED`, `ITEM_NOT_FOUND`, `IMAGE_PATH_INVALID` (a path that is not this item's: `image: ["menu.image.invalid"]`).
