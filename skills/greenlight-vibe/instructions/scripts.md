# Custom Scripts

Add custom JavaScript to blocks using `customJs` and `customJsEnabled` parameters.

## Basic Parameters

To add custom scripts to any Greenshift block, you need two parameters:

- **`customJs`**: String containing your JavaScript code
- **`customJsEnabled`**: Boolean, set to `true` to enable the script

## Basic Structure

```json
{
  "customJs": "console.log('Hello from block');",
  "customJsEnabled": true
}
```

## Simple Example

```html
<!-- wp:greenshift-blocks/element {"textContent":"Interactive Block","customJs":"console.log('Block loaded');","customJsEnabled":true} -->
<div>Interactive Block</div>
<!-- /wp:greenshift-blocks/element -->
```

## Script Best Practices

1. **Scope your selectors** - Use the block's unique class (localId)
2. **Use ES modules** - Import statements work
3. **Check element existence** - The block can be missing on the page
4. **Avoid global namespace pollution** - Use IIFEs or modules
5. **Never depend on the script for visibility** - Scripts do **not** run in the WordPress block editor. Do not hide a block with base CSS (`opacity:0`, `visibility:hidden`, `display:none`) and then reveal it with a script — the block would stay invisible while editing. Prefer CSS animations for entrance effects. If you must animate from a hidden state with JS, set that hidden state **inside the script** (e.g. `el.style.opacity='0'`) right before animating, so the block is still visible when the script does not run.

## Libraries

Both plugins come with [Motion](https://motion.dev/docs) as ES modules. Import from them instead of a CDN:

| File | Exports |
| --- | --- |
| `{{PLUGIN_URL}}/libs/motion/motion.js` | `animate`, `scroll`, `inView`, `hover`, `press`, `stagger`, `spring` and the rest of Motion |
| `{{PLUGIN_URL}}/libs/motion/motionplus.js` | `splitText` |

There is no GSAP module in the plugins. GSAP needs the GreenShift animation addon, or a script file that the user agrees to load.

## JSON Escaping

`scripts/convert.js` escapes scripts itself. By hand, escape the code the way Gutenberg does: `\\` for a backslash, `\n` for a new line, `\u0022` for `"`, `\u003c` and `\u003e` for `<` and `>`, `\u0026` for `&`, `\u002d\u002d` for `--`. A raw `-->` inside a script ends the block comment and breaks the page.

### Multi-line Script Example

Set the hidden start state inside the script (not in CSS), then animate to visible. This way the block stays visible if the script does not run, for example in the editor.

```json
{
  "customJs": "import { animate, inView } from \u0022{{PLUGIN_URL}}/libs/motion/motion.js\u0022;\n\ndocument.querySelectorAll('.acme-card').forEach((el) =\u003e {\n  el.style.opacity = '0';\n  inView(el, () =\u003e {\n    animate(el, { opacity: 1, y: [20, 0] }, { duration: 0.6 });\n  });\n});",
  "customJsEnabled": true
}
```

## Script Variables

If script has some variables for controllers, that user can change, register them as placeholders via customJsControllers array, then you can use these controllers directly in scripts with next syntax {{VARIABLE_NAME}}

Example 

```json
{
  "customJs":"var myVar = {{VARIABLE_NAME}};\nconsole.log(myVar)",
  "customJsEnabled":true,
  "customJsControllers":[
    {"name":"VARIABLE_NAME","value":"22"}
  ]
}
```

---

## How Scripts Work on the Front End

Scripts in `customJs` do not run from the content of the page. PHP reads them from the site option `gspb_block_js`, by the `id` of the block, and the editor fills that option when an administrator saves the page. When you save a page yourself, deliver the scripts too, see [validate-scripts.md](validate-scripts.md).

- `customJsEnabled` has to be `true`.
- `{{PLUGIN_URL}}` becomes the address of the plugin.
- A script with the word `import` in it runs as a module, others as ordinary scripts.
