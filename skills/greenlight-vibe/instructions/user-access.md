# Limited access for client accounts

Use this when the owner wants an account that can do only specific things, for example "change the theme colors and nothing else" or "edit the About page and nothing else". Usually an agent will work through that account with an application password.

An application password always carries the full capabilities of its user. So the limits belong to the user: a role that grants nothing beyond `read`, plus one GreenShift PHP snippet that grants exactly the needed abilities through the WordPress capability API. Snippets are covered in [code-snippets.md](code-snippets.md); this file assumes snippets are on (GreenShift → Snippets) and you are connected as an administrator.

## How WordPress decides

- Roles store **primitive** capabilities: `read`, `edit_pages`, `edit_theme_options`, `upload_files`.
- Code asks for **meta** capabilities about one object: `current_user_can( 'edit_post', 42 )`. `map_meta_cap()` turns that into the primitive capabilities the object needs. For someone else's published page, that is `edit_others_pages` and `edit_published_pages`.
- The `user_has_cap` filter receives:
  - `$allcaps`: what the user has.
  - `$caps`: the primitive capabilities this check requires.
  - `$args`: `[0]` is the requested capability and `[2]` the object ID.
  - The user.

  Setting `$caps` to true answers only that one check. Nothing is stored; the filter runs again on every check. That is how one page can be granted without granting `edit_pages` (every page).

## Rules

1. **Grant, don't strip.** Start from a role that has only `read` (normally Subscriber) and add grants.
   - Why: GreenShift switches a snippet off after a fatal error, and the owner can switch it off by hand. Either way the account falls back to its stored role. With a read-only role that means no access at all, not full access.
   - Check the role's real capabilities, because plugins sometimes add some to Subscriber: `GET /wp/v2/users/<id>?context=edit` (the `capabilities` field) or `wp cap list subscriber`. While the snippet runs, it also reduces every listed user to `read`.
   - Never limit an administrator or editor account this way. Use a separate account, and ask before changing an existing user's role.
2. **Grant objects by ID, never broad capabilities.** Grant `edit_post` for listed IDs. Never grant `edit_pages` or `edit_others_pages`, which cover every page. Never grant `edit_theme_options`, which covers menus, widgets, templates and all of Global Styles.
3. **Tie capabilities that have no object to the REST route being served.** `unfiltered_html`, `edit_css` and read-only `edit_posts` have no object ID. Grant them only while serving an allowed route.
   - Resolve the route the way WordPress does: the `rest_route` query var, then `$_POST['rest_route']`, then `$_GET['rest_route']`, then the URL path.
   - A path-only check can be fooled. `POST /wp-json/wp/v2/themes` with the form field `rest_route=/wp/v2/posts` is served as `/wp/v2/posts`.
4. **For part of an object, check the request body.** Capabilities cover whole objects. "Colors only" is part of the Global Styles object, so the snippet also compares the request in `rest_pre_dispatch` and refuses any other change.
5. **Never grant these capabilities**, because each one can lead to full control of the site:
   - Plugins and themes: `edit_plugins`, `install_plugins`, `activate_plugins`, `edit_themes`, `switch_themes`, `edit_theme_options` (for the whole site).
   - Users: `edit_users`, `create_users`, `promote_users`, `list_users`, `delete_users`.
   - Site-wide: `manage_options`, `unfiltered_upload`, `import`, `export`.

   Someone who needs these needs an administrator account.
6. **`unfiltered_html` on pages is the owner's decision.**
   - Sections keep their CSS and JS in `<style>` and `<script>` tags. Without `unfiltered_html`, WordPress strips those tags when this account saves, and the CSS appears as text on the page.
   - With it, the account can put any script on its allowed pages, and that script also runs for administrators who view them.
   - Explain this and ask before setting `'unfiltered_html' => true` for page editing.
   - Global Styles is different, and the snippet always grants it on that route. Without it, WordPress deletes the whole Global Styles custom CSS whenever this account saves colors. It is safe because the colors check refuses any CSS change.

## Workflow

1. **Clarify** with the owner:
   - Which user: an existing one, or a new one.
   - What exactly they may do: which pages or posts by ID or title, colors, media uploads.
   - For page editing: whether saving may keep section CSS/JS (rule 6).

   Pages keep their current status. Publishing a draft needs `'caps' => array( 'publish_pages' )`.
2. **Prepare the user.**
   - New user: `POST /wp/v2/users` with `username`, `email`, a long random `password` and `"roles": ["subscriber"]`. With WP-CLI: `wp user create <login> <email> --role=subscriber`.
   - Existing user: read its role and capabilities first. If they grant more than `read`, ask before changing the role (`POST /wp/v2/users/<id>` with `{"roles":["subscriber"]}`, or `wp user set-role`).
