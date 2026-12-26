#!/usr/bin/env node

// Greenshift WordPress Blocks to HTML/CSS/JS Converter (Reverse of convert.js)
// Zero-dependency. Reads block markup from file path (arg) or stdin.
// Usage:
//   node deconvert.js input.txt
//   node deconvert.js input.txt -o output.html
//   cat blocks.txt | node deconvert.js

'use strict';

// ─── Unicode Unescape ───────────────────────────────────────────────────────

function wpJsonDecode(str) {
  return str
    .replace(/\\u002d/g, '-')
    .replace(/\\u003c/g, '<')
    .replace(/\\u003e/g, '>')
    .replace(/\\u0026/g, '&')
    .replace(/\\u0022/g, '"');
}

// JSON.parse reads \uXXXX by itself. Decoding first turned \u0022 (a quote
// inside a value, as WordPress saves it) into a bare quote, which broke the
// JSON and lost every attribute of the block.
function parseAttributes(json) {
  try { return JSON.parse(json); } catch { /* not valid as it is */ }
  try { return JSON.parse(wpJsonDecode(json)); } catch { return {}; }
}

// ─── Block Comment Parser ───────────────────────────────────────────────────

function parseBlocks(input) {
  const blocks = [];
  let pos = 0;
  const len = input.length;

  while (pos < len) {
    const openStart = input.indexOf('<!-- wp:', pos);
    if (openStart === -1) break;

    const openEnd = input.indexOf('-->', openStart);
    if (openEnd === -1) break;

    const commentContent = input.slice(openStart + 5, openEnd).trim();

    if (commentContent.endsWith('/')) {
      const spaceIdx = commentContent.indexOf(' ');
      const slashIdx = commentContent.lastIndexOf('/');
      let blockName, attrs;
      if (spaceIdx !== -1 && spaceIdx < slashIdx) {
        blockName = commentContent.substring(3, spaceIdx);
        const jsonStr = commentContent.substring(spaceIdx + 1, slashIdx).trim();
        attrs = parseAttributes(jsonStr);
      } else {
        blockName = commentContent.substring(3, slashIdx).trim();
        attrs = {};
      }
      blocks.push({ name: blockName, attributes: attrs, innerBlocks: [], innerHTML: '', selfClosing: true });
      pos = openEnd + 3;
      continue;
    }

    const spaceIdx = commentContent.indexOf(' ');
    let blockName, attrs;
    if (spaceIdx !== -1) {
      blockName = commentContent.substring(3, spaceIdx);
      const jsonStr = commentContent.substring(spaceIdx + 1);
      attrs = parseAttributes(jsonStr);
    } else {
      blockName = commentContent.substring(3);
      attrs = {};
    }

    const closeTag = `<!-- /wp:${blockName} -->`;
    pos = openEnd + 3;

    const closeIdx = findMatchingClose(input, pos, blockName);
    if (closeIdx === -1) break;

    const innerContent = input.slice(pos, closeIdx);
    const innerBlocks = parseBlocks(innerContent);

    let innerHTML = innerContent;
    if (innerBlocks.length > 0) {
      innerHTML = stripInnerBlockMarkup(innerContent, blockName);
    }

    blocks.push({
      name: blockName,
      attributes: attrs,
      innerBlocks,
      innerHTML: innerHTML.trim(),
    });

    pos = closeIdx + closeTag.length;
  }

  return blocks;
}

function findMatchingClose(input, startPos, blockName) {
  const openTag = `<!-- wp:${blockName}`;
  const closeTag = `<!-- /wp:${blockName} -->`;
  let depth = 1;
  let pos = startPos;

  while (depth > 0 && pos < input.length) {
    const nextOpen = input.indexOf(openTag, pos);
    const nextClose = input.indexOf(closeTag, pos);

    if (nextClose === -1) return -1;

    if (nextOpen !== -1 && nextOpen < nextClose) {
      const afterOpen = input.indexOf('-->', nextOpen);
      if (afterOpen === -1) return -1;
      const commentSlice = input.slice(nextOpen + 5, afterOpen).trim();
      if (commentSlice.endsWith('/')) {
        pos = afterOpen + 3;
        continue;
      }
      depth++;
      pos = afterOpen + 3;
    } else {
      depth--;
      if (depth === 0) return nextClose;
      pos = nextClose + closeTag.length;
    }
  }

  return -1;
}

