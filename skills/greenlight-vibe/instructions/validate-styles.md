# Styles on the front end

The editor writes the CSS of a page when the user saves it there. Code that is saved another way (REST API, WP-CLI, another tool) needs its CSS delivered too, or the page has no styles.

| Where the code goes | How its CSS gets there |
| --- | --- |
| Pasted into the editor by the user | Nothing to do, the editor makes it on save. Don't add `CSSRender` |
| Page, post, custom post type | One CSS string in the `_gspb_post_css` meta field |
| Pattern, template, template part, a hook of the theme | `"CSSRender":"1"` on every block that has styles |

`scripts/convert.js` with `--export page` or `--export template` does both. The rest of this file is for block code that does not come from there.

## Pages and posts: `_gspb_post_css`

The field replaces the whole CSS of the page. When you change a part of a page, read the old value first and change it there; otherwise the rest of the page loses its styles.

Take the CSS of all blocks in their order:

1. of a Style Manager block: `customCss`, then for each entry of `dynamicGClasses` its `css` and the `css` of its `selectors`;
2. of other blocks: `customCSS_Extra` in their `styleAttributes`, with `{CURRENT}` replaced by `.` and the `localId` of the block.

Structured `styleAttributes` of a single block (`"fontSize":["20px"]`) have no CSS text in the block. Put such styles into a class, or write the rule yourself: `.gsbp-abc1234{font-size:20px}`.

```bash
curl -sf -u "LOGIN:APP_PASSWORD" -H "Content-Type: application/json" -d @page.json \
    "https://example.com/wp-json/wp/v2/pages/123"
# page.json: {"content":"<!-- wp:... -->","meta":{"_gspb_post_css":".acme-hero{...}"}}
```

Use the core route. `greenshift/v1/css_settings` damages CSS in GreenShift up to 13.2.5 and GreenLight up to 3.4.0: it removes backslashes and `%3C`, so icons and `data:` images break. It also answers with status 200 when it failed.

Read the page back after saving (`?context=edit`, `meta._gspb_post_css`). An empty field means that the account may not write it.

## Patterns, templates and template parts: `CSSRender`

Add `"CSSRender":"1"` to every block, nested ones too, that has `styleAttributes` or `dynamicGClasses`. PHP then prints the CSS in front of the block. The block also needs an `id`.

```html
<!-- wp:greenshift-blocks/element {"id":"gsbp-a1b2c3d","localId":"gsbp-a1b2c3d","tag":"div","type":"no","isVariation":"stylemanager","dynamicGClasses":[{"value":"acme-card","type":"local","label":"acme-card","localed":false,"css":".acme-card{color:red}","attributes":{"styleAttributes":{"color":["red"]}},"originalBlock":"greenshift-blocks/element","selectors":[]}],"className":"acme-card","CSSRender":"1"} -->
<div class="acme-card"></div>
<!-- /wp:greenshift-blocks/element -->
```

- Only entries with `"type":"local"` are printed, and `value` is the class name. An entry without them has no effect.
- In GreenShift up to 13.2.5 and GreenLight up to 3.4.0, `CSSRender` does not print the `customCss` of a Style Manager (keyframes, fonts, rules without a class). For such a site put that CSS into a Custom HTML block as `<style>...</style>` in front of the content.
- A `<` in CSS is cut here: write `max-width: 600px` instead of `width < 600px`, and `%3Csvg` in `data:` addresses.
- Don't use `CSSRender` in pages and posts, the CSS would be there twice.
