# Code Snippets

Use this when the user wants **behaviour** instead of a page section: a PHP hook, filter, shortcode or REST route, site-wide CSS, or a small frontend script. GreenShift stores each snippet as a file in `wp-content/greenshift-snippets/` and shows it in **GreenShift → Snippets**, where the user can edit it or switch it off.

Not everything belongs in a snippet:

| Need | Where it goes |
| --- | --- |
| Styles of one block or section | Block styles (`styleAttributes`, `dynamicGClasses`), see [core-structure.md](core-structure.md) |
| Colors, fonts, spacing for the whole site | GreenShift variables and stylebook, see [variables.md](variables.md) and [global-settings.md](global-settings.md) |
| Animations and interactions of blocks | Block attributes and [scripts.md](scripts.md) |
| A live value inside a page (date, price, custom field) | A placeholder, see [dynamic-placeholders.md](dynamic-placeholders.md) and [custom-placeholders.md](custom-placeholders.md) |
| Changes to theme or plugin files | Don't edit them. Hook into them from a snippet |

## How the site is protected

1. **Checks on save.** PHP syntax errors and names that already exist are refused, and nothing is written.
2. **Test load.** Before PHP goes live, the home page and the dashboard are loaded with the new code in a separate request. If either crashes, the save is refused and the previous version stays live.
3. **Automatic switch-off.** An active snippet that causes a fatal error later is switched off, and the error is stored with it.
4. **History.** Every change keeps the previous version (newest 10).

The test shows that the site loads, not that the feature works. Check the behaviour yourself.

## Which access to use

| You have | Use |
| --- | --- |
| GreenShift connected as an MCP connector | The snippet tools below |
| Shell access to the site | WP-CLI: `wp greenshift-snippets …` |
| A username and an application password | REST API: `/wp-json/greenshift-snippets/v1` |

If a call says that the module is **paused**, the separate Site Snippets plugin is active on that site. It then runs the snippets, and GreenShift does not. Tell the user; they can import those snippets in GreenShift → Snippets.

If a call says that the account cannot manage snippets, pass the reason on to the user. `DISALLOW_FILE_EDIT` or `DISALLOW_FILE_MODS` in `wp-config.php` switches snippets off on purpose: don't look for a way around it.

## Workflow

1. **List the snippets.** Update one that already does the job instead of adding a duplicate. The list shows the functions and classes that are taken, and the site's PHP version.
2. **Write the code** by the rules below. One feature per snippet, with a clear title and a description the site owner understands.
3. **Save it**, and fix every reported error.
4. **Test and activate it**, once the user agrees.
5. **Check the behaviour**: open the page, call the route, render the shortcode, look at the browser console.
6. **Tell the user** what the snippet is called, what it does, where it runs, and that they can switch it off in GreenShift → Snippets.

## MCP tools

| Tool | Does |
| --- | --- |
| `list_snippets` | Lists snippets. `can_run_php` says whether you may run PHP on this site |
| `get_snippet` | One snippet with its code and versions |
| `save_snippet` | Creates a snippet, **always inactive**, or updates the one with the given `slug` |
| `test_snippet` | Checks a saved snippet without switching it on |
| `activate_snippet` / `deactivate_snippet` | Switches it on or off |
| `delete_snippet` | Deletes it with its history. Confirm with the user first |

PHP is limited until the user allows it under **GreenShift → Snippets → Settings → AI apps may run PHP**. While that is off, you can save inactive PHP snippets, and the user switches them on. CSS and JS have no such limit.

## Where a snippet runs

| Type | `everywhere` | `frontend` | `admin` |
| --- | --- | --- | --- |
| PHP | Every request (default) | Everything except wp-admin screens; AJAX requests are included | wp-admin |
| CSS | Site, block editor canvas and wp-admin | Site and block editor canvas (default) | wp-admin |
| JS | Site and wp-admin | Site, in the footer (default) | wp-admin |

Use the narrowest scope that works. `priority` sets the load order: lower first, default 10.

## Writing PHP

- The file is loaded with the plugins, before `init`. **Put all behaviour in hooks** (`add_action`, `add_filter`, `add_shortcode`, `register_rest_route` inside `rest_api_init`). `is_user_logged_in()`, `is_singular()` and similar functions fail at load time.
- **Prefix every name**: functions, classes, constants, options, shortcodes. Don't wrap functions in `function_exists()` to avoid a clash; choose a unique name.
- **Print nothing at load time**: no `echo`, no HTML outside PHP, no `exit`. Print from a hook callback and **escape the output** (`esc_html`, `esc_attr`, `esc_url`, `wp_kses_post`).
- **Treat input as hostile**: sanitize it, check capabilities, verify nonces, give REST routes a real `permission_callback`, use `$wpdb->prepare()`.
- Don't write files, change plugin or theme files, or run shell commands.
- Leave out the opening `<?php` tag.