function stripInnerBlockMarkup(content, parentBlockName) {
  let result = content;
  const openRegex = /<!-- wp:[^\s]+ /g;
  let m;
  while ((m = openRegex.exec(content)) !== null) {
    const blockStart = m.index;
    const commentEnd = content.indexOf('-->', blockStart);
    if (commentEnd === -1) continue;
    const commentContent = content.slice(blockStart + 5, commentEnd).trim();

    if (commentContent.endsWith('/wp')) continue;

    const innerBlockName = commentContent.substring(3, commentContent.indexOf(' '));
    const closeTag = `<!-- /wp:${innerBlockName} -->`;
    const closeIdx = findMatchingClose(content, commentEnd + 3, innerBlockName);
    if (closeIdx === -1) continue;
    const fullBlock = content.slice(blockStart, closeIdx + closeTag.length);
    result = result.replace(fullBlock, '');
  }
  return result.replace(/<!--[^>]*-->/g, '').trim();
}

// ─── CSS Collector ──────────────────────────────────────────────────────────

// In the order the editor writes the page's CSS: a Style Manager's own CSS, then class by class
function collectCss(blocks) {
  const cssChunks = [];

  for (const block of blocks) {
    const attrs = block.attributes || {};

    if (attrs.inlineCssStyles) {
      cssChunks.push(attrs.inlineCssStyles);
    } else if (hasOwnStyles(attrs)) {
      cssChunks.push(cssFromStyleAttributes(attrs.styleAttributes, `.${attrs.localId}`));
    }

    if (attrs.customCss) {
      cssChunks.push(attrs.customCss);
    }

    if (Array.isArray(attrs.dynamicGClasses)) {
      cssChunks.push(...collectDynamicClassCss(attrs.dynamicGClasses));
    }

    if (block.innerBlocks && block.innerBlocks.length > 0) {
      cssChunks.push(...collectCss(block.innerBlocks));
    }
  }

  return cssChunks;
}

// Whether a block has styles of its own that the page prints for its localId
function hasOwnStyles(attrs) {
  if (!attrs.localId || !attrs.styleAttributes || !Object.keys(attrs.styleAttributes).length) return false;
  if (attrs.tag !== 'svg') return true;
  // An icon's size comes from the width and height of its own markup
  const raw = getSvgMarkup(attrs);
  return !Object.entries(attrs.styleAttributes).every(([key, value]) => {
    const size = (key === 'width' || key === 'height') && new RegExp(`^<svg\\b[^>]*\\s${key}=["']?([^"'\\s>]+)`, 'i').exec(raw);
    return size && [size[1], `${size[1]}px`].includes(String([].concat(value)[0]));
  });
}

function collectDynamicClassCss(dynamicGClasses) {
  const cssChunks = [];

  for (const dynamicClass of dynamicGClasses) {
    if (dynamicClass.type && dynamicClass.type !== 'local') continue;
    const baseSelector = `.${dynamicClass.value}`;
    const selectors = Array.isArray(dynamicClass.selectors) ? dynamicClass.selectors : [];
    const own = splitCssStatements(getStyleCss(dynamicClass, baseSelector));

    // Older versions of convert.js put a media query for ".card .title" before the plain rule of ".card .title"
    const isLate = part => /^@media\b/i.test(part.prelude) && part.body !== null &&
      splitCssStatements(part.body).some(rule => selectors.some(item => item.value && rule.prelude === baseSelector + item.value));
    cssChunks.push(...own.filter(part => !isLate(part)).map(statementText));

    for (const selector of selectors) {
      cssChunks.push(getStyleCss(selector, baseSelector + selector.value, baseSelector));
    }
    cssChunks.push(...own.filter(isLate).map(statementText));
  }

  return cssChunks.filter(Boolean);
}

