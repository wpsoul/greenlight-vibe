# Core Block Structure

All Greenshift Element blocks follow this basic structure:

```html
<!-- wp:greenshift-blocks/element {JSON Parameters} -->
<html_tag class="optional classes" ...other_attributes>
  <!-- Inner content (text, other blocks, or empty) -->
</html_tag>
<!-- /wp:greenshift-blocks/element -->
```

### Block Identity

Give every element block a unique `id` and the same value in `localId`: `gsbp-` followed by 7 hex characters. `scripts/convert.js` writes them; hand-written blocks need them too.

-   A block without them gets both from the editor on load, one store update per block. On a large page those updates can run the browser tab out of memory.
-   The editor replaces a repeated `id`, and on a Style Manager block that also clears the CSS of its local classes.
-   The block's `save()` adds `localId` to the classes of a block with `styleAttributes`, so the stored markup needs that class too, or the block fails validation:

```html
<!-- wp:greenshift-blocks/element {"id":"gsbp-a1b2c3d","localId":"gsbp-a1b2c3d","textContent":"Styled","styleAttributes":{"color":["#123456"]}} -->
<div class="gsbp-a1b2c3d">Styled</div>
<!-- /wp:greenshift-blocks/element -->
```

The Style Manager block is the one exception when a page's CSS and scripts are left to an editor save: without `id` and `localId` the editor writes that block on load, and WordPress only saves a published page that has changed. A page whose CSS and scripts you deliver yourself (`_gspb_post_css`, `wp:html`) can give it an `id` like any other block.

### HTML Tag

-   **`tag`**: Specifies the HTML tag for the element (e.g., `"h2"`, `"a"`, `"img"`, `"svg"`).
    -   If omitted, defaults to `"div"`.
    -   For SVG icons, use `tag: "svg"`.
    -   Prefer `tag: "a"` over `tag: "button"` for button-like elements, unless it's part of a form requiring a `<button>`.

Common tags: `"div"`, `"section"`, `"a"`, `"span"`, `"h1"`-`"h6"`, `"p"`, `"img"`, `"svg"`, `"button"`

## Block Content (`type`)

Determines how the block's content is handled:

### `type: "text"` - Text Only

For blocks containing only text content.

-   **Requires `textContent` parameter**: The text content must be duplicated in the `textContent` JSON parameter.
-   Allowed HTML within text: inline tags such as `<strong>`, `<em>`, `<a>`, `<span>`, `<br>`. In the JSON they are escaped (`\u003cstrong\u003e`), and the text has to be the same as in the markup.
-   A `<`, `>` or `&` that is text is written as `&lt;`, `&gt;`, `&amp;` in both places.
-   **Example:**

```html
<!-- wp:greenshift-blocks/element {"textContent":"My text"} -->
<div>My text</div>
<!-- /wp:greenshift-blocks/element -->
```

### `type: "inner"` - Container/Nested Blocks

For blocks containing other blocks as children.

-   If a block contains **both** simple text and nested blocks, use `type: "inner"` and wrap the simple text in its own `<span>` element block.
-   **Example:**

```html
<!-- wp:greenshift-blocks/element {"tag":"a","type":"inner"} -->
<a><!-- wp:greenshift-blocks/element {"textContent":"Inner block text","tag":"span"} -->
<span>Inner block text</span>
<!-- /wp:greenshift-blocks/element --></a>
<!-- /wp:greenshift-blocks/element -->
```

### `type: "html"` - Raw HTML

For markup that should stay as it is: the wrapper is a block, its contents are not. The HTML is stored twice, escaped in `textContent` and as markup.

```html
<!-- wp:greenshift-blocks/element {"id":"gsbp-0465cc0","localId":"gsbp-0465cc0","textContent":"\u003chr /\u003e","tag":"span","type":"html"} -->
<span><hr /></span>
<!-- /wp:greenshift-blocks/element -->
```

### `type: "no"` - Empty/Spacer Elements

For blocks with no inner content, typically used as visual spacers or decorative elements defined purely by styles.

-   **Example:**

```html
<!-- wp:greenshift-blocks/element {"type":"no"} -->
<div></div>
<!-- /wp:greenshift-blocks/element -->
```

---

### Responsive Array Format

Each property is an **array** representing responsive values:

-   `["desktop", "tablet", "mobile_landscape", "mobile_portrait"]`
-   If fewer values are provided, they apply upwards (e.g., `["10px"]` applies to all).
-   If only desktop value provided, use just one value in array, example `["10px"]`. **Do not use** `["10px", null, null, null]` in such cases.

| Values Provided | Behavior |
|-----------------|----------|
| `["10px"]` | Applies to all breakpoints |
| `["20px", "15px"]` | Desktop: 20px, others: 15px |
| `["20px", "15px", "12px", "10px"]` | Each breakpoint specific |


## Other Common Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `className` | String | Classes of the element, the same as in the markup |
| `anchor` | String | Sets HTML `id` attribute |
| `metadata` | Object | `{"name": "Block Name"}` for editor. Add it with relevant names for logical parts and sections |