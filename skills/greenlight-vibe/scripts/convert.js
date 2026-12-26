#!/usr/bin/env node

// HTML to Greenshift WordPress Blocks Converter
// Zero-dependency. Reads HTML from file path (arg) or stdin.
// Usage:
//   node convert.js input.html
//   cat input.html | node convert.js
//   node convert.js input.html --export page -o page.json    (more in --help)
// Notes about anything that could not be kept go to stderr.

'use strict';

// ─── Tiny HTML Parser (no dependencies) ──────────────────────────────────────

const VOID_TAGS = new Set([
  'area','base','br','col','embed','hr','img','input',
  'link','meta','param','source','track','wbr'
]);

const SKIP_TAGS = new Set([
  'script','style','meta','link','head','title','base'
]);

const RAW_TEXT_TAGS = new Set(['script','style','textarea','title']);

// An opening tag ends these open elements by itself, as in a browser
const CLOSES_P = new Set(['address','article','aside','blockquote','details','div','dl','fieldset','figcaption','figure','footer','form','h1','h2','h3','h4','h5','h6','header','hr','main','menu','nav','ol','p','pre','section','table','ul']);
const IMPLIED_END = {
  li: ['li'], dt: ['dt','dd'], dd: ['dt','dd'], option: ['option'], optgroup: ['option','optgroup'],
  td: ['td','th'], th: ['td','th'], tr: ['td','th','tr'],
  thead: ['td','th','tr','tbody'], tbody: ['td','th','tr','thead','tbody'], tfoot: ['td','th','tr','thead','tbody']
};

function parseHTML(html) {
  let pos = 0;
  const len = html.length;
  const lower = html.toLowerCase();

  function remaining() { return pos < len; }

  function skipWhitespace() {
    while (remaining() && /\s/.test(html[pos])) pos++;
  }

  function readUntil(stop) {
    const start = pos;
    const idx = html.indexOf(stop, pos);
    if (idx === -1) { pos = len; return html.slice(start); }
    pos = idx;
    return html.slice(start, idx);
  }

  function readAttribute() {
    skipWhitespace();
    const nameStart = pos;
    while (remaining() && !/[\s=/>]/.test(html[pos])) pos++;
    if (pos === nameStart) return null;
    const name = html.slice(nameStart, pos).toLowerCase();
    skipWhitespace();
    if (html[pos] !== '=') return { name, value: '' };
    pos++; // skip =
    skipWhitespace();
    let value = '';
    const quote = html[pos];
    if (quote === '"' || quote === "'") {
      pos++;
      value = readUntil(quote);
      if (remaining()) pos++; // skip closing quote
    } else {
      const valueStart = pos;
      while (remaining() && !/[\s>]/.test(html[pos])) pos++;
      value = html.slice(valueStart, pos);
    }
    return { name, value };
  }

  function readTag() {
    pos++; // skip <
    // Check for comment
    if (html.startsWith('!--', pos)) {
      pos += 3;
      const content = readUntil('-->');
      pos += 3;
      return { type: 'comment', content };
    }
    // Check for doctype
    if (html[pos] === '!' || html[pos] === '?') {
      readUntil('>'); pos++;
      return { type: 'doctype' };
    }
    // Open tag
    const nameStart = pos;
    while (remaining() && !/[\s/>]/.test(html[pos])) pos++;
    const tagName = html.slice(nameStart, pos).toLowerCase();
    const attributes = {};
    while (remaining()) {
      skipWhitespace();
      if (html[pos] === '>' || (html[pos] === '/' && html[pos + 1] === '>')) break;
      const attr = readAttribute();
      if (!attr) pos++; // a stray "/" or "=" between attributes
      else if (!(attr.name in attributes)) attributes[attr.name] = attr.value;
    }
    let selfClosing = false;
    if (html[pos] === '/') { selfClosing = true; pos++; }
    if (html[pos] === '>') pos++;
    selfClosing = selfClosing || VOID_TAGS.has(tagName);
    return { type: 'open', tagName, attributes, selfClosing };
  }

  function closingTagAt(index) {
    const match = /^<\/([^\s>]*)/.exec(html.slice(index, index + 64));
    return match ? match[1].toLowerCase() : '';
  }

  // End of the <svg> that is open at pos, counting the ones nested in it
  function findSvgEnd() {
    const re = /<svg\b[^>]*?(\/)?>|<\/svg\s*>/gi;
    re.lastIndex = pos;
    let depth = 1;
    let m;
    while ((m = re.exec(html)) !== null) {
      if (m[0][1] === '/') depth--;
      else if (!m[1]) depth++;
      if (depth === 0) return { inner: m.index, outer: re.lastIndex };
    }
    return null;
  }

  function parseNodes(open) {
    const nodes = [];
    while (remaining()) {
      if (html[pos] === '<' && /[a-zA-Z/!?]/.test(html[pos + 1] || '')) {
        if (html[pos + 1] === '/') {
          // Closes this element or one around it. One that nothing opened is skipped.
          if (open.includes(closingTagAt(pos))) break;
          readUntil('>'); pos++;
          continue;
        }
        const tagStartPos = pos;
        const tag = readTag();
        if (tag.type !== 'open') continue;
        const current = open[open.length - 1];
        if ((current === 'p' && CLOSES_P.has(tag.tagName)) || (IMPLIED_END[tag.tagName] || []).includes(current)) {
          pos = tagStartPos;
          break;
        }
        const node = {
          type: 'element',
          tagName: tag.tagName,
          attributes: tag.attributes,
          children: [],
          innerHTML: '',
          outerHTML: '',
          start: tagStartPos,
          end: pos
        };
        nodes.push(node);
        const innerStart = pos;
        if (tag.selfClosing) {
          // nothing inside
        } else if (tag.tagName === 'svg') {
          const end = findSvgEnd();
          if (end) {
            node.rawInner = html.slice(pos, end.inner);
            pos = end.outer;
          }
        } else if (RAW_TEXT_TAGS.has(tag.tagName)) {
          const endIdx = lower.indexOf(`</${tag.tagName}`, pos);
          node.rawText = html.slice(pos, endIdx === -1 ? len : endIdx);
          pos = endIdx === -1 ? len : endIdx;
          readUntil('>'); pos = Math.min(len, pos + 1);
        } else {
          node.children = parseNodes([...open, tag.tagName]);
          node.innerHTML = html.slice(innerStart, pos);
          // Skip its own closing tag
          if (html[pos] === '<' && html[pos + 1] === '/' && closingTagAt(pos) === tag.tagName) {
            readUntil('>'); pos++;
          }
        }
        node.end = pos;
        node.outerHTML = html.slice(tagStartPos, pos);
      } else {
        const textStart = pos;
        do { pos++; } while (remaining() && !(html[pos] === '<' && /[a-zA-Z/!?]/.test(html[pos + 1] || '')));
        const text = html.slice(textStart, pos);
        if (text.trim()) {
          nodes.push({ type: 'text', content: text.replace(/\s+/g, ' ').trim(), start: textStart, end: pos });
        }
      }
    }
    return nodes;
  }

  return parseNodes([]);
}

// ─── CSS Parser ──────────────────────────────────────────────────────────────