```php
// Reading time before the content of single posts.
add_filter( 'the_content', 'mysite_reading_time', 5 );

function mysite_reading_time( $content ) {
	if ( ! is_singular( 'post' ) || ! in_the_loop() || ! is_main_query() ) {
		return $content;
	}
	$words   = str_word_count( wp_strip_all_tags( $content ) );
	$minutes = max( 1, (int) ceil( $words / 220 ) );
	return '<p class="mysite-reading-time">' . esc_html( sprintf( '%d min read', $minutes ) ) . '</p>' . $content;
}
```

## Writing CSS

- Plain CSS without `<style>` tags. It loads as a stylesheet, also in the block editor canvas.
- Use the site's variables (`var(--wp--preset--…)` and GreenShift's own, see [variables.md](variables.md)) instead of fixed values.
- Target your own classes. Don't restyle `body`, `a` or `h1` unless the user asked for a site-wide change.

## Writing JS

- Plain JS without `<script>` tags. Code with a top-level `import` or `export` loads as a script module; its `@wordpress/…` imports become dependencies. Other code loads as a normal footer script.
- Don't assume that jQuery is loaded.
- Check that elements exist before you use them, and wrap normal scripts in a function so they leave no global names.
- JS is not tested on the server. Open a page and look at the console after saving.

### Interactive HTML sections

For tabs, filters, counters or "load more" in a **Custom HTML block**, use the WordPress Interactivity API: directives in the markup, the store in a JS snippet. In GreenShift blocks, use the block's own interactions first ([scripts.md](scripts.md)).

```html
<div class="mysite-faq" data-wp-interactive="mysite/faq" data-wp-context='{ "open": false }'>
  <button data-wp-on--click="actions.toggle" data-wp-bind--aria-expanded="context.open">What is included?</button>
  <div data-wp-bind--hidden="!context.open">Everything you see on this page.</div>
</div>
```

```js
import { store, getContext } from '@wordpress/interactivity';

store( 'mysite/faq', {
	actions: {
		toggle() {
			const context = getContext();
			context.open = ! context.open;
		},
	},
} );
```

The server fills in the first state of the directives while an active JS snippet imports `@wordpress/interactivity`. The editor does not run stores, so don't hide content with CSS until a script shows it.

For data from the server, add a PHP snippet with a `wp_ajax_…` handler and call it from an action. Pass the address and a nonce with `wp_interactivity_state()`, and check the nonce and the user's rights before you change anything.

## WP-CLI

Pass `--user=<admin login>`, so that the dashboard test runs logged in.

```bash
wp greenshift-snippets status
wp greenshift-snippets list --type=php
wp greenshift-snippets validate reading-time.php
wp greenshift-snippets save reading-time reading-time.php --title="Reading time" --scope=frontend --status=inactive --user=admin
wp greenshift-snippets test reading-time --user=admin
wp greenshift-snippets activate reading-time --user=admin
wp greenshift-snippets get reading-time --field=code
wp greenshift-snippets rollback reading-time --user=admin
wp greenshift-snippets deactivate reading-time --user=admin
```

`save` creates or updates a snippet; the type comes from the file extension. **Without `--status=inactive` a new snippet is active at once.** After a save, the web server can run the old PHP for a few seconds, so wait before you test over HTTP.

## REST API

Base: `/wp-json/greenshift-snippets/v1`, Basic auth with an application password that the user allowed in **GreenShift → Snippets → Settings → REST API**. That permission covers PHP too.

| Method | Route | Does |
| --- | --- | --- |
| GET | `/status` | PHP version, safe mode, counts |
| GET | `/snippets?type=php` | List without code |
| POST | `/snippets` | Create: `title`, `type`, `code`, `slug?`, `description?`, `scope?`, `priority?`, `active?` (**default `true`**) |
| GET | `/snippets/<slug>` | One snippet with code, error and versions |
| PUT | `/snippets/<slug>` | Change any of these fields except `type` |
| DELETE | `/snippets/<slug>` | Delete with its history |
| POST | `/snippets/<slug>/test`, `/activate`, `/deactivate`, `/rollback` | As the names say; `rollback` takes `revision?` |
| POST | `/validate` | Check `type` and `code` without saving |

Build the JSON body with a tool (for example `JSON.stringify`), not by hand.

| Error code | What to do |
| --- | --- |
| `gspb_snippets_invalid_code` | Fix the lines in `data.errors`; they count from the first line of your code |
| `gspb_snippets_clash` | Rename the functions or classes in `data.clashes` |
| `gspb_snippets_test_failed` | The site crashed with your code; the reason is in `data.error`. Nothing changed |
| `gspb_snippets_loopback_failed` | The site could not load itself for the test. Tell the user. Use `skip_test` only if they agree |
| `gspb_snippets_exists` | Update that snippet or choose another slug |
| `gspb_snippets_forbidden`, `…_api_disabled`, `…_app_password_not_allowed` | Pass the message on to the user and stop |

## If the site breaks

- The snippet that caused a fatal error is already off. Its error is shown in GreenShift → Snippets.
- **Safe mode:** `define( 'GSPB_SNIPPETS_SAFE_MODE', true );` in `wp-config.php` skips every snippet. Remove the line when the snippet is fixed.
- As a last step, rename the snippet's file in `wp-content/greenshift-snippets/` over FTP.