3. **Save the snippet.** Keep one snippet per site, slug `client-access`, title "Client access", scope `everywhere` so REST requests load it.
   - If it already exists (`GET /snippets/client-access`), add the user to `acme_client_access_rules()` and update it with `PUT`. Don't create a second copy: the function names would clash.
4. **Test as the client** with a temporary application password.
   - Create one: `POST /wp/v2/users/<id>/application-passwords` with `{"name":"access test"}`. It returns `password` and `uuid`.
   - Every allowed request must work: read the page with `context=edit`, save it, then read back the raw content and confirm the `<style>` part survived. Save a color and read the styles back.
   - Nearby forbidden requests must return `403`:
     - Another page.
     - Creating a post.
     - `GET /wp/v2/settings`.
     - A typography or CSS change in Global Styles.
     - Global Styles of another theme.
   - Undo test edits, then delete the password: `DELETE /wp/v2/users/<id>/application-passwords/<uuid>`.
5. **Report** to the owner:
   - What the account can do and the snippet slug.
   - How to revoke access: switch off the snippet or revoke the password.
   - Where to create the client's password: **GreenShift → AI Connect → Prompts**, "Works through" set to the application password, or a personal link under **Connections**.

After `wp greenshift-snippets save`, the web server can run the previous version for a few seconds (PHP opcache). Wait about 3 seconds before testing over HTTP.

## The snippet

Replace the example rules. Keys are user IDs.

```php
// Client access for agent accounts. Each listed user keeps only 'read' from
// their role and gets exactly the grants in acme_client_access_rules().
add_filter( 'user_has_cap', 'acme_client_access_caps', 10, 4 );
add_filter( 'rest_pre_dispatch', 'acme_client_access_check_styles', 10, 3 );

function acme_client_access_rules() {
	return array(
		12 => array(
			'posts'           => array( 42 ),             // May edit these posts/pages.
			'unfiltered_html' => true,                    // Keep section CSS/JS when saving them.
			'global_styles'   => 'colors',                // May change colors in Global Styles.
			'caps'            => array( 'upload_files' ), // Extra site-wide capabilities.
		),
	);
}

// REST route being served ('/wp/v2/pages/123'), resolved the way WordPress does.
function acme_client_access_route() {
	global $wp;
	if ( isset( $wp->query_vars['rest_route'] ) ) {
		$route = $wp->query_vars['rest_route'];
	} elseif ( isset( $_POST['rest_route'] ) ) {
		$route = wp_unslash( $_POST['rest_route'] );
	} elseif ( isset( $_GET['rest_route'] ) ) {
		$route = wp_unslash( $_GET['rest_route'] );
	} else {
		$path   = (string) wp_parse_url( $_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH );
		$prefix = '/' . rest_get_url_prefix() . '/';
		$pos    = strpos( $path, $prefix );
		$route  = false === $pos ? '' : substr( $path, $pos + strlen( $prefix ) );
	}
	return is_string( $route ) && '' !== $route ? '/' . ltrim( $route, '/' ) : '';
}

function acme_client_access_is_site_styles( $post_id ) {
	return $post_id && 'wp_global_styles' === get_post_type( $post_id )
		&& (int) WP_Theme_JSON_Resolver::get_user_global_styles_post_id() === $post_id;
}

function acme_client_access_caps( $allcaps, $caps, $args, $user ) {
	$rules = acme_client_access_rules();
	if ( empty( $rules[ $user->ID ] ) ) {
		return $allcaps;
	}
	$rule      = $rules[ $user->ID ];
	$posts     = array_map( 'intval', $rule['posts'] ?? array() );
	$colors    = 'colors' === ( $rule['global_styles'] ?? '' );
	$cap       = $args[0];
	$object_id = isset( $args[2] ) ? (int) $args[2] : 0;
	$grant     = false;

	if ( in_array( $cap, array( 'edit_post', 'read_post' ), true ) ) {
		$grant = in_array( $object_id, $posts, true ) || ( $colors && acme_client_access_is_site_styles( $object_id ) );
	} elseif ( in_array( $cap, array( 'unfiltered_html', 'edit_css' ), true ) ) {
		// Only while saving an allowed item, so its CSS/JS survive the save.
		$route = acme_client_access_route();
		if ( ! empty( $rule['unfiltered_html'] ) && preg_match( '#^/wp/v2/(?:pages|posts)/(\d+)(?:/autosaves)?/?$#', $route, $m ) ) {
			$grant = in_array( (int) $m[1], $posts, true );
		} elseif ( $colors && preg_match( '#^/wp/v2/global-styles/(\d+)/?$#', $route, $m ) ) {
			$grant = acme_client_access_is_site_styles( (int) $m[1] );
		}
	} elseif ( in_array( $cap, $rule['caps'] ?? array(), true ) ) {
		$grant = true;
	} elseif ( 'edit_posts' === $cap && $colors ) {
		// Read-only routes the colors task needs: the active theme and its base styles.
		$grant = (bool) preg_match( '#^/wp/v2/(?:themes|global-styles/themes/.+)$#', acme_client_access_route() );
	}

	$allcaps = array( 'read' => true );
	if ( $grant ) {
		foreach ( $caps as $required ) {
			$allcaps[ $required ] = true;
		}
	}
	return $allcaps;
}

// Global Styles: refuse any change outside colors.
function acme_client_access_check_styles( $result, $server, $request ) {
	$rules = acme_client_access_rules();
	$rule  = $rules[ get_current_user_id() ] ?? null;
	if ( null !== $result || ! $rule || 'GET' === $request->get_method()
		|| ! preg_match( '#^/wp/v2/global-styles/(\d+)$#', $request->get_route(), $m ) ) {
		return $result;
	}
	$post = get_post( (int) $m[1] );
	$old  = $post ? (array) json_decode( $post->post_content, true ) : array();
	foreach ( array( 'settings', 'styles' ) as $key ) {
		if ( null !== $request[ $key ]
			&& acme_client_access_without_colors( $request[ $key ] ) != acme_client_access_without_colors( $old[ $key ] ?? array() ) ) {
			return new WP_Error( 'acme_client_access_denied', 'This account may only change colors in Global Styles.', array( 'status' => 403 ) );
		}
	}
	return $result;
}

function acme_client_access_without_colors( $value ) {
	if ( ! is_array( $value ) ) {
		return $value;
	}
	unset( $value['color'] );
	foreach ( $value as $key => $child ) {
		$value[ $key ] = acme_client_access_without_colors( $child );
		if ( array() === $value[ $key ] ) {
			unset( $value[ $key ] );
		}
	}
	return $value;
}
```

