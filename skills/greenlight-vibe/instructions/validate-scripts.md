# Scripts on the front end

The front end does not run `customJs` from the content of a page. It reads scripts from the site option `gspb_block_js`, by the `id` of the block. The editor fills that option when an administrator saves the page. Code that is saved another way needs its scripts delivered too.

| Way | When |
| --- | --- |
| Custom HTML block | Default for everything you save over REST or WP-CLI. `scripts/convert.js --export` does it |
| Site option | The user wants to keep editing the script in the block's settings |

## Custom HTML block

WordPress prints the block as it is, so the script runs without the option. Take `customJs` and `customJsEnabled` out of the original block, and add at the end of the content:

```html
<!-- wp:html {"metadata":{"name":"Scripts"}} -->
<script type="module" data-wp-block-html="js">
import { animate } from "/wp-content/plugins/greenshift-animation-and-page-builder-blocks/libs/motion/motion.js";
animate(".acme-hero__title", { opacity: [0, 1] }, { duration: 0.6 });
</script>
<!-- /wp:html -->
```

- `customJs` is JSON: parse it with a JSON parser to get the code, don't unescape it by hand.
- `type="module"` only when the code has `import` statements.
- Replace `{{PLUGIN_URL}}` with the address of the plugin: `/wp-content/plugins/greenshift-animation-and-page-builder-blocks`, or `/wp-content/plugins/gl-page-builder` for GreenLight.
- Replace the names of `customJsControllers`, such as `{{SPEED}}`, with their values.
- The account needs the right to save unfiltered HTML, otherwise WordPress removes the script.

## Site option

The block needs an `id`, `"customJsEnabled":true`, and the same script in the option under that `id`. Leave `{{PLUGIN_URL}}` in, PHP replaces it. A script with the word `import` runs as a module, others as ordinary scripts.

Over REST (administrator only). The route adds to the option; an empty string removes a script:

```bash
curl -sf -u "LOGIN:APP_PASSWORD" -H "Content-Type: application/json" \
    -d '{"js":[{"gsbp-abc1234":"console.log(\"hello\");"}]}' \
    "https://example.com/wp-json/greenshift/v1/update-custom-js"
```

With WP-CLI. `patch` changes one entry and leaves the scripts of other blocks alone; the option has to exist (`wp option get gspb_block_js`), otherwise use the REST route:

```bash
wp option patch insert gspb_block_js gsbp-abc1234 < script.js
wp option patch update gspb_block_js gsbp-abc1234 < script.js   # when the entry is there already
```

## Check

Open the page, look for errors in the console, and test what the script does. Blocks have to be visible when it does not run, see Step 1 in [SKILL.md](../SKILL.md).