const SUPPORTED_CSS_PROPS = new Set([
  'textShadow','textStroke','textDecoration','textWrap','wordBreak','letterSpacing','lineClamp','fontStyle','writingMode','textOrientation','fontVariationSettings','fontFamily','fontWeight','fontSize','lineHeight','textAlign','textTransform','textOverflow','font',
  'backgroundImage','backgroundColor','backgroundRepeat','backgroundSize','backgroundAttachment','backgroundBlendMode','backgroundClip','backgroundPosition','color','stroke','strokeWidth','fill',
  'marginTop','marginBottom','marginLeft','marginRight','paddingTop','paddingBottom','paddingLeft','paddingRight','overflow','overflowX','overflowY',
  'border','borderRadius','borderTop','borderBottom','borderLeft','borderRight','borderWidth','borderStyle','borderColor','borderTopWidth','borderTopStyle','borderTopColor','borderBottomWidth','borderBottomStyle','borderBottomColor','borderLeftWidth','borderLeftStyle','borderLeftColor','borderRightWidth','borderRightStyle','borderRightColor','borderBottomLeftRadius','borderBottomRightRadius','borderTopLeftRadius','borderTopRightRadius',
  'boxShadow',
  'width','height','minWidth','minHeight','maxWidth','maxHeight','aspectRatio','scrollbarWidth','scrollbarColor','scrollSnapType','scrollSnapAlign','objectFit','objectPosition','touchAction',
  'position','top','right','bottom','left','zIndex','anchorName','inset','positionAnchor','positionArea','positionTryFallbacks','isolation',
  'opacity','mixBlendMode','filter','visibility','cursor','pointerEvents','maskImage','clipPath','maskRepeat','maskClip','maskComposite','maskType','maskSize','maskPosition','maskOrigin','maskMode','backdropFilter','animation','animationTimeline','animationRange','scrollTimeline','viewTimeline','animationComposition','animationDelay','animationDirection','animationDuration','animationFillMode','animationIterationCount','animationName','animationPlayState','animationTimingFunction',
  'transition','transitionProperty','transitionDuration','transitionTimingFunction','transitionDelay','transform','perspective','transformOrigin','transformStyle','backfaceVisibility',
  'display','flexDirection','justifyContent','alignItems','alignContent','flexWrap','columnGap','rowGap','gridTemplateColumns','gridTemplateRows','order','flexGrow','flexShrink','flexBasis','alignSelf','gridTemplate','gridColumn','gridRow','justifySelf','gridAutoFlow','boxSizing',
  'margin','padding','background','gap','outline','outlineColor','outlineStyle','outlineWidth','outlineOffset'
]);

function toCamelCase(str) {
  return str.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

// Splits at a separator, but not inside brackets or quotes: clamp(1px, 2vw, 3px), url(data:image/svg+xml;base64,...),
// :is(.a, .b), [data-x="a,b"]
function splitOutside(value, isSeparator) {
  const parts = [];
  let current = '';
  let depth = 0;
  let quote = '';

  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (char === '\\') {
      current += char + (value[++index] || '');
      continue;
    }
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '(' || char === '[') {
      depth++;
    } else if (char === ')' || char === ']') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && isSeparator(char)) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }

  if (current.trim()) parts.push(current.trim());
  return parts;
}

const splitCssTokens = value => splitOutside(value, char => /\s/.test(char));
const splitDeclarations = declarations => splitOutside(declarations, char => char === ';');
const splitSelectorList = selector => splitOutside(selector, char => char === ',');

function parseSpacingShorthand(parts, prefix) {
  const [top, right = top, bottom = top, left = right] = parts;
  return { [`${prefix}Top`]: top, [`${prefix}Right`]: right, [`${prefix}Bottom`]: bottom, [`${prefix}Left`]: left };
}

/**
 * Declarations as styleAttributes, and as customCSS what the block has no style setting for.
 *
 * The editor writes customCSS after the settings. So a declaration that has to win over one in there goes there too:
 * "flex:1;flex-basis:0", or a rule that follows a media query for the same property (`customProperties`).
 */
function parseDeclarations(declarations, customProperties = []) {
  const styleAttributes = {};
  const unsupportedProps = [];
  const properties = [];
  const isLate = property => customProperties.some(name => sameProperty(name, property)) ||
    unsupportedProps.some(item => sameProperty(item.property, property));

  // A later declaration also has to come later in the object: the editor writes the CSS in this order
  const set = (key, value) => {
    delete styleAttributes[key];
    styleAttributes[key] = [value];
  };

  splitDeclarations(declarations).forEach(prop => {
    const colonIndex = prop.indexOf(':');
    if (colonIndex === -1) return;
    const name = prop.substring(0, colonIndex).trim();
    const property = name.startsWith('--') ? name : name.toLowerCase();
    const value = prop.substring(colonIndex + 1).trim();
    if (!property || !value) return;
    properties.push(property);
    const camel = toCamelCase(property);

    if (isLate(property)) unsupportedProps.push({ property, value });
    else if (camel === 'padding' || camel === 'margin' || camel === 'gap') {
      const important = /\s*!\s*important$/i.test(value) ? ' !important' : '';
      const parts = splitCssTokens(value.replace(/\s*!\s*important$/i, ''));
      const sides = camel === 'gap'
        ? { rowGap: parts[0], columnGap: parts[1] || parts[0] }
        : parseSpacingShorthand(parts, camel);
      for (const [side, size] of Object.entries(sides)) set(side, `${size}${important}`);
    } else if (SUPPORTED_CSS_PROPS.has(camel)) set(camel, value);
    else unsupportedProps.push({ property, value });
  });

  let customCSS = '';
  if (unsupportedProps.length > 0) {
    const decl = unsupportedProps.map(p => `${p.property}:${p.value}`).join(';');
    customCSS = `{CURRENT}{${decl}}`;
  }
  return { styleAttributes, customCSS, properties, custom: unsupportedProps.map(item => item.property) };
}

function stripCssComments(css) {
  return css
    .replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\/\*[\s\S]*?\*\//g, part => (part[0] === '/' ? '' : part))
    .replace(/<!--|-->/g, '');
}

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

// A rule's body as its plain declarations and the rules nested in it
function splitRuleBody(body) {
  const declarations = [];
  const nested = [];
  splitCssStatements(body).forEach(part => {
    if (part.body !== null) nested.push(`${part.prelude}{${part.body}}`);
    else if (part.prelude.startsWith('@')) nested.push(`${part.prelude};`);
    else declarations.push(part.prelude);
  });
  return { declarations: declarations.join(';'), nested: nested.join('') };
}

// First class of a selector that stands on its own, not inside :not(...) or [href=".pdf"]
function findSelectorClass(selector) {
  const re = /\\[\s\S]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[()[\]]|\.(-?[a-zA-Z_\u0080-\uffff][\w\u0080-\uffff-]*|--[\w\u0080-\uffff-]+)/g;
  let depth = 0;
  let m;
  while ((m = re.exec(selector)) !== null) {
    if (m[0] === '(' || m[0] === '[') depth++;
    else if (m[0] === ')' || m[0] === ']') depth--;
    else if (m[1] && depth === 0) {
      return { name: m[1], before: selector.slice(0, m.index), after: selector.slice(re.lastIndex) };
    }
  }
  return null;
}

// Rules inside these are split up as well, and each one is kept with its class
const CONDITIONAL_AT_RULE = /^@(media|supports|container|starting-style)\b/i;

// Selector for every element, such as * or *::before. Its styles would reach the whole site.
const UNIVERSAL_SELECTOR = /^\*(?:$|::?[a-z-]+$)/i;

/**
 * CSS as Style Manager data: { classes, allClasses, nonClassCss }.
 *
 * The editor and the site print nonClassCss first, then class by class its css and the css of its selectors. That is
 * not the order of the source, so a rule that has to win over an earlier one of the same weight can come out before it.
 * With `elements` (the page's elements, see collectElements) such a rule is kept behind the one it overrides.
 */