### Rule keys

| Key | Grants | Notes |
| --- | --- | --- |
| `posts` | Read and edit these post/page IDs (content, title, excerpt, their autosaves) | No creating, deleting or other posts. Pages keep their status. |
| `unfiltered_html` | `unfiltered_html` + `edit_css` only while saving one of `posts` | Rule 6: ask the owner. Without it, section `<style>`/`<script>` parts are stripped. |
| `global_styles` | `'colors'`: the active theme's Global Styles, colors only | Includes reading the theme and its base styles. Any other change returns `acme_client_access_denied` (403). |
| `caps` | These primitive capabilities everywhere | Safe choices: `upload_files` (media), `publish_pages` / `publish_posts` (still limited to the `posts` IDs). Never those in rule 5. |

For another kind of access, add one more branch to `acme_client_access_caps()`. Keep it tied to an object ID or a route, then test the allowed and the forbidden requests the same way.

## A tool of its own for one account

The site's AI connection has tools for pages, sections, the Stylebook and images from a URL. An account whose job is something else (products, bookings, order notes) needs two things: the capability, as above, and a tool that does the job. Without the tool, a connected app has the right but no way to use it.

Add the tool in the same snippet with the `gspb_ai_mcp_tools` filter:

- Each tool has `title`, `description`, `properties` (JSON Schema), `required`, `callback( $args )`, and optionally `read` and `destructive`. The callback runs as the connected account, returns an array or a `WP_Error`, and checks the capability itself.
- Register it only when the account has the capability. Everyone else then does not see it.
- One tool, one job, with as few fields as possible. Say in the description what it returns and what to do next.
- A photo that a person drops into the chat cannot travel inside a tool call. Return an address that takes one file: an app that can run commands sends the file there, in any other app the person opens it.
- After saving the snippet, reconnect or start a new chat: apps read the list of tools when they connect.

An example for WooCommerce, a product with a price and a photo. The account also needs `'caps' => array( 'publish_products', 'edit_products', 'edit_published_products', 'assign_product_terms', 'upload_files' )`; without `edit_others_products` it can only change its own products.

