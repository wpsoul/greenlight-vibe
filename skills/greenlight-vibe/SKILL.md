---
name: greenlight-vibe
description: Build, edit and publish WordPress pages with GreenShift/GreenLight blocks. Converts HTML, CSS and JS to Gutenberg blocks and blocks back to HTML, saves pages, templates and patterns over REST or WP-CLI, builds query loops, archives and WooCommerce templates with dynamic data, charts, custom placeholders, code snippets, limited client accounts and site memory files. Use when the user asks to design something for WordPress, convert anything to WordPress blocks, edit a page made with GreenShift or GreenLight, or work on a site connected through AI Connect. Triggers on wordpress, gutenberg, greenshift, greenlight, convert to wordpress blocks, convert greenshift blocks to html, query loop, build chart.
---

# GreenShift/GreenLight blocks for WordPress

Make production-ready Gutenberg blocks with the Element block of GreenShift or GreenLight (`greenshift-blocks/element` in both). You write plain HTML, CSS and JS; a script turns it into block code that can be pasted into the editor or saved to a site.

## Choose the way

| Situation | Do this |
| --- | --- |
| You have the site's own tools (`get_open_editor`, `get_page`, `add_section`) | Follow [ai-connect.md](instructions/ai-connect.md) instead of this workflow. The site converts your HTML itself and shows changes in the open editor. From this file only the HTML rules of Step 1 apply |
| New design, code for the user to paste | [Build a design](#build-a-design-and-convert-it) |
| New design, saved to a site by you | The same, then [Save to a site](#save-to-a-site) |
| Existing page made with GreenShift/GreenLight blocks | [Edit an existing page](#edit-an-existing-page) |

## Build a design and convert it

### Step 1: Write clean HTML, CSS and JS

Always start with HTML, and follow these rules:

1. Vanilla HTML, CSS and JS in one file. No React, no TypeScript, no Tailwind or other CSS framework.
2. Styles go in `<style data-wp-block-html="css">...</style>`, scripts in `<script data-wp-block-html="js">...</script>`. Keep `<link>` tags as they are.
3. Class and id names are unique and share a prefix of at least 4 letters: `acme-hero`, `acme-hero__title`.
4. No `:root` variables: declare variables on the class of the parent block. No styles on `body` or `html`, put general styles on the class of the parent block. No `* {}` rules, the converter drops them.
5. All first content is in the HTML. Scripts do not create it. No inline handlers such as `onclick`.
6. Headings and paragraphs need their own top and bottom margin. Lists need their left margin and padding reset. An element with its own font size also needs a line height.
7. **Never depend on a script for visibility.** Block scripts do not run in the editor, so a block with `opacity:0`, `visibility:hidden` or `display:none` that waits for JavaScript is invisible while editing. Make entrance and reveal effects with CSS: `@keyframes` with `animation`, and `animation-timeline: view()` with `animation-range` for scroll. If only JavaScript can do it, set the hidden state inside the script right before animating.
8. Prefer flat CSS. Nested rules, `@container`, `@supports` and `@layer` work, but they land in the custom CSS of a class, where the user can't change them with the controls.
9. Write media queries as `max-width` and `min-width`, not `width < 600px`, when the code goes to a template or pattern: a `<` in CSS is cut there.
10. For motion in JS use the Motion library that comes with the plugin, see [scripts.md](instructions/scripts.md). A library from a CDN works only when the user agrees to load it.

**Full width sections with centered content** are the top blocks of the page and use this structure:

```html
<section class="wp-section alignfull" data-type="section-component">
    <div class="wp-content-wrap" data-type="content-area-component">
        Your centered content
    </div>
</section>
```

```css
.wp-section{display:flex;justify-content:center;flex-direction:column;align-items:center;padding-right:var(--wp--custom--spacing--side, min(3vw, 20px));padding-left:var(--wp--custom--spacing--side, min(3vw, 20px));padding-top:var(--wp--custom--spacing--top, 0px);padding-bottom:var(--wp--custom--spacing--bottom, 0px);margin-top:0px;margin-bottom:0px;position:relative;}
.wp-content-wrap{max-width:100%;width:var(--wp--style--global--wide-size, 1200px);}
```

You can add a background and other styles and change the top and bottom padding. Keep the `alignfull` class, the `--wp--style--global--wide-size` width and the `--wp--custom--spacing--side` padding.

### Step 2: Use the site's variables

Where a value matches or comes close to a variable in [variables.md](instructions/variables.md), use the variable with the value as fallback: `var(--wp--preset--spacing--50, 1.5rem)`.

### Step 3: Add what the task needs

| The user asks for | Read |
| --- | --- |
| Dynamic content: post title, price, custom field | [dynamic-placeholders.md](instructions/dynamic-placeholders.md) |
| Query loops, archives, related posts, product lists | [dynamic-loops.md](instructions/dynamic-loops.md) and [dynamic-placeholders.md](instructions/dynamic-placeholders.md) |
| Charts | [charts.md](instructions/charts.md) |
| Shared variables or fonts in the plugin's settings | [global-settings.md](instructions/global-settings.md) |

Add dynamic placeholders only when the user asked for dynamic content or a query loop.

These need GreenShift newer than 13.2.5. The site has them when `GET /wp-json/greenshift/v1` lists the route `/greenshift/v1/skill`; GreenLight does not have them:

| The user asks for | Read |
| --- | --- |
| A dynamic value that no built-in placeholder covers, or placeholders in a Custom HTML block | [custom-placeholders.md](instructions/custom-placeholders.md) |
| Site behaviour: PHP hooks, shortcodes, REST routes, site-wide CSS, a small script | [code-snippets.md](instructions/code-snippets.md) |
| An account that can do only certain things | [user-access.md](instructions/user-access.md) |
| A prompt names a site memory file | [memory.md](instructions/memory.md) |

### Step 4: Convert

Save the HTML to a temporary `.html` file and run the converter from the folder of this skill (`${CLAUDE_PLUGIN_ROOT}/skills/greenlight-vibe` when it is installed as a Claude Code plugin). It is plain Node.js without dependencies. If you read this skill from a web address, download the script from its link below first.

```bash
node scripts/convert.js page.html -o blocks.txt                       # code to paste into the editor
node scripts/convert.js page.html --export page -o page.json          # page or post, for REST or WP-CLI
node scripts/convert.js page.html --export template -o template.json  # pattern, template or template part
```

The script is [scripts/convert.js](scripts/convert.js). What it does:

- All CSS goes into one Style Manager block: a local class for every class name, with controls (`styleAttributes`) for what the editor has controls for, hover, focus and other states as selectors, media queries and the rest as custom CSS. Keyframes, fonts and rules without a class go to `customCss`.
- All inline JS becomes `customJs` of that block. Script files (`<script src>`) and data (`application/ld+json`) stay as tags in a Custom HTML block at the end.
- Every element becomes an Element block with a unique `id` and `localId`. Text with inline formatting (`<strong>`, `<a>`, `<span>`) stays one text block.
- What the Element block can't hold, such as `<colgroup>`, `<noscript>` or a `<select>` with groups, becomes a Custom HTML block.

**Read its messages on stderr.** Each `Note:` names something it left out or changed. Fix the HTML and convert again, or tell the user.

Do not write block code by hand when the converter can make it. If you have to, read [core-structure.md](instructions/core-structure.md) and [attributes.md](instructions/attributes.md) first.

### Step 5: Hand over

When the user pastes the code, return **only** the block code, without explanations and without HTML comments of your own. For names in the list of blocks use `metadata:{"name":"..."}`. The editor makes the page's CSS and stores scripts itself when the user saves.

## Very complex pages: one block

Use `--single` instead of a block for every element when the page has more than 10 full-screen sections, or when the normal result does not work in the editor (invalid blocks, a slow editor, a broken layout):

```bash
node scripts/convert.js page.html --single -o blocks.txt
node scripts/convert.js page.html --single --export page -o page.json
```

The whole page becomes one Element block with `type: "html"`: the HTML in `textContent`, the CSS as it is in `styleAttributes.customCSS_Extra`, the JS in `customJs`. All rules of Step 1 still apply. Tell the user that such a page is edited as code, not with the controls.

## Edit an existing page

For a small change (a text, a color, a link) edit the block code directly and keep everything else. A text is stored twice, in `textContent` and in the markup, and both have to match. A style is stored twice too, in `styleAttributes` and in `css`.

For a bigger change:

1. Take the raw content of the page (`content.raw` with `?context=edit`) and check that it has `greenshift-blocks/element` blocks.
2. Turn it into HTML with [scripts/deconvert.js](scripts/deconvert.js):

   ```bash
   node scripts/deconvert.js blocks.txt -o page.html
   ```

3. Change the HTML, CSS and JS.
4. Convert it again and replace the **whole** original content, not a part of it.

Going through HTML loses settings that HTML can't show, such as animations and visibility conditions made in the editor. If the page has them, edit the block code directly, or tell the user before you replace it.

## Save to a site

### Step 1: Confirm the connection

Do not convert or publish before one of these works:

- **REST API with an application password.** You need the site URL, the login and an application password (Users → Profile → Application Passwords). Test it:

  ```bash
  curl -sf -u "LOGIN:APP_PASSWORD" "https://example.com/wp-json/wp/v2/users/me?context=edit"
  ```

  `401` or `403` means wrong credentials: ask the user to check them. The account has to be an administrator or editor with the right to save unfiltered HTML, otherwise WordPress removes scripts and SVG.
- **WP-CLI.** Test it with `wp option get siteurl` (add `--path`, `--ssh` or `--url` as needed).

If neither is there, ask the user for access and stop. Do not write credentials into files of the project.

### Step 2: Export

```bash
node scripts/convert.js page.html --export page -o page.json
```

`--export` does what the editor does on save: it puts the page's CSS into the `_gspb_post_css` meta field and moves scripts into a Custom HTML block, where they run without the editor. For patterns, templates and template parts use `--export template`: the blocks print their CSS themselves (`"CSSRender":"1"`), because these have no page CSS.

If the plugin is in another folder (GreenLight: `gl-page-builder`) and the scripts use `{{PLUGIN_URL}}`, add `--plugin-url /wp-content/plugins/gl-page-builder`.

Details, and what to do with block code that did not come from the converter: [validate-styles.md](instructions/validate-styles.md) and [validate-scripts.md](instructions/validate-scripts.md).

### Step 3: Save

The JSON file is the body of the request. Create a draft first and give the user its link; publish when they agree.

```bash
# New page. The file has the content and the CSS; title and status go into the URL
curl -sf -u "LOGIN:APP_PASSWORD" -H "Content-Type: application/json" -d @page.json \
    "https://example.com/wp-json/wp/v2/pages?title=About%20us&status=draft"

# Existing page
curl -sf -u "LOGIN:APP_PASSWORD" -H "Content-Type: application/json" -d @page.json \
    "https://example.com/wp-json/wp/v2/pages/123"
```

| What | Route |
| --- | --- |
| Post, custom post type | `/wp/v2/posts`, `/wp/v2/{rest_base}` |
| Pattern | `/wp/v2/blocks` |
| Template, template part | `/wp/v2/templates/{theme}//{slug}`, `/wp/v2/template-parts/{theme}//{slug}` |

With WP-CLI:

```bash
node -p 'require("./page.json").content' | wp post create --post_type=page --post_title="About us" --post_status=draft --porcelain -
node -p 'require("./page.json").meta._gspb_post_css' | wp post meta update 123 _gspb_post_css
```

Do not send the CSS to `greenshift/v1/css_settings`: up to GreenShift 13.2.5 and GreenLight 3.4.0 that route damages it (`content:"\2192"` becomes `2192`). `POST /wp/v2/pages/{id}/meta` does not exist.

If the page has its own hero with a heading, check whether the theme has a page template without a title and set it (`"template"` in the request).

### Step 4: Check

Open the page and look at it at 375 px and at full width: styles are there, scripts run, nothing overflows. Open it in the editor too if you can: no block may ask for recovery. Report what you saved, with the link.

Google Fonts and variables can go into the plugin's settings, so that the user can change them there: [global-settings.md](instructions/global-settings.md).
