# GreenLight Vibe - Claude Code Plugin

Build, edit and publish WordPress pages with GreenShift/GreenLight blocks. Convert HTML to Gutenberg blocks and back, save pages and templates to a site, add charts, query loops and dynamic content.

## Installation

### Via official marketplace

Inside Claude Code, run:

```
/plugin install greenlight-vibe@claude-plugins-official
```

### Via GitHub repository

Add the repo as a marketplace source, then install:

```
/plugin marketplace add wpsoul/greenlight-vibe
/plugin install greenlight-vibe@wpsoul-greenlight-vibe
```

### Local development

Add a local directory as a marketplace source:

```
/plugin marketplace add ./greenlight-vibe
```

### As project skill (without plugin system)

Copy `skills/greenlight-vibe/` to `.claude/skills/` in your project:

```bash
cp -r skills/greenlight-vibe .claude/skills/
```

## Commands

| Command | Description |
|---------|-------------|
| `/greenlight-vibe:convert <file.html>` | Convert an HTML file to Greenshift blocks |
| `/greenlight-vibe:deconvert <file.txt>` | Convert Greenshift blocks back to HTML |

## Skill

The `greenlight-vibe` skill activates automatically when you use keywords like:
**wordpress**, **gutenberg**, **greenshift**, **greenlight**, **convert to blocks**, **chart**

### Workflow

1. **Build HTML** -- Claude writes clean vanilla HTML, CSS and JS and uses the site's CSS variables
2. **Convert** -- `scripts/convert.js` turns it into block code
3. **Save** -- paste the code into the editor, or let Claude save a page, template or pattern over the REST API or WP-CLI
4. **Edit later** -- `scripts/deconvert.js` turns the blocks back into HTML, CSS and JS

## File Structure

```
greenlight-vibe/
├── .claude-plugin/
│   ├── plugin.json                  # Plugin manifest
│   └── marketplace.json             # Lets you add this repo as a marketplace
├── commands/
│   ├── convert.md                   # /greenlight-vibe:convert
│   └── deconvert.md                 # /greenlight-vibe:deconvert
├── skills/
│   └── greenlight-vibe/
│       ├── SKILL.md                 # Main skill (auto-invoked)
│       ├── scripts/
│       │   ├── convert.js           # HTML-to-blocks converter (zero-dependency)
│       │   └── deconvert.js         # Blocks-to-HTML converter (zero-dependency)
│       └── instructions/
│           ├── core-structure.md        # Block format, JSON parameters
│           ├── attributes.md            # Links, images, forms, icons, other attributes
│           ├── variables.md             # CSS variables (fonts, spacing, shadows)
│           ├── scripts.md               # Custom JavaScript, the Motion library
│           ├── charts.md                # ApexCharts integration
│           ├── dynamic-loops.md         # Query loops
│           ├── dynamic-placeholders.md  # Dynamic values
│           ├── global-settings.md       # Variables and fonts in the plugin's settings
│           ├── validate-styles.md       # CSS of pages saved without the editor
│           ├── validate-scripts.md      # Scripts of pages saved without the editor
│           ├── ai-connect.md            # Working over the site's own connection (MCP) *
│           ├── code-snippets.md         # PHP, CSS and JS snippets *
│           ├── custom-placeholders.md   # Your own dynamic values *
│           ├── memory.md                # Site memory file *
│           └── user-access.md           # Accounts with limited rights *
└── README.md
```

\* Needs GreenShift newer than 13.2.5.

## Converter Scripts

Both scripts are plain Node.js without dependencies.

```bash
node scripts/convert.js input.html                # block code to stdout
node scripts/convert.js input.html -o output.txt  # to a file
cat input.html | node scripts/convert.js          # from stdin

# For saving to a site without the editor: JSON with the content, the page's CSS and working scripts
node scripts/convert.js input.html --export page -o page.json
node scripts/convert.js input.html --export template -o template.json

# A very complex page as one block
node scripts/convert.js input.html --single -o output.txt

# Blocks back to HTML, CSS and JS
node scripts/deconvert.js input.txt -o output.html
```

**What the converter keeps:**
- CSS as local classes with editor controls (`dynamicGClasses`, `styleAttributes`), states, media queries, `@container`, `@supports`, nested rules, keyframes, in an order that gives the same look
- JS in `customJs`, several scripts and modules together, script files as tags
- Links, images, SVG, video, audio, forms, tables and all other attributes, inline formatting inside text
- Anything it has to leave out is named on stderr

## Author

**WPsoul** - [@mr_igor_sanz](https://x.com/mr_igor_sanz)

## License

MIT
