# Custom Placeholders

A custom placeholder is a `{{NAME}}` token whose value the site computes in PHP: opening hours, a price, the number of members, the newest item of a list. The user manages them in **GreenShift → Snippets → Placeholders**.

**Look for an existing one first.** GreenShift's own placeholders (`{{POST_TITLE}}`, `{{META:key}}`, `{{SITE_URL}}` and more) are in [dynamic-placeholders.md](dynamic-placeholders.md). `list_placeholders` returns those and the site's custom ones.

The Snippets module adds these without any code:

| Placeholder | Value |
| --- | --- |
| `{{SITE_NAME}}`, `{{SITE_TAGLINE}}` | Site title and tagline |
| `{{CURRENT_YEAR}}` | The current year |
| `{{CURRENT_DATE:j F Y}}` | Today's date in a PHP date format |

## Syntax

- `{{NAME}}` or `{{NAME:argument}}`. A name has 2 to 40 uppercase letters, digits and underscores, and starts with a letter. The argument cannot contain braces, double quotes, `<`, `>` or line breaks.
- Older content from Greenlight Native uses three braces, `{{{NAME}}}`. It still works; write two braces in new content.
- An unknown token stays visible as it is. A placeholder that is switched off or failed prints nothing.

## Where they work

| Place | How to write them |
| --- | --- |
| GreenShift blocks | As GreenShift's own placeholders: `data-gl-dynamic-text="{{OPENING_HOURS}}"` and the other converter attributes in [dynamic-placeholders.md](dynamic-placeholders.md) |
| Custom HTML block | Directly in text and attributes: `<a href="{{POST_URL}}" title="{{POST_TITLE}}">` |

```html
<footer class="site-footer">
  <p>© {{CURRENT_YEAR}} {{SITE_NAME}}</p>
  <p>Open today: {{OPENING_HOURS}}</p>
</footer>
```

- In a query loop, post placeholders use the post of that loop item.
- Text values are escaped for the place they stand in: text, attributes, links, scripts and styles.
- A placeholder that returns HTML belongs in text, not in an attribute.
- In the editor, the Custom HTML block has a **Dynamic placeholders** panel with the list and the current values. Never paste a value into the content: keep the token.

## Creating one

The code is the **body of a PHP function** with `$arg` and `$context`, which returns the value as a string:

- `$arg` is the text after the colon, or `''`.
- `$context['post_id']` is the current post. Use it instead of the global loop.

```php
$hours = array( 'mon' => '9:00–18:00', 'sat' => '10:00–14:00', 'sun' => 'Closed' );
$day   = '' !== $arg ? strtolower( substr( $arg, 0, 3 ) ) : strtolower( wp_date( 'D' ) );
return isset( $hours[ $day ] ) ? $hours[ $day ] : $hours['mon'];
```

Rules:

- **Treat `$arg` as untrusted.** Compare it with a list of allowed values. Never put it into SQL, a file path, a URL to load, or a function name, and don't use it to choose an option or a user field to print: anyone who can write a page can write the token.
- Return `''` for missing or wrong input. **Don't throw**: an error switches the placeholder off on every page.
- Declare no functions or classes, because the body runs for every token. Use closures, or put helpers in a PHP snippet ([code-snippets.md](code-snippets.md)).
- Keep it fast, and cache slow work in a transient.
- Set `html` only when the value is markup that your code builds, and escape every part of it yourself.
- Don't print private data: the value is visible to every visitor of the page.

Saving checks the code and **runs it once** with `test_arg` and `test_post_id` (by default the newest published post). The answer has the value as `preview`; look at it. When the code fails, nothing is saved.

### MCP

`save_placeholder` creates or updates one, `delete_placeholder` removes it. Saving runs PHP, so the user must first allow **AI apps may run PHP** in GreenShift → Snippets → Settings. While that is off, give the user the name, description and code to add there.

```json
{
  "name": "OPENING_HOURS",
  "description": "Opening hours for today, or for a given weekday",
  "argument": "weekday (mon…sun)",
  "example": "{{OPENING_HOURS:sat}}",
  "test_arg": "sat",
  "code": "return …;"
}
```

Before deleting one, replace its token on the pages that use it, or visitors will see the raw token.

### WP-CLI

```bash
wp greenshift-snippets placeholder list --source=custom
wp greenshift-snippets placeholder save OPENING_HOURS hours.php --description="Opening hours" --argument="weekday" --test-arg=sat --user=admin
wp greenshift-snippets placeholder resolve "© {{CURRENT_YEAR}} {{SITE_NAME}}" --post=123
wp greenshift-snippets placeholder delete OPENING_HOURS
```

### REST API

Base `/wp-json/greenshift-snippets/v1`; access and error format as in [code-snippets.md](code-snippets.md).

| Method | Route | Does |
| --- | --- | --- |
| GET | `/placeholders` | List: name, token, description, argument, example, source, active |
| POST | `/placeholders` | Create, with the fields shown above |
| GET, PUT, DELETE | `/placeholders/<NAME>` | Read with code, change, delete |
| POST | `/resolve` | Values for `tokens` or a `content` string, with `post_id?` |

## Registering from PHP

A PHP snippet, theme or plugin can register placeholders in code. They are listed as `code` and cannot be edited in the admin:

```php
add_action( 'gspb_register_placeholders', function () {
	gspb_register_placeholder( 'SUPPORT_EMAIL', array(
		'description' => 'Support e-mail address.',
		'callback'    => function ( $arg, $context ) {
			return get_option( 'admin_email' );
		},
	) );
} );
```

GreenShift's own blocks and the Custom HTML block resolve custom placeholders. To add more blocks, filter `gspb_placeholder_blocks` (default `array( 'core/html' )`).