```php
// A tool in the site's AI connection, only for accounts that may publish products.
add_filter( 'gspb_ai_mcp_tools', 'acme_product_tool' );
add_action( 'rest_api_init', 'acme_product_photo_route' );

function acme_product_tool( $tools ) {
	if ( current_user_can( 'publish_products' ) ) {
		$tools['add_product'] = array(
			'title'       => 'Add product',
			'description' => 'Add a product to the shop. The answer holds photo_upload, an address that takes one photo within 15 minutes: send the file there as the form field "photo" (curl -F photo=@file.jpg ADDRESS), or give the address to the user to open.',
			'properties'  => array(
				'name'        => array( 'type' => 'string' ),
				'price'       => array( 'type' => 'number', 'minimum' => 0 ),
				'description' => array( 'type' => 'string', 'description' => 'Plain text. Only facts the user gave.' ),
				'status'      => array( 'type' => 'string', 'enum' => array( 'draft', 'publish' ), 'description' => 'Default draft.' ),
			),
			'required'    => array( 'name', 'price' ),
			'callback'    => 'acme_product_add',
		);
	}
	return $tools;
}

function acme_product_add( $args ) {
	$name  = sanitize_text_field( (string) ( $args['name'] ?? '' ) );
	$price = $args['price'] ?? null;
	if ( ! current_user_can( 'publish_products' ) || '' === $name || ! is_numeric( $price ) || $price < 0 ) {
		return new WP_Error( 'invalid', 'A product needs a name and a price, and an account that may add products.' );
	}
	$product = new WC_Product_Simple();
	$product->set_name( $name );
	$product->set_regular_price( wc_format_decimal( $price ) );
	$product->set_description( sanitize_textarea_field( (string) ( $args['description'] ?? '' ) ) );
	$product->set_status( 'publish' === ( $args['status'] ?? '' ) ? 'publish' : 'draft' );
	$id    = $product->save();
	$token = wp_generate_password( 32, false );
	set_transient( 'acme_photo_' . md5( $token ), array( get_current_user_id(), $id ), 15 * MINUTE_IN_SECONDS );
	return array(
		'id'           => $id,
		'status'       => get_post_status( $id ),
		'price'        => html_entity_decode( wp_strip_all_tags( wc_price( $price ) ) ),
		'link'         => get_permalink( $id ),
		'photo_upload' => rest_url( 'acme/v1/product-photo/' . $token ),
	);
}

function acme_product_photo_route() {
	register_rest_route(
		'acme/v1',
		'/product-photo/(?P<token>[A-Za-z0-9]{32})',
		array(
			'methods'             => array( 'GET', 'POST' ),
			'callback'            => 'acme_product_photo',
			'permission_callback' => '__return_true', // The one-time token is the key.
		)
	);
}

function acme_product_photo( $request ) {
	$key  = 'acme_photo_' . md5( $request['token'] );
	$item = get_transient( $key );
	if ( ! is_array( $item ) ) {
		return new WP_Error( 'expired', 'This address was used or has expired.', array( 'status' => 410 ) );
	}
	if ( 'GET' === $request->get_method() ) { // Opened in a browser: a small form.
		header( 'Content-Type: text/html; charset=utf-8' );
		echo '<!doctype html><meta name="viewport" content="width=device-width"><title>Product photo</title><form method="post" enctype="multipart/form-data"><p>' . esc_html( get_the_title( $item[1] ) ) . '</p><input type="file" name="photo" accept="image/*" required> <button>Upload</button></form>';
		exit;
	}
	wp_set_current_user( $item[0] );
	if ( ! current_user_can( 'upload_files' ) || ! current_user_can( 'edit_post', $item[1] ) ) {
		return new WP_Error( 'forbidden', 'This account may not add photos.', array( 'status' => 403 ) );
	}
	require_once ABSPATH . 'wp-admin/includes/file.php';
	require_once ABSPATH . 'wp-admin/includes/media.php';
	require_once ABSPATH . 'wp-admin/includes/image.php';
	$types = array( 'jpg|jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'avif' => 'image/avif' );
	$photo = media_handle_upload( 'photo', $item[1], array(), array( 'test_form' => false, 'mimes' => $types ) );
	if ( is_wp_error( $photo ) ) {
		return new WP_Error( 'upload', $photo->get_error_message(), array( 'status' => 400 ) );
	}
	delete_transient( $key );
	set_post_thumbnail( $item[1], $photo );
	return array( 'photo' => $photo, 'product' => $item[1], 'link' => get_permalink( $item[1] ) );
}
```

Test it as the client: the tool is in the list, the product appears with its price, the photo address works once and then answers `410`, and creating a page is still refused.

## The same account in Claude, Codex or ChatGPT

A limited account can also use the site's AI connection: the app signs in as that account and gets exactly its rights. Create a personal link for it under **GreenShift → AI Connect → Connections → Personal links**.

- The tools need `edit_post` on the page, so a listed page works and other pages are refused.
- The snippet grants `unfiltered_html` only on the REST routes that save a page. A connected app therefore changes text, links and images, but no CSS or scripts, when it saves on its own. With the page open in the editor the account's own Save goes through those routes.
- The Stylebook (variables, colors, global classes, element styles) needs an administrator.

## When the connection is a limited account

If you were given a limited account's password (the prompt says so), requests outside its grants return `403`. That is the limit working: tell the user what you could not do instead of looking for a way around it. `GET /wp/v2/users/me?context=edit` will not list `unfiltered_html` even when saving the allowed pages keeps CSS/JS. To check, save and read back the raw content.
