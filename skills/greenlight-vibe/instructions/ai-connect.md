# Working over the site's connection (MCP)

You are connected to the WordPress site itself. The site reads what you send, turns HTML into blocks and shows the change in the user's open editor. So there is no temporary file, no `convert.js`, no application password and no code for the user to paste. The rules for HTML in `SKILL.md`, Step 1, still apply; this file says what is different here.

## Start

1. `get_open_editor`: which page is open, what is selected, and what new sections are made as (`gs_blocks` or `html`). "This page" and "this section" mean those.
2. `get_page`: the sections in order, each with index, name, class and text.
3. `get_design_system`: before any design work. It returns the Stylebook of the site.

If no page is open, find it with `list_pages` and give the user its `edit_link`, so they can watch. Without an open editor, changes are saved to the page at once as a revision, and new HTML can only become a Custom HTML block or ready block markup.

## Two kinds of sections

| Format | What it becomes | When |
| --- | --- | --- |
| `gs_blocks` | GreenShift blocks: every element can be edited with the controls of the editor | The user chose GreenShift blocks, or did not choose |
| `html` | One core Custom HTML block with its CSS and JS | The user chose HTML |

Leave `format` out to follow the user's choice in the editor. Send plain HTML for both, the site does the rest. Never change the kind of an existing section unless asked.

## The HTML you send

- One root element per section, with a class that no other section has: `<section class="acme-hero alignfull">`. Prefix every class with the same word (4 letters or more).
- First `<style>`, then the root element, then an optional `<script>`. No document around it, no CDN frameworks.
- Prefer flat CSS. Nested rules, `@supports` and `@container` work, but in GreenShift blocks they become custom CSS, which the user can't change with the controls. `@media` and `@keyframes` are fine.
- Scripts inline, in the `<script>` of the section. For motion import the plugin's own library, see [scripts.md](scripts.md); a script file from another site only when the user agrees.
- The answer can have `notes`: what could not be kept or was left out. Fix it, or tell the user.
- Every selector starts with a class of the section. No bare `h2 {}` or `* {}`, no `body`, no `:root`.
- Give headings, paragraphs and lists their own margins, and a line height wherever you set a font size.
- Content is visible without JavaScript. Reveal effects are CSS animations.
- Images: `upload_image` first, then use the address it returns, with `alt`, `width` and `height`.
- Other blocks may stand inside the HTML as complete block markup, for example a query loop, a form or a shortcode:

```html
<style>.acme-news{padding:var(--wp--preset--spacing--80, 5.06rem) 24px}</style>
<section class="acme-news alignfull">
  <h2 class="acme-news__title">Latest news</h2>
  <!-- wp:query {"queryId":1,"query":{"perPage":3,"postType":"post","inherit":false}} -->
  <div class="wp-block-query"><!-- wp:post-template --><!-- wp:post-title {"isLink":true} /--><!-- /wp:post-template --></div>
  <!-- /wp:query -->
</section>
```

Loops, dynamic values, charts and user-made placeholders are explained in [dynamic-loops.md](dynamic-loops.md), [dynamic-placeholders.md](dynamic-placeholders.md), [charts.md](charts.md) and [custom-placeholders.md](custom-placeholders.md) (read them with `get_guide`).

## Colors, variables and shared styles

The Stylebook is the only place for shared values. Do not declare them in `:root`, in a section or in custom CSS.

| Need | Do this |
| --- | --- |
| A value the site already has | `var(--name, value)`, the value as fallback |
| A new color, spacing, size, radius or shadow used in several places | `set_variables`, then `var(--name, value)` |
| A site color changed everywhere | `set_colors` with its variable name |
| The same button, card or label look in several sections | `save_class`, then put the class name on the elements |
| Default look of headings, text, buttons | `set_element_style` |
| A look used in one section only | The `<style>` of that section |

Use what exists before you add anything. Choose variables by meaning: a background never takes the text color, even when both have the same value today. Stylebook changes apply to the whole site at once, are not part of the page's undo and need an administrator: say what you will change before you do it.

## Changing a page

- Wording: `replace_text`. It cannot break the design.
- One section: `get_section` with `as: "html"`, change that text, send all of it back with `update_section`. What you leave alone keeps its settings: animations, dynamic data, conditions and styles the user set by hand. So change the HTML you got, do not write the section again.
- Classes like `gsbp-1a2b3c4` belong to single blocks and hold the user's own styles. Keep them on their elements.
- Comments such as `<!-- wp:... -->` in that HTML are blocks. Keep them whole, with their attributes.
- New sections one by one with `add_section`. Give each a short `name`; it is what the user sees in the list of blocks.
- Read again before you write if the user may have edited the page meanwhile.

## After a change

- Say in one or two sentences what changed. The user sees the page, do not describe it.
- With the page open, nothing is saved until `save_page` or the user's own Save. Save only when they say so.
- `undo` takes back your last change to the open page. For saved pages use `list_revisions` and `restore_revision`.
- Look at the page if you can (the preview link), at 375 px and at full width. Check that text wraps, nothing overflows and contrast is good.

If a tool answers with an error, read it: it says what to do. Do not go around it with another tool.