/**
 * CSS of a class or of one of its selectors. `css` is what the site prints. The custom CSS is a part of it, so it is
 * added only when it is missing there.
 */
function getStyleCss(item, selector, baseSelector) {
  const styles = (item.attributes && item.attributes.styleAttributes) || {};
  if (!item.css) return cssFromStyleAttributes(styles, selector, baseSelector);
  const custom = resolveCurrentSelector(styles.customCSS_Extra, selector, baseSelector);
  const plain = css => css.replace(/\s+/g, '').replace(/;}/g, '}');
  const printed = plain(item.css);
  const missing = splitCssStatements(custom).filter(part => {
    if (part.body === null) return true;
    if (printed.includes(plain(statementText(part)))) return false;
    // The same declarations inside a longer rule of the same selector
    const declarations = splitCssStatements(part.body);
    const isPart = declarations.every(line => line.body === null && printed.includes(plain(line.prelude)));
    return !(isPart && printed.includes(`${plain(part.prelude)}{`));
  });
  return item.css + missing.map(statementText).join('');
}

// {CURRENT} is the class, or the class with its selector. Older versions of convert.js wrote that selector after it.
function resolveCurrentSelector(cssText, selector, baseSelector) {
  const text = String(cssText || '');
  const value = baseSelector ? selector.slice(baseSelector.length) : '';
  const isOld = value && text.includes(`{CURRENT}${value}`);
  return text.replace(/\{CURRENT\}/g, () => (isOld ? baseSelector : selector));
}

const BREAKPOINTS = ['', '@media (max-width: 991.98px)', '@media (max-width: 767.98px)', '@media (max-width: 575.98px)'];

// A shorter version of the editor's own generator: values per screen size, states, link styles and custom CSS
function cssFromStyleAttributes(styles, selector, baseSelector) {
  const groups = new Map();
  let extra = '';

  for (const [key, value] of Object.entries(styles || {})) {
    if (key.endsWith('_Extra')) {
      if (key === 'customCSS_Extra') extra += resolveCurrentSelector(value, selector, baseSelector);
      if (key === 'animation_keyframes_Extra' && Array.isArray(value)) {
        value.forEach(item => { extra += `@keyframes ${item.name}{${[].concat(item.code)[0] || ''}}`; });
      }
      continue;
    }
    const [name, ...flags] = key.split('_');
    if (/Extra/.test(key) || value == null) continue;
    const link = flags.includes('A') ? ' a' : '';
    const states = flags.includes('hover') ? [':hover'] : flags.includes('focus') ? [':focus', ':active'] : flags.includes('active') ? [':active'] : [''];
    const target = states.map(state => `${selector}${state}${link}`).join(',');
    if (!groups.has(target)) groups.set(target, ['', '', '', '']);
    const property = name.replace(/([A-Z])/g, '-$1').toLowerCase();
    [].concat(value).slice(0, 4).forEach((size, index) => {
      if (size === null || size === undefined || size === '') return;
      groups.get(target)[index] += property === 'line-clamp'
        ? `display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden;text-overflow:ellipsis;-webkit-line-clamp:${size};`
        : `${property === 'text-stroke' ? '-webkit-text-stroke' : property}:${size};`;
    });
  }

  let css = '';
  for (const [target, sizes] of groups) {
    sizes.forEach((declarations, index) => {
      if (!declarations) return;
      const rule = `${target}{${declarations}}`;
      css += index ? `${BREAKPOINTS[index]}{${rule}}` : rule;
    });
  }
  return css + extra;
}