function parseCss(cssText, elements) {
  const result = {
    classes: {},
    allClasses: new Set(),
    nonClassCss: ''
  };
  const imports = [];
  const places = [{ css: '', rules: [] }]; // what is printed, in order: nonClassCss, then each class and its selectors
  const wrap = (conditions, css) => conditions.reduceRight((inner, condition) => `${condition}{${inner}}`, css);

  const classPlace = name => {
    if (!result.classes[name]) {
      const classData = { baseStyles: {}, baseCSS: '', selectors: [], mediaCSS: '', customCSS_Extra: '' };
      result.classes[name] = classData;
      result.allClasses.add(name);
      places.push({ name, classData, rules: [] });
    }
    return places.find(place => place.name === name && !place.selector);
  };

  const selectorPlace = (name, value) => {
    const owner = classPlace(name);
    let place = places.find(item => item.name === name && item.selector && item.selector.value === value);
    if (!place) {
      const selector = { value, attributes: { styleAttributes: {} }, css: '' };
      owner.classData.selectors.push(selector);
      place = { name, classData: owner.classData, selector, rules: [] };
      let index = places.indexOf(owner) + 1;
      while (places[index] && places[index].name === name) index++;
      places.splice(index, 0, place);
    }
    return place;
  };

  const addExtra = (place, css) => {
    if (!css) return;
    if (place.selector) {
      const target = place.selector.attributes.styleAttributes;
      target.customCSS_Extra = (target.customCSS_Extra || '') + css;
    } else if (place.classData) {
      place.classData.customCSS_Extra += css;
    }
  };

  const addCss = (place, css) => {
    if (place.selector) place.selector.css += css;
    else if (place.classData) place.classData.baseCSS += css;
    else result.nonClassCss += css;
  };

  const addStyles = (target, styles, suffix) => {
    for (const [key, value] of Object.entries(styles)) {
      const name = `${key}${suffix}`;
      const extra = target.customCSS_Extra;
      delete target[name];
      delete target.customCSS_Extra;
      target[name] = value;
      if (extra) target.customCSS_Extra = extra;
    }
  };

  const addRule = (selector, body, conditions) => {
    if (UNIVERSAL_SELECTOR.test(selector)) {
      note(`Skipped "${selector}{...}": it would restyle the whole site. Use a class of your parent block, for example ".acme-page ${selector}".`);
      return;
    }
    const { declarations, nested } = splitRuleBody(body);
    if (!declarations && !nested) return;
    const { properties } = parseDeclarations(declarations);
    const inside = declarations && nested ? `${declarations};${nested}` : declarations || nested;
    const css = wrap(conditions, `${selector}{${inside}}`);

    const target = findSelectorClass(selector);
    const { name, before, after } = target || {};
    const isOwn = target && !before.trim();
    const state = isOwn && /^:(hover|focus|active)$/.exec(after);
    let place;
    if (!target) place = places[0];
    else if (isOwn && after && !state) place = selectorPlace(name, after);
    else place = classPlace(name);

    const rule = elements && { selector, properties, weight: specificity(selector) };
    const later = rule && lastOverridden(places, place, rule, elements);
    if (later) {
      addCss(later, css);
      addExtra(later, css);
      later.rules.push(rule);
      return;
    }

    addCss(place, css);
    if (rule) place.rules.push(rule);
    if (!target) return;

    // {CURRENT} is what the css of this place starts with: the class, or the class with its selector
    let current = '{CURRENT}';
    if (!isOwn) current = /[\s>+~]$/.test(before) ? `${before}{CURRENT}${after}` : selector;
    else if (state) current = `{CURRENT}${after}`;

    // Properties in the custom CSS of this place, per state
    const custom = place.custom || (place.custom = {});
    const inState = custom[state ? after : ''] || (custom[state ? after : ''] = []);
    if (conditions.length || !isOwn) {
      addExtra(place, wrap(conditions, `${current}{${inside}}`));
      if (isOwn) inState.push(...properties);
      return;
    }
    const { styleAttributes, customCSS, custom: added } = parseDeclarations(declarations, inState);
    inState.push(...added);
    addStyles(place.selector ? place.selector.attributes.styleAttributes : place.classData.baseStyles, styleAttributes, state ? `_${state[1]}` : '');
    addExtra(place, customCSS.replace('{CURRENT}', () => current));
    if (nested) addExtra(place, `${current}{${nested}}`);
  };

  const walk = (css, conditions) => {
    splitCssStatements(css).forEach(({ prelude, body }) => {
      if (body === null) {
        if (/^@import\b/i.test(prelude)) imports.push(`${prelude};\n`);
        else if (prelude.startsWith('@') && !/^@charset\b/i.test(prelude)) result.nonClassCss += wrap(conditions, `${prelude};`);
      } else if (CONDITIONAL_AT_RULE.test(prelude)) {
        walk(body, [...conditions, prelude]);
      } else if (prelude.startsWith('@')) {
        result.nonClassCss += wrap(conditions, `${prelude}{${body}}`);
      } else {
        splitSelectorList(prelude).forEach(selector => addRule(selector.replace(/\s+/g, ' '), body, conditions));
      }
    });
  };
  walk(stripCssComments(cssText), []);

  result.nonClassCss = imports.join('') + result.nonClassCss;
  return result;
}

// ─── CSS Order ───────────────────────────────────────────────────────────────