function collectHeadHtml(blocks) {
  const htmlChunks = [];

  for (const block of blocks) {
    const attrs = block.attributes || {};

    if (block.name === 'html' && attrs.metadata && attrs.metadata.name === 'Links Import' && block.innerHTML) {
      htmlChunks.push(block.innerHTML.trim());
    }

    if (block.innerBlocks && block.innerBlocks.length > 0) {
      htmlChunks.push(...collectHeadHtml(block.innerBlocks));
    }
  }

  return htmlChunks;
}

// ─── JS Collector ───────────────────────────────────────────────────────────

// Scripts in a Custom HTML block stay in that block's HTML
function collectJs(blocks) {
  const jsChunks = [];

  for (const block of blocks) {
    const attrs = block.attributes || {};

    if (attrs.customJs && attrs.customJsEnabled) {
      jsChunks.push(attrs.customJs);
    }

    if (block.innerBlocks && block.innerBlocks.length > 0) {
      jsChunks.push(...collectJs(block.innerBlocks));
    }
  }

  return jsChunks;
}

// ─── Block to HTML Conversion ───────────────────────────────────────────────

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

// An empty element can have classes of its own too, so those alone do not make a Style Manager
function isStyleManagerBlock(block) {
  const attrs = block.attributes || {};
  return attrs.isVariation === 'stylemanager' || Boolean(attrs.type === 'no' && attrs.customCss);
}

function blockToHtml(block, indent) {
  indent = indent || '';
  const attrs = block.attributes || {};
  const blockName = block.name || '';

  if (block.selfClosing) return '';
  if (isStyleManagerBlock(block)) return '';

  if (blockName === 'template-part') return '';

  if (!blockName.startsWith('greenshift-blocks/')) {
    if (blockName === 'html') {
      if (attrs.metadata && attrs.metadata.name === 'Links Import') return '';
      return block.innerHTML ? `${indent}${block.innerHTML}` : '';
    }
    if (blockName.startsWith('core/')) return '';
    const childHtml = (block.innerBlocks || [])
      .map(b => blockToHtml(b, indent))
      .filter(Boolean)
      .join('\n');
    return childHtml;
  }

  const subBlock = blockName.replace('greenshift-blocks/', '');

  if (subBlock === 'swiper') {
    return swiperBlockToHtml(block, indent);
  }
  if (subBlock === 'swipe') {
    return swipeBlockToHtml(block, indent);
  }

  const tag = attrs.tag || 'div';
  const type = attrs.type || 'inner';

  if (tag === 'svg') {
    return svgBlockToHtml(block, indent);
  }

  // convert.js wraps a line break and a divider in a <span>
  const textContent = attrs.textContent || '';
  if (tag === 'span' && type === 'html' && !attrs.className && !attrs.anchor && /^<(?:br|hr)\b[^>]*>$/i.test(textContent.trim())) {
    return `${indent}${textContent.trim()}`;
  }

  const htmlAttrs = buildHtmlAttributes(tag, attrs);
  const childIndent = indent + '  ';

  if (type === 'unicorn') {
    return `${indent}<div${htmlAttrs}></div>`;
  }

  if (VOID_TAGS.has(tag)) {
    if (tag === 'img') return `${indent}<img${htmlAttrs} />`;
    if (tag === 'input') return `${indent}<input${htmlAttrs} />`;
    return `${indent}<${tag}${htmlAttrs} />`;
  }

  if (tag === 'video' || tag === 'audio') {
    return mediaBlockToHtml(block, indent);
  }

  // The block keeps the contents of these fields in its settings
  const fields = attrs.formAttributes || {};
  if (tag === 'select') {
    const options = (fields.options || []).map(option => `<option value="${escAttr(option.value)}">${escText(option.label)}</option>`);
    return `${indent}<select${htmlAttrs}>${options.join('')}</select>`;
  }
  if (tag === 'label' && type !== 'inner') {
    return `${indent}<label${htmlAttrs}>${escText(fields.value || '')}</label>`;
  }

  const innerBlocks = block.innerBlocks || [];

  if (type === 'no' && !textContent && innerBlocks.length === 0) {
    return `${indent}<${tag}${htmlAttrs}></${tag}>`;
  }

  // textContent is HTML already: "&lt;b&gt;" in it is a text about a tag, not a tag
  if (type === 'html' || (textContent && innerBlocks.length === 0)) {
    return `${indent}<${tag}${htmlAttrs}>${textContent}</${tag}>`;
  }

  if (innerBlocks.length > 0) {
    const childrenHtml = innerBlocks
      .map(b => blockToHtml(b, childIndent))
      .filter(Boolean)
      .join('\n');
    return `${indent}<${tag}${htmlAttrs}>\n${childrenHtml}\n${indent}</${tag}>`;
  }

  return `${indent}<${tag}${htmlAttrs}></${tag}>`;
}

function getSvgMarkup(attrs) {
  const icon = (attrs.icon && attrs.icon.icon) || {};
  return icon.svgRaw || icon.svg || '';
}

function svgBlockToHtml(block, indent) {
  const attrs = block.attributes || {};
  const svg = getSvgMarkup(attrs) || extractSvgFromHtml(block.innerHTML || '');
  if (!svg) return `${indent}<svg${buildHtmlAttributes('svg', attrs)}></svg>`;
  // Its own styles are printed for this class
  return `${indent}${hasOwnStyles(attrs) ? addSvgClass(svg, attrs.localId) : svg}`;
}

function addSvgClass(svg, className) {
  const tag = /^\s*<svg\b(?:"[^"]*"|'[^']*'|[^>"'])*>/i.exec(svg);
  if (!tag || tag[0].includes(className)) return svg;
  const withClass = /\sclass="/i.test(tag[0])
    ? tag[0].replace(/(\sclass="[^"]*)"/i, `$1 ${className}"`)
    : tag[0].replace(/<svg\b/i, `<svg class="${className}"`);
  return withClass + svg.slice(tag[0].length);
}

function extractSvgFromHtml(html) {
  const svgStart = html.indexOf('<svg');
  if (svgStart === -1) return null;
  const svgEnd = html.lastIndexOf('</svg>');
  if (svgEnd === -1) return null;
  return html.slice(svgStart, svgEnd + 6);
}

// The file goes on the tag itself. In the block it is a <source>, which save() writes from the settings.
function mediaBlockToHtml(block, indent) {
  const attrs = block.attributes || {};
  const { tag, src } = attrs;
  return `${indent}<${tag}${buildHtmlAttributes(tag, attrs)}${src ? ` src="${escAttr(src)}"` : ''}></${tag}>`;
}

function swiperBlockToHtml(block, indent) {
  const attrs = block.attributes || {};
  const childIndent = indent + '  ';
  const wrapperIndent = childIndent + '  ';

  const swiperClasses = ['swiper'];
  const wrapperClasses = ['swiper-wrapper'];

  const slides = (block.innerBlocks || [])
    .map(b => blockToHtml(b, wrapperIndent + '  '))
    .filter(Boolean)
    .join('\n');

  const containerId = attrs.id ? `gspb_slider-id-${attrs.id}` : '';
  const containerClasses = ['wp-block-greenshift-blocks-swiper', 'gs-swiper'];
  if (containerId) containerClasses.push(containerId);

  let dataAttrs = '';
  if (attrs.slidesPerView) {
    const spv = Array.isArray(attrs.slidesPerView) ? attrs.slidesPerView[0] : attrs.slidesPerView;
    dataAttrs += ` data-slidesperview="${spv || 1}"`;
  }
  if (attrs.speed) dataAttrs += ` data-speed="${attrs.speed}"`;
  if (attrs.autoplay) dataAttrs += ` data-autoplay="true"`;

  return `${indent}<div class="${containerClasses.join(' ')}" style="position:relative"${dataAttrs}>
${childIndent}<div class="swiper">
${wrapperIndent}<div class="swiper-wrapper">
${slides}
${wrapperIndent}</div>
${childIndent}</div>
${childIndent}<div class="swiper-pagination"></div>
${childIndent}<div class="swiper-button-prev"></div>
${childIndent}<div class="swiper-button-next"></div>
${indent}</div>`;
}

function swipeBlockToHtml(block, indent) {
  const attrs = block.attributes || {};
  const childIndent = indent + '  ';
  const innerClasses = ['wp-block-greenshift-blocks-swipe', 'swiper-slide-inner'];
  if (attrs.id) innerClasses.push(`gspb_sliderinner-id-${attrs.id}`);

  const childrenHtml = (block.innerBlocks || [])
    .map(b => blockToHtml(b, childIndent + '  '))
    .filter(Boolean)
    .join('\n');

  return `${indent}<div class="swiper-slide">
${childIndent}<div class="${innerClasses.join(' ')}">
${childrenHtml}
${childIndent}</div>
${indent}</div>`;
}

// ─── HTML Attribute Builder ─────────────────────────────────────────────────

// The conditions under which the block's save() adds localId to its classes
function usesLocalId(attrs) {
  const { animation, isVariation } = attrs;
  return Boolean(
    attrs.inlineCssStyles || attrs.staticLocalId || hasOwnStyles(attrs) || attrs.localStyles || attrs.enableScrollButtons ||
    (animation && Object.keys(animation).length) || ['marquee', 'splittext', 'counter'].includes(isVariation) ||
    attrs.splitText || attrs.customCursor || attrs.cursorEffect || attrs.enableTooltip || attrs.shapeDivider ||
    (attrs.customJs && attrs.localId && attrs.customJs.includes(attrs.localId))
  );
}

const FIELD_ATTRIBUTES = {
  input: ['type','name','min','max','step','placeholder','value','required','disabled','readonly','checked','autocomplete'],
  textarea: ['name','rows','cols','placeholder','required','readonly','autocomplete'],
  select: ['name'],
  button: ['type','name','value','disabled'],
  label: ['for']
};

function buildHtmlAttributes(tag, attrs) {
  // A name can be set twice, by a setting of the block and by a custom attribute. The custom one wins, as on the site.
  const html = new Map();
  const set = (name, value) => { if (value || value === 0) html.set(name, value); };

  const classes = (attrs.className || '').split(/\s+/).filter(Boolean);
  if (attrs.align === 'full' && !classes.includes('alignfull')) classes.push('alignfull');
  if (attrs.localId && !classes.includes(attrs.localId) && usesLocalId(attrs)) classes.push(attrs.localId);
  set('class', classes.join(' '));
  set('id', attrs.anchor);

  if (attrs.isVariation === 'contentwrapper') set('data-type', 'section-component');
  if (attrs.isVariation === 'nocolumncontent') set('data-type', 'content-area-component');

  if (tag === 'a') {
    set('href', attrs.href);
    if (attrs.linkNewWindow) set('target', '_blank');
    set('rel', [attrs.linkNewWindow && 'noopener', attrs.linkNoFollow && 'nofollow', attrs.linkSponsored && 'sponsored'].filter(Boolean).join(' '));
    set('title', attrs.title);
  }

  if (tag === 'img') {
    set('src', attrs.src);
    if (attrs.alt != null) html.set('alt', attrs.alt);
    set('width', attrs.originalWidth);
    set('height', attrs.originalHeight);
    set('loading', attrs.disablelazy ? 'eager' : 'lazy');
    if (attrs.fetchpriority) set('fetchpriority', 'high');
  }

  if (tag === 'video' || tag === 'audio') {
    set('poster', attrs.poster);
    for (const name of ['loop', 'autoplay', 'muted', 'controls', 'playsinline']) {
      if (attrs[name]) set(name, true);
    }
    if (attrs.lazyLoadVideo) set('data-video-lazy', 'true');
  }

  if (tag === 'iframe') set('src', toYoutubeEmbed(attrs.src));

  const fields = attrs.formAttributes || {};
  if (tag === 'form') {
    set('method', fields.method || 'get');
    set('action', fields.action);
  }
  for (const name of FIELD_ATTRIBUTES[tag] || []) set(name, fields[name]);

  if (tag === 'td' || tag === 'th') {
    set('colspan', attrs.colSpan);
    set('rowspan', attrs.rowSpan);
  }

  if (Array.isArray(attrs.dynamicAttributes)) {
    for (const { name, value } of attrs.dynamicAttributes) html.set(name, value === undefined || value === null ? '' : value);
  }

  if (tag === 'div' && attrs.type === 'unicorn') {
    set('data-canvas-id', attrs.id);
    if (attrs.smartLazyLoad) set('data-canvas-smart-lazy-load', 'true');
    set('data-canvas-type', 'unicorn');
    set('data-canvas-project-id', attrs.href);
    set('id', attrs.id);
  }

  const { animation } = attrs;
  if (animation && !Array.isArray(animation) && animation.type && animation.type !== 'none') {
    set('data-aos', animation.type);
    set('data-aos-easing', animation.easing);
    set('data-aos-duration', animation.duration);
  }

  return [...html].map(([name, value]) => formatHtmlAttribute(name, value)).join('');
}

function formatHtmlAttribute(name, value) {
  if (value === true || value === '') return name === 'alt' ? ' alt=""' : ` ${name}`;
  return ` ${name}="${escAttr(value)}"`;
}

// ─── CSS Statements ─────────────────────────────────────────────────────────

// The statements of a style sheet or of a rule's body: { prelude, body }, and body null for one without a block
function splitCssStatements(css) {
  const statements = [];
  let start = 0;
  let quote = '';
  let parens = 0;
  let depth = 0;
  let open = 0;

  for (let i = 0; i < css.length; i++) {
    const char = css[i];
    if (char === '\\') { i++; continue; }
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '(') {
      parens++;
    } else if (char === ')') {
      parens = Math.max(0, parens - 1);
    } else if (parens > 0) {
      // inside brackets
    } else if (char === '{') {
      if (depth++ === 0) open = i;
    } else if (char === '}') {
      if (depth > 0 && --depth === 0) {
        statements.push({ prelude: css.slice(start, open).trim(), body: css.slice(open + 1, i).trim() });
      }
      if (depth === 0) start = i + 1;
    } else if (char === ';' && depth === 0) {
      const text = css.slice(start, i).trim();
      if (text) statements.push({ prelude: text, body: null });
      start = i + 1;
    }
  }

  const rest = css.slice(depth > 0 ? open + 1 : start).trim();
  if (depth > 0) statements.push({ prelude: css.slice(start, open).trim(), body: rest });
  else if (rest) statements.push({ prelude: rest, body: null });
  return statements;
}

const statementText = ({ prelude, body }) => (body === null ? `${prelude};` : `${prelude}{${body}}`);

// One rule per line, @import first. Of two equal rules the later one stays, because that is the one that counts.
function cleanCss(cssText) {
  const css = cssText.replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\/\*[\s\S]*?\*\//g, part => (part[0] === '/' ? '' : part));
  const statements = splitCssStatements(css).filter(part => part.body !== '').map(statementText);
  const last = new Map(statements.map((text, index) => [text.replace(/\s+/g, ' '), index]));
  const kept = statements.filter((text, index) => last.get(text.replace(/\s+/g, ' ')) === index);
  const isImport = text => /^@import\b/i.test(text);
  return [...kept.filter(isImport), ...kept.filter(text => !isImport(text))].join('\n');
}

// ─── Utility ────────────────────────────────────────────────────────────────

// An "&" that already starts an entity stays: blocks made by older versions hold "a=1&amp;b=2"
function escText(s) {
  if (s == null) return '';
  return String(s).replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escAttr(s) {
  return escText(s).replace(/"/g, '&quot;');
}

function toYoutubeEmbed(url) {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();
  if (/^https?:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\//i.test(trimmed)) return trimmed;

  let m = trimmed.match(/^https?:\/\/youtu\.be\/([A-Za-z0-9_-]{6,})(\?[^#]*)?(#.*)?$/i);
  if (m) {
    return `https://www.youtube.com/embed/${m[1]}${m[2] || ''}`;
  }

  m = trimmed.match(/^https?:\/\/(?:www\.|m\.)?youtube\.com\/shorts\/([A-Za-z0-9_-]{6,})(\?[^#]*)?(#.*)?$/i);
  if (m) {
    return `https://www.youtube.com/embed/${m[1]}${m[2] || ''}`;
  }

  m = trimmed.match(/^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?([^#]*)(#.*)?$/i);
  if (m) {
    const params = new URLSearchParams(m[1]);
    const id = params.get('v');
    if (!id) return trimmed;
    params.delete('v');
    const rest = params.toString();
    return `https://www.youtube.com/embed/${id}${rest ? `?${rest}` : ''}`;
  }

  return trimmed;
}

// ─── Main Pipeline ──────────────────────────────────────────────────────────

function deconvert(blockMarkup) {
  const blocks = parseBlocks(blockMarkup);

  const cssChunks = collectCss(blocks);
  const headHtmlChunks = collectHeadHtml(blocks);
  const jsChunks = collectJs(blocks);

  const htmlParts = [];
  for (const block of blocks) {
    const html = blockToHtml(block, '  ');
    if (html) htmlParts.push(html);
  }

  const combinedCss = cleanCss(cssChunks.join('\n'));
  const combinedJs = jsChunks.join('\n\n');
  const bodyHtml = htmlParts.join('\n\n');

  const output = [];
  output.push('<!DOCTYPE html>');
  output.push('<html lang="en">');
  output.push('<head>');
  output.push('  <meta charset="UTF-8" />');
  output.push('  <meta name="viewport" content="width=device-width, initial-scale=1.0" />');
  output.push('  <title>Exported Page</title>');

  if (headHtmlChunks.length > 0) {
    output.push(...headHtmlChunks.join('\n').split('\n').map(line => `  ${line}`));
  }

  if (combinedCss) {
    output.push('  <style>');
    output.push(combinedCss);
    output.push('  </style>');
  }

  output.push('</head>');
  output.push('<body>');
  output.push(bodyHtml);

  if (combinedJs) {
    output.push(/^\s*import\b/m.test(combinedJs) ? '  <script type="module">' : '  <script>');
    output.push(combinedJs);
    output.push('  </script>');
  }

  output.push('</body>');
  output.push('</html>');

  return output.join('\n');
}

// ─── CLI Entry Point ────────────────────────────────────────────────────────

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);

if (args.includes('--help') || args.includes('-h')) {
  console.log(`Greenshift Blocks → HTML/CSS/JS Converter (reverse of convert.js)

Usage:
  node deconvert.js <input.txt>              Convert file, output to stdout
  node deconvert.js <input.txt> -o out.html  Convert file, write to out.html
  cat blocks.txt | node deconvert.js         Convert from stdin`);
  process.exit(0);
}

function run(input) {
  const result = deconvert(input);
  const outIdx = args.indexOf('-o');
  if (outIdx !== -1 && args[outIdx + 1]) {
    const outPath = path.resolve(args[outIdx + 1]);
    fs.writeFileSync(outPath, result, 'utf8');
    console.error(`Written to ${outPath}`);
  } else {
    process.stdout.write(result + '\n');
  }
}

if (args.length > 0 && args[0] !== '-o' && !args[0].startsWith('-')) {
  const filePath = path.resolve(args[0]);
  if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    process.exit(1);
  }
  run(fs.readFileSync(filePath, 'utf8'));
} else {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { input += chunk; });
  process.stdin.on('end', () => { run(input); });
}