// Specificity as one number: ids, then classes, attributes and pseudo-classes, then tags and pseudo-elements
function specificity(selector) {
  const re = /\\[\s\S]|\[(?:"[^"]*"|'[^']*'|[^\]])*\]|#[\w-]+|\.[\w\u0080-\uffff-]+|::?[a-zA-Z-]+(\()?|[a-zA-Z][\w-]*/g;
  let total = 0;
  let m;
  while ((m = re.exec(selector)) !== null) {
    const token = m[0];
    if (token[0] === '#') total += 10000;
    else if (token[0] === '.' || token[0] === '[') total += 100;
    else if (token.startsWith('::') || /^:(before|after|first-line|first-letter)$/.test(token)) total += 1;
    else if (token[0] !== ':') total += token[0] === '\\' ? 0 : 1;
    if (token[0] === ':' && m[1]) {
      const start = re.lastIndex;
      let depth = 1;
      let end = start;
      while (end < selector.length && depth > 0) {
        if (selector[end] === '(') depth++;
        if (selector[end] === ')') depth--;
        end++;
      }
      re.lastIndex = end;
      if (/^:(is|not|has)\($/.test(token)) {
        total += Math.max(0, ...splitSelectorList(selector.slice(start, end - 1)).map(specificity));
      } else if (token !== ':where(' && !token.startsWith('::')) total += 100;
    } else if (token[0] === ':' && !token.startsWith('::') && !/^:(before|after|first-line|first-letter)$/.test(token)) {
      total += 100;
    }
  }
  return total;
}

// What the last part of a selector asks of an element
function selectorSubject(selector) {
  const last = splitOutside(selector, char => /[\s>+~]/.test(char)).pop() || '';
  const plain = last.replace(/\((?:[^()]|\([^()]*\))*\)|\[[^\]]*\]/g, '');
  return {
    tag: (/^[a-zA-Z][\w-]*/.exec(plain) || [''])[0].toLowerCase(),
    classes: (plain.match(/\.[\w\u0080-\uffff-]+/g) || []).map(name => name.slice(1)),
    pseudo: (/::?(?:before|after|placeholder|marker|selection|backdrop|first-line|first-letter)\b/.exec(plain) || [''])[0].replace('::', ':')
  };
}

const RELATED_PROPERTIES = [
  ['gap', 'row-gap', 'column-gap'],
  ['inset', 'top', 'right', 'bottom', 'left'],
  ['font', 'line-height'],
  ['place-items', 'align-items', 'justify-items'],
  ['place-content', 'align-content', 'justify-content'],
  ['place-self', 'align-self', 'justify-self'],
  ['flex-flow', 'flex-direction', 'flex-wrap']
];

const physicalProperty = name => name
  .replace(/^(margin|padding|border|inset)-(inline|block)\b.*$/, '$1')
  .replace(/^(min-|max-)?inline-size$/, '$1width')
  .replace(/^(min-|max-)?block-size$/, '$1height');

function sameProperty(first, second) {
  const a = physicalProperty(first);
  const b = physicalProperty(second);
  return a === b || a === 'all' || b === 'all' || a.startsWith(`${b}-`) || b.startsWith(`${a}-`) ||
    RELATED_PROPERTIES.some(group => group.includes(a) && group.includes(b));
}

function collectElements(nodes, found = []) {
  nodes.forEach(node => {
    if (node.type !== 'element') return;
    found.push({ tag: node.tagName, classes: new Set((node.attributes.class || '').split(/\s+/).filter(Boolean)) });
    collectElements(node.children, found);
  });
  return found;
}

// The last place printed after `place` with an earlier rule that `rule` has to win over on the same element
function lastOverridden(places, place, rule, elements) {
  const known = elements.known || (elements.known = new Set(elements.flatMap(element => [...element.classes])));
  const hits = item => {
    if (!item.hits) {
      const { tag, classes, pseudo } = selectorSubject(item.selector);
      item.pseudo = pseudo;
      item.hits = new Set(elements.filter(element =>
        (!tag || tag === element.tag) && classes.every(name => element.classes.has(name) || !known.has(name))));
    }
    return item.hits;
  };
  for (let i = places.length - 1; i > places.indexOf(place); i--) {
    const overridden = places[i].rules.some(earlier => {
      if (earlier.weight !== rule.weight) return false;
      if (!earlier.properties.some(a => rule.properties.some(b => sameProperty(a, b)))) return false;
      const mine = hits(rule);
      return [...hits(earlier)].some(element => mine.has(element)) && earlier.pseudo === rule.pseudo;
    });
    if (overridden) return places[i];
  }
  return null;
}

// ─── HTML Node to Block Conversion ──────────────────────────────────────────

const INNER_TAGS = new Set(['div','section','article','header','footer','nav','aside','main','ul','ol','li','table','thead','tbody','tfoot','tr','form','fieldset','figure','figcaption','details','summary','dialog','menu']);
const TEXT_TAGS = new Set(['p','h1','h2','h3','h4','h5','h6','span','a','strong','em','b','i','u','small','mark','del','ins','sub','sup','label','legend','th','td','dt','dd','caption','blockquote','cite','code','pre','abbr','time','address','button']);

// Formatting that a text block can hold as HTML in its textContent
const INLINE_TAGS = new Set(['a','abbr','b','bdi','bdo','br','cite','code','data','del','dfn','em','i','ins','kbd','mark','q','s','samp','small','span','strong','sub','sup','time','u','var','wbr']);
// Containers whose inner elements usually are parts of a layout, so a link with a class in them stays a block
const LAYOUT_TAGS = new Set(['div','section','article','header','footer','nav','aside','main','form','fieldset','figure']);
// Their contents are void elements, which can not be blocks of their own
const RAW_CONTENT_TAGS = new Set(['picture','map','object']);

const conversionNotes = [];
function note(text) {
  if (!conversionNotes.includes(text)) conversionNotes.push(text);
}

function getTypeFromTag(tag) {
  if (INNER_TAGS.has(tag)) return 'inner';
  if (TEXT_TAGS.has(tag)) return 'text';
  if (tag === 'img') return 'image';
  if (tag === 'video') return 'video';
  if (tag === 'audio') return 'audio';
  if (tag === 'iframe') return 'iframe';
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return 'form';
  return 'inner';
}

function getDirectTextContent(children) {
  return children
    .filter(child => child.type === 'text')
    .map(child => child.content)
    .join(' ')
    .trim();
}

function getRenderableChildren(node, dynamicTextValue) {
  const children = Array.isArray(node.children) ? node.children : [];
  if (!dynamicTextValue) return children;

  const rewrittenChildren = [];
  let textReplaced = false;

  for (const child of children) {
    if (child.type === 'text') {
      if (!textReplaced) {
        rewrittenChildren.push({ type: 'text', content: dynamicTextValue });
        textReplaced = true;
      }
      continue;
    }
    rewrittenChildren.push(child);
  }

  if (!textReplaced) {
    rewrittenChildren.unshift({ type: 'text', content: dynamicTextValue });
  }

  return rewrittenChildren;
}

function hasDynamicData(node) {
  return node.type === 'element' &&
    (Object.keys(node.attributes).some(name => name.startsWith('data-gl-')) || node.children.some(hasDynamicData));
}

// Only text and formatting inside. An empty element, such as a dot or an icon made with CSS, needs a block of its own:
// the editor drops it from a text when the text is edited.
function isInlineContent(node) {
  return node.children.every(child => child.type === 'text' ||
    child.tagName === 'br' || child.tagName === 'wbr' ||
    (INLINE_TAGS.has(child.tagName) && child.children.length > 0 && isInlineContent(child)));
}

const cleanInlineHtml = html => html.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').trim();

/**
 * Text with formatting as one piece of HTML, or null where the children should be blocks.
 *
 * Blocks are written on lines of their own, which adds a space between them. In "Build <em>fast</em>, ship" that space
 * would show before the comma, so text around inline elements stays together.
 */
function getInlineHtml(node) {
  const { tagName, children } = node;
  const elements = children.filter(child => child.type === 'element');
  if (!elements.length || tagName === 'label' || hasDynamicData(node) || !isInlineContent(node)) return null;

  const isLayout = LAYOUT_TAGS.has(tagName);
  const hasText = elements.length < children.length;
  if (hasText && isLayout && elements.some(child => child.tagName === 'a' && child.attributes.class)) return null;
  const hasBreak = !isLayout && elements.some(child => child.tagName === 'br' || child.tagName === 'wbr');
  const isLetters = /^(h[1-6]|p|span|strong|em|b|i|small|blockquote|figcaption|time)$/.test(tagName) &&
    children.some((child, index) => index > 0 && child.start === children[index - 1].end);
  return hasText || hasBreak || isLetters ? cleanInlineHtml(node.innerHTML) : null;
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '\u00a9', reg: '\u00ae', trade: '\u2122',
  mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', middot: '\u00b7', bull: '\u2022', times: '\u00d7',
  laquo: '\u00ab', raquo: '\u00bb', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d',
  larr: '\u2190', uarr: '\u2191', rarr: '\u2192', darr: '\u2193', euro: '\u20ac', pound: '\u00a3', deg: '\u00b0'
};

// The value a browser reads from an attribute: settings of a block hold "a=1&b=2", not "a=1&amp;b=2"
function decodeEntities(value) {
  const decoded = value.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, dec, hex, name) => {
    if (name) return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : whole;
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
  // "&amp;lt;" stands for the text "&lt;", which has to stay encoded
  return /&#?\w+;/.test(decoded) ? value : decoded;
}

function parseJsonAttribute(value) {
  if (!value) return null;
  for (const text of [decodeEntities(value), value]) {
    try {
      return JSON.parse(text);
    } catch (error) { /* try the next reading */ }
  }
  return null;
}

const usedBlockIds = new Set();

// The editor rewrites a repeated id, and with it the local classes of a Style Manager block, so ids are unique per page.
function generateGsBlockId() {
  let id;
  do {
    id = `gsbp-${Math.random().toString(16).slice(2, 9).padEnd(7, '0')}`;
  } while (usedBlockIds.has(id));
  usedBlockIds.add(id);
  return id;
}

// Blocks ship with their id: the editor gives a block without one its id and localId on load, one store update per
// block, and on a large page WordPress's collaboration layer turns those updates into gigabytes of heap.
function withBlockId(params) {
  const id = generateGsBlockId();
  return { id, localId: id, ...params };
}

function elementBlock(params, html) {
  return `<!-- wp:greenshift-blocks/element ${wpJsonEncode(params)} -->\n${html}\n<!-- /wp:greenshift-blocks/element -->`;
}

// HTML in a wrapper of its own, for a void element the block can not draw itself
function wrappedHtmlBlock(html) {
  return elementBlock(withBlockId({ tag: 'span', type: 'html', textContent: html }), `<span>${html}</span>`);
}

const isPlain = node => Object.keys(node.attributes).length === 0;

// What the Element block has no setting for stays as it is, in a Custom HTML block
function needsRawBlock(node) {
  const { tagName, children } = node;
  if (tagName === 'template' || tagName === 'noscript' || tagName === 'colgroup') return true;
  if (tagName === 'svg') return !canBeIcon(node);
  if (tagName === 'textarea') return Boolean((node.rawText || '').trim());
  if (tagName === 'select') {
    const options = children.filter(child => child.tagName === 'option');
    return children.some(child => child.tagName === 'optgroup') ||
      options.some((option, index) => index > 0 && ('selected' in option.attributes || 'disabled' in option.attributes));
  }
  if (tagName === 'video' || tagName === 'audio') {
    return children.some(child => child.tagName === 'track' || (child.tagName === 'source' && 'media' in child.attributes));
  }
  return false;
}

// save() writes an SVG from its shapes and gives it viewBox="0 0 100 100" when it has none
function canBeIcon({ attributes, rawInner = '' }) {
  const hasSize = ['width', 'height'].every(name => /^\s*[\d.]+(px)?\s*$/.test(attributes[name] || ''));
  return Boolean(rawInner.trim()) && !/<(foreignObject|script|iframe)\b/i.test(rawInner) && ('viewbox' in attributes || hasSize);
}

// The block reads an SVG as XML, which is stricter than HTML
function getIconMarkup(node) {
  let svg = node.outerHTML.replace(/&(\w+);/g, (whole, name) =>
    (['amp', 'lt', 'gt', 'quot', 'apos'].includes(name) ? whole : NAMED_ENTITIES[name] || whole));
  if (!/xmlns:xlink/i.test(svg)) svg = svg.replace(/\sxlink:href=/gi, ' href=');
  if ('viewbox' in node.attributes) return svg.replace(/^(<svg\b(?:"[^"]*"|'[^']*'|[^>"'])*?\s)viewbox=/i, '$1viewBox=');
  return svg.replace(/^<svg\b/i, `<svg viewBox="0 0 ${parseFloat(node.attributes.width)} ${parseFloat(node.attributes.height)}"`);
}

// The block has room for one file. MP4 and MP3 play everywhere.
function getMediaSource(node) {
  if (node.attributes.src) return node.attributes.src;
  const sources = node.children.filter(child => child.tagName === 'source' && child.attributes.src).map(child => child.attributes.src);
  const best = sources.find(src => /\.(mp4|mp3)(?:[?#]|$)/i.test(src)) || sources[0] || '';
  if (sources.length > 1) note(`<${node.tagName}> keeps one source, ${best}. The block has no place for the others.`);
  return best;
}

function getSelectOptions(node) {
  return node.children.filter(child => child.tagName === 'option').map(option => {
    const label = getDirectTextContent(option.children);
    return { value: decodeEntities('value' in option.attributes ? option.attributes.value : label), label: decodeEntities(label) };
  });
}

// Attributes of a form field that save() knows by tag. The others are dynamicAttributes.
const FIELD_ATTRIBUTES = {
  input: ['name','min','max','step','type','placeholder','required','value','disabled','readonly','checked','autocomplete'],
  textarea: ['name','rows','cols','placeholder','required','readonly','autocomplete'],
  select: ['name'],
  button: ['name','type'],
  label: ['for']
};
const FIELD_FLAGS = new Set(['required','disabled','readonly','checked']);

function convertNodeToBlock(node) {
  if (node.type === 'text') {
    const text = node.content.trim();
    if (!text) return null;
    return elementBlock(withBlockId({ textContent: escText(text), tag: 'span', type: 'text' }), `<span>${escText(text)}</span>`);
  }

  if (node.type !== 'element') return null;
  const tag = node.tagName;
  if (SKIP_TAGS.has(tag)) return null;
  if (needsRawBlock(node)) return buildRawHtmlBlock(node.outerHTML);

  if (tag === 'br' || tag === 'hr') return wrappedHtmlBlock(isPlain(node) ? `<${tag} />` : node.outerHTML);
  if (VOID_TAGS.has(tag) && tag !== 'img' && tag !== 'input') return wrappedHtmlBlock(node.outerHTML);

  // Handle SVG
  if (tag === 'svg') {
    // width and height stay in the markup. As styleAttributes they would win over a size from the page's CSS.
    const svgHTML = getIconMarkup(node);
    const params = withBlockId({
      tag: 'svg',
      icon: { icon: { svgRaw: svgHTML, image: '' }, type: 'svg' }
    });
    return elementBlock(params, svgHTML);
  }

  const source = node.attributes;
  const dynamicTextValue = source['data-gl-dynamic-text'];
  const dynamicHrefValue = source['data-gl-dynamic-href'];
  const dynamicSrcValue = source['data-gl-dynamic-src'];
  const dynamicAltValue = source['data-gl-dynamic-alt'];
  const dynamicTitleValue = source['data-gl-dynamic-title'];
  const queryArgsValue = source['data-gl-query-arguments'];
  const hasQueryGrid = Boolean(queryArgsValue);
  const renderChildren = getRenderableChildren(node, dynamicTextValue);

  const params = withBlockId({ tag });
  // Attributes in the order and form of the block's save(). Gutenberg compares the stored markup with it.
  const htmlAttrs = new Map();
  // Attributes that became a setting of the block. The rest goes to dynamicAttributes.
  const used = new Set(['class', 'id']);
  const has = name => name in source;
  const read = name => decodeEntities(source[name] || '');

  // className
  const cls = source['class'];
  if (cls) {
    if (hasQueryGrid) params.wrapperClasses = cls;
    else params.className = cls;
    htmlAttrs.set('class', cls);
  }

  // anchor (id)
  if (source.id) {
    params.anchor = source.id;
    htmlAttrs.set('id', source.id);
  }

  // Section/content-area component variations
  const dataType = source['data-type'];
  if (dataType === 'content-area-component') params.isVariation = 'nocolumncontent';
  else if (dataType === 'section-component') params.isVariation = 'contentwrapper';
  if (params.isVariation) used.add('data-type');
  if (cls && cls.split(/\s+/).includes('alignfull')) params.align = 'full';

  // Contents: text, blocks, raw HTML or nothing
  const type = getTypeFromTag(tag);
  const directText = dynamicTextValue || getDirectTextContent(renderChildren);
  const hasElChildren = renderChildren.some(child => child.type === 'element' && !SKIP_TAGS.has(child.tagName));
  const isCode = tag === 'pre' && !hasDynamicData(node) && (hasElChildren || /\n/.test(node.innerHTML.trim())) && isInlineContent(node);
  let effectiveType = 'no';
  let innerHtml = '';

  if (isCode || (RAW_CONTENT_TAGS.has(tag) && hasElChildren && !hasDynamicData(node))) {
    effectiveType = 'html';
    innerHtml = isCode ? node.innerHTML.replace(/^\r?\n/, '') : node.innerHTML.trim();
    params.textContent = innerHtml;
  } else if (type === 'text' || type === 'inner') {
    const inlineHtml = dynamicTextValue ? null : getInlineHtml(node);
    if (inlineHtml || (directText && !hasElChildren)) {
      effectiveType = 'text';
      params.textContent = inlineHtml || escText(directText);
      innerHtml = params.textContent;
    } else if (hasElChildren) {
      innerHtml = renderChildren.map(convertNodeToBlock).filter(Boolean).join('\n');
      if (innerHtml) effectiveType = 'inner';
    }
  }

  // Link attributes
  if (tag === 'a') {
    const href = dynamicHrefValue || read('href');
    if (href) {
      params.href = href;
      htmlAttrs.set('href', href);
      used.add('href');
    }
    if (source.target === '_blank') {
      params.linkNewWindow = true;
      htmlAttrs.set('target', '_blank');
      used.add('target');
    }
    const rels = (source.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (rels.includes('nofollow')) params.linkNoFollow = true;
    if (rels.includes('sponsored')) params.linkSponsored = true;
    if (params.linkNewWindow || params.linkNoFollow || params.linkSponsored) {
      htmlAttrs.set('rel', `${params.linkNewWindow ? 'noopener' : ''}${params.linkNoFollow ? ' nofollow' : ''}${params.linkSponsored ? ' sponsored' : ''}`);
      if (rels.every(rel => ['noopener', 'nofollow', 'sponsored'].includes(rel))) used.add('rel');
    }
    const title = dynamicTitleValue || read('title');
    if (title) {
      params.title = title;
      htmlAttrs.set('title', title);
      used.add('title');
    }
  }

  // Image attributes
  if (tag === 'img') {
    const src = dynamicSrcValue || read('src');
    if (src) {
      params.src = src;
      htmlAttrs.set('src', src);
    }
    if (dynamicAltValue || has('alt')) {
      params.alt = dynamicAltValue || read('alt');
      htmlAttrs.set('alt', params.alt);
    }
    used.add('src').add('alt');
    for (const [name, key] of [['width', 'originalWidth'], ['height', 'originalHeight']]) {
      if (!/^\s*[\d.]+(px)?\s*$/.test(source[name] || '')) continue;
      params[key] = parseInt(source[name], 10) || undefined;
      if (params[key]) htmlAttrs.set(name, params[key]);
      used.add(name);
    }
    // save() makes every image lazy unless it is told not to
    const isFirst = source.fetchpriority === 'high';
    if (isFirst || source.loading === 'eager') params.disablelazy = true;
    if (isFirst) {
      params.fetchpriority = true;
      used.add('fetchpriority');
    }
    if (!params.disablelazy) htmlAttrs.set('loading', 'lazy');
    else if (isFirst) htmlAttrs.set('loading', 'eager');
    if (isFirst) htmlAttrs.set('fetchpriority', 'high');
    used.add('loading');
  }

  // Video and audio attributes. save() writes the file as a <source> inside, not as src on the tag.
  if (tag === 'video' || tag === 'audio') {
    const src = decodeEntities(dynamicSrcValue || getMediaSource(node));
    if (src) params.src = src;
    used.add('src');
    if (tag === 'video' && source.poster) {
      params.poster = read('poster');
      htmlAttrs.set('poster', params.poster);
      used.add('poster');
    }
    for (const name of tag === 'video' ? ['loop', 'autoplay', 'muted', 'controls', 'playsinline'] : ['loop', 'autoplay', 'muted', 'controls']) {
      if (!has(name)) continue;
      params[name] = true;
      htmlAttrs.set(name, true);
      used.add(name);
    }
    if (tag === 'video' && source['data-video-lazy'] === 'true') {
      params.lazyLoadVideo = true;
      htmlAttrs.set('data-video-lazy', 'true');
      used.add('data-video-lazy');
    }
    innerHtml = `<source${src ? ` ${params.lazyLoadVideo ? 'data-src' : 'src'}="${escHtml(src)}"` : ''} type="${tag}/${getMediaExtension(src)}"/>`;
  }

  // Iframe attributes: only src is a setting of the block
  if (tag === 'iframe') {
    const src = toYoutubeEmbed(dynamicSrcValue || read('src'));
    if (src) {
      params.src = src;
      htmlAttrs.set('src', src);
    }
    used.add('src');
    // save() puts these two on every iframe; values from the source arrive through dynamicAttributes instead
    htmlAttrs.set('frameborder', '0');
    htmlAttrs.set('loading', 'lazy');
  }

  // Form fields
  if (FIELD_ATTRIBUTES[tag]) {
    const fa = {};
    for (const name of FIELD_ATTRIBUTES[tag]) {
      if (!has(name) || (!source[name] && !FIELD_FLAGS.has(name))) continue;
      fa[name] = FIELD_FLAGS.has(name) ? true : read(name);
      htmlAttrs.set(name, fa[name]);
      used.add(name);
    }
    if (tag === 'select') {
      // save() writes the options from this list. Inner blocks would be gone after the next save.
      fa.options = getSelectOptions(node);
      innerHtml = fa.options.map(option => `<option value="${escHtml(option.value)}">${escHtml(option.label)}</option>`).join('');
    }
    if (tag === 'label' && effectiveType === 'text') {
      // save() writes a label's text from here unless it holds inner blocks
      fa.value = decodeEntities(params.textContent);
    }
    if (Object.keys(fa).length > 0) params.formAttributes = fa;
  }

  // Form tag attributes (method, action), always there in save()
  if (tag === 'form') {
    const method = (source.method || '').toLowerCase();
    params.formAttributes = { method: ['post', 'dialog'].includes(method) ? method : 'get', action: read('action') };
    htmlAttrs.set('method', params.formAttributes.method);
    htmlAttrs.set('action', params.formAttributes.action);
    used.add('method').add('action');
  }

  // Table cell attributes
  if (tag === 'td' || tag === 'th') {
    for (const [name, key] of [['colspan', 'colSpan'], ['rowspan', 'rowSpan']]) {
      const value = parseInt(source[name], 10);
      if (!value) continue;
      params[key] = value;
      htmlAttrs.set(name, value);
      used.add(name);
    }
  }

  // Everything without a setting of its own: data-*, aria-*, role, style, srcset, popover ...
  const dynAttrs = Object.keys(source)
    .filter(name => !used.has(name) && isAttributeName(name))
    .map(name => ({ name, value: read(name) }));
  if (dynamicTitleValue && tag !== 'a') dynAttrs.push({ name: 'title', value: dynamicTitleValue });
  if (dynAttrs.length > 0) params.dynamicAttributes = dynAttrs;
  dynAttrs.forEach(({ name, value }) => htmlAttrs.set(name, value));

  params.type = effectiveType;

  if (hasQueryGrid) {
    const queryJson = wpJsonEncode({
      id: params.id,
      data_source: 'query',
      displayStyle: 'custom',
      query_filters: parseJsonAttribute(queryArgsValue) || {}
    });
    if (effectiveType === 'inner') {
      return `<!-- wp:greenshift-blocks/querygrid ${queryJson} -->\n${innerHtml}\n<!-- /wp:greenshift-blocks/querygrid -->`;
    }
    return `<!-- wp:greenshift-blocks/querygrid ${queryJson} /-->`;
  }

  const attrsHtml = [...htmlAttrs].map(([name, value]) => formatHtmlAttribute(name, value)).join('');
  return elementBlock(params, VOID_TAGS.has(tag) ? `<${tag}${attrsHtml}/>` : `<${tag}${attrsHtml}>${innerHtml}</${tag}>`);
}

// Names WordPress writes out. It leaves out others, such as "@click", and the block would not match its markup.
function isAttributeName(name) {
  if (/^[a-z_][\w:.-]*$/i.test(name)) return true;
  note(`Skipped the attribute ${name}: WordPress does not save attributes with such a name.`);
  return false;
}

// Mirrors the element block's save() getFileExtension so <source type="..."> matches.
function getMediaExtension(url) {
  if (!url) return undefined;
  const path = url.split('/').pop();
  const lastDotIndex = path.lastIndexOf('.');
  return path.slice(lastDotIndex + 1);
}

function toYoutubeEmbed(url) {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();
  // Already an embed URL — leave alone
  if (/^https?:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\//i.test(trimmed)) return trimmed;

  // youtu.be/<id>[?...]
  let m = trimmed.match(/^https?:\/\/youtu\.be\/([A-Za-z0-9_-]{6,})(\?[^#]*)?(#.*)?$/i);
  if (m) {
    const id = m[1];
    const query = m[2] || '';
    return `https://www.youtube.com/embed/${id}${query}`;
  }

  // youtube.com/shorts/<id>
  m = trimmed.match(/^https?:\/\/(?:www\.|m\.)?youtube\.com\/shorts\/([A-Za-z0-9_-]{6,})(\?[^#]*)?(#.*)?$/i);
  if (m) {
    return `https://www.youtube.com/embed/${m[1]}${m[2] || ''}`;
  }

  // youtube.com/watch?v=<id>&...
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

function formatHtmlAttribute(name, value) {
  if (value === true || value === '') return name === 'alt' || name === 'action' ? ` ${name}=""` : ` ${name}`;
  return ` ${name}="${escHtml(String(value))}"`;
}

function buildRawHtmlBlock(rawHtml, name) {
  const json = name ? `${wpJsonEncode({ metadata: { name } })} ` : '';
  return `<!-- wp:html ${json}-->\n${rawHtml}\n<!-- /wp:html -->`;
}

function escText(s) {
  return s.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escHtml(s) {
  return escText(s).replace(/"/g, '&quot;');
}

// The same escaping as the editor's own: "--" would end the comment for an HTML parser, and an escaped quote does not
// survive code that strips slashes
function wpJsonEncode(obj) {
  return JSON.stringify(obj)
    .replace(/\\(.)/g, (pair, char) => (char === '"' ? '\\u0022' : pair))
    .replace(/--/g, '\\u002d\\u002d')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

// ─── CSS to Local Classes Block Builder ─────────────────────────────────────

function buildStyleManagerBlock(parsedCss, customJs) {
  // No id, on purpose: the editor assigns this one on load, and that change is what keeps Save enabled. The page's CSS
  // and scripts reach the site on an editor save, and WordPress disables Save on an unchanged published page.
  const params = { tag: 'div', type: 'no', isVariation: 'stylemanager' };

  const dynamicGClasses = [...parsedCss.allClasses].map(className => {
    const classData = parsedCss.classes[className];
    const styleAttributes = { ...classData.baseStyles };
    if (classData.customCSS_Extra) styleAttributes.customCSS_Extra = classData.customCSS_Extra;
    return {
      value: className,
      type: 'local',
      label: className,
      localed: false,
      css: classData.baseCSS + classData.mediaCSS,
      attributes: { styleAttributes },
      originalBlock: 'greenshift-blocks/element',
      selectors: classData.selectors
    };
  });

  if (dynamicGClasses.length > 0) params.dynamicGClasses = dynamicGClasses;
  if (parsedCss.nonClassCss) params.customCss = parsedCss.nonClassCss;
  if (customJs) {
    params.customJs = customJs;
    params.customJsEnabled = true;
  }

  const allClassNames = [...parsedCss.allClasses].join(' ');
  if (allClassNames) params.className = allClassNames;
  return elementBlock(params, `<div${allClassNames ? ` class="${allClassNames}"` : ''}></div>`);
}

// ─── Scripts ────────────────────────────────────────────────────────────────

const IMPORT_STATEMENT = /(^|;)[ \t]*(import\s*(?:[\w$*{}\s,]+?\s*from\s*)?["'][^"'\n]+["'])[ \t]*;?/gm;

// The block runs one script. Modules keep a scope of their own in it, so the same name in two of them is no error, and
// an import that several of them have is there once.
function joinScripts(scripts) {
  if (scripts.length < 2 || !scripts.some(script => script.isModule)) return scripts.map(script => script.code).join('\n\n');
  const imports = new Set();
  const parts = scripts.map(({ code, isModule }) => {
    if (!isModule) return code;
    const body = code.replace(IMPORT_STATEMENT, (whole, before, statement) => {
      imports.add(`${statement.replace(/\s+/g, ' ')};`);
      return before;
    }).trim();
    return `{\n${body}\n}`;
  });
  return [...(imports.size ? [[...imports].join('\n')] : []), ...parts].join('\n\n');
}

// Google Fonts and other @import rules only work at the top of a style sheet, and the block's CSS is never there
function takeImports(css, links) {
  return css.replace(/@import\s+(?:url\(\s*)?(["']?)([^"')\s;]+)\1\s*\)?\s*([^;()]*);/gi, (rule, quote, url, media) => {
    if (/\b(layer|supports)\b/i.test(media)) return rule;
    links.push(`<link rel="stylesheet" href="${escHtml(url)}"${media.trim() ? ` media="${escHtml(media.trim())}"` : ''}>`);
    return '';
  });
}

// ─── Main Pipeline ──────────────────────────────────────────────────────────

// The parts of a page: what it shows, its CSS and JS, and tags that stay as they are
function readPage(htmlInput) {
  conversionNotes.length = 0;
  const nodes = parseHTML(htmlInput);

  // Extract <style>, <script> and <link> from the whole document
  const styles = [];
  const scripts = [];
  const scriptTags = [];
  const links = [];

  function collectMeta(nodeList) {
    for (const node of nodeList) {
      if (node.type !== 'element' || node.tagName === 'template' || node.tagName === 'noscript') continue;
      const { tagName, attributes, rawText } = node;
      if (tagName === 'style' && rawText.trim()) {
        const css = takeImports(stripCssComments(rawText), links);
        styles.push(attributes.media && attributes.media !== 'all' ? `@media ${attributes.media}{${css}}` : css);
      }
      if (tagName === 'script') {
        const type = (attributes.type || '').trim().toLowerCase();
        const isCode = !type || type === 'module' || /(java|ecma)script/.test(type);
        // Files and data (JSON, import maps) are not code of the block and keep their tag
        if ('src' in attributes || !isCode || 'nomodule' in attributes) scriptTags.push(node.outerHTML);
        else if (rawText.trim()) scripts.push({ code: rawText.trim(), isModule: type === 'module' });
      }
      if (tagName === 'link') links.push(node.outerHTML);
      collectMeta(node.children);
    }
  }
  collectMeta(nodes);

  // Find body content - if there's a <body> or <html>, use their children
  function findBodyNodes(nodeList) {
    for (const node of nodeList) {
      if (node.type === 'element') {
        if (node.tagName === 'body') return node.children;
        if (node.tagName === 'html') {
          // If no explicit body, return html's children (skip head)
          return findBodyNodes(node.children) || node.children.filter(c => c.type !== 'element' || c.tagName !== 'head');
        }
      }
    }
    return null;
  }

  return {
    bodyNodes: findBodyNodes(nodes) || nodes,
    css: styles.join('\n\n').trim(),
    js: joinScripts(scripts),
    links,
    scriptTags
  };
}

function convert(htmlInput) {
  const { bodyNodes, css, js, links, scriptTags } = readPage(htmlInput);

  // Convert visible nodes to blocks
  const blocks = bodyNodes.map(convertNodeToBlock).filter(Boolean);

  // Output: links, the Style Manager with CSS and JS, the content, then script files
  const output = [];
  if (links.length > 0) output.push(buildRawHtmlBlock(links.join('\n'), 'Links Import'));
  if (css || js) output.push(buildStyleManagerBlock(parseCss(css, collectElements(bodyNodes)), js));
  output.push(...blocks);
  if (scriptTags.length > 0) output.push(buildRawHtmlBlock(scriptTags.join('\n'), 'Scripts Import'));

  return output.join('\n\n');
}

// The whole page as one block that holds its HTML, CSS and JS
function convertToSingleBlock(htmlInput) {
  const { bodyNodes, css, js, links, scriptTags } = readPage(htmlInput);
  const html = bodyNodes.map(node => (node.type === 'element' ? node.outerHTML : node.text || '')).join('')
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>|<link\b[^>]*>|<!--[\s\S]*?-->/gi, '').trim();
  const params = withBlockId({ tag: 'div', type: 'html', align: 'full', textContent: html });
  if (css) params.styleAttributes = { customCSS_Extra: css };
  if (js) Object.assign(params, { customJs: js, customJsEnabled: true });
  const output = [];
  if (links.length > 0) output.push(buildRawHtmlBlock(links.join('\n'), 'Links Import'));
  output.push(elementBlock(params, `<div class="${params.localId} alignfull">${html}</div>`));
  if (scriptTags.length > 0) output.push(buildRawHtmlBlock(scriptTags.join('\n'), 'Scripts Import'));
  return output.join('\n\n');
}

// ─── CLI Entry Point ────────────────────────────────────────────────────────

const fs = require('fs');
const path = require('path');

const HELP = `Usage:
  node convert.js <input.html>              Convert file, output to stdout
  node convert.js <input.html> -o out.txt   Convert file, write to out.txt
  cat file.html | node convert.js           Convert from stdin

Saving to a site without the editor (REST API, WP-CLI):
  node convert.js <input.html> --export page -o page.json
      JSON for a page or post: { "content": blocks, "meta": { "_gspb_post_css": css } }
  node convert.js <input.html> --export template -o template.json
      JSON for a pattern, template or template part: { "content": blocks }, the blocks print their own CSS
  --single             The whole page as one HTML block instead of a block for every element
  --plugin-url <url>   Replaces {{PLUGIN_URL}} in scripts.
                       Default: /wp-content/plugins/greenshift-animation-and-page-builder-blocks`;

const ELEMENT_COMMENT = /<!-- wp:greenshift-blocks\/element (\{.*?\}) -->/g;
const EMPTY_BLOCK = /<!-- wp:greenshift-blocks\/element \{[^\n]*?"isVariation":"stylemanager"\} -->\n<div><\/div>\n<!-- \/wp:greenshift-blocks\/element -->\n*/;

/**
 * What the editor would do on save: the page's CSS as one string, and scripts where they run without the editor.
 */
function exportFor(target, blocks, pluginUrl) {
  let css = '';
  let script = '';
  const content = blocks.replace(ELEMENT_COMMENT, (comment, json) => {
    if (!/"(isVariation":"stylemanager|customCSS_Extra|customJs)"/.test(json)) return comment;
    const { customJs, customJsEnabled, ...rest } = JSON.parse(json);
    if (customJs) {
      const code = customJs.split('{{PLUGIN_URL}}').join(pluginUrl);
      script = `<script${/^\s*import[\s{*"']/m.test(code) ? ' type="module"' : ''} data-wp-block-html="js">\n${code}\n</script>`;
    }
    const classes = rest.dynamicGClasses || [];
    css = [rest.customCss, rest.styleAttributes?.customCSS_Extra, ...classes.flatMap(item => [item.css, ...item.selectors.map(selector => selector.css)])]
      .filter(Boolean).join('\n');
    if (css && target === 'template') Object.assign(rest, { ...withBlockId({}), ...(rest.id ? { id: rest.id, localId: rest.localId } : {}), CSSRender: '1' });
    return `<!-- wp:greenshift-blocks/element ${wpJsonEncode(rest)} -->`;
  }).replace(EMPTY_BLOCK, '');
  const parts = [content.trim(), ...(script ? [buildRawHtmlBlock(script, 'Scripts')] : [])];
  return { content: parts.join('\n\n'), ...(target === 'page' && css ? { meta: { _gspb_post_css: css } } : {}) };
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

const options = {};
const files = [];
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--help' || args[i] === '-h') {
    console.log(HELP);
    process.exit(0);
  } else if (args[i] === '-o' || args[i] === '--export' || args[i] === '--plugin-url') {
    if (args[i + 1] === undefined) fail(`${args[i]} needs a value.`);
    options[args[i].replace(/^-+/, '')] = args[++i];
  } else if (args[i] === '--single') {
    options.single = true;
  } else if (args[i].startsWith('-') && args[i] !== '-') {
    fail(`Unknown option: ${args[i]}\n\n${HELP}`);
  } else if (args[i] !== '-') {
    files.push(args[i]);
  }
}
if (options.export && !['page', 'template'].includes(options.export)) fail('--export takes "page" or "template".');

function run(html) {
  if (/<!--\s+wp:greenshift-blocks\//.test(html)) {
    console.error('Note: The input already has GreenShift blocks, and this loses their settings. Run deconvert.js on it first.');
  }
  let result = options.single ? convertToSingleBlock(html) : convert(html);
  if (options.export) {
    const pluginUrl = options['plugin-url'] || '/wp-content/plugins/greenshift-animation-and-page-builder-blocks';
    result = JSON.stringify(exportFor(options.export, result, pluginUrl.replace(/\/$/, '')), null, 1);
  }
  conversionNotes.forEach(text => console.error(`Note: ${text}`));
  if (options.o) {
    const outPath = path.resolve(options.o);
    fs.writeFileSync(outPath, result, 'utf8');
    console.error(`Written to ${outPath}`);
  } else {
    process.stdout.write(result + '\n');
  }
}

if (files.length > 0) {
  const filePath = path.resolve(files[0]);
  if (!fs.existsSync(filePath)) fail(`File not found: ${filePath}`);
  run(fs.readFileSync(filePath, 'utf8'));
} else {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { input += chunk; });
  process.stdin.on('end', () => { run(input); });
}
