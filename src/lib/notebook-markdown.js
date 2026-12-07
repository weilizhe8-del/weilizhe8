import GithubSlugger, { slug } from 'github-slugger';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { toHast } from 'mdast-util-to-hast';
import { gfm } from 'micromark-extension-gfm';
import { math } from 'micromark-extension-math';
import { mathFromMarkdown } from 'mdast-util-math';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import '../styles/notebook-math.css';

const markdownOptions = { extensions: [gfm(), math()], mdastExtensions: [gfmFromMarkdown(), mathFromMarkdown()] };
const noteOrigin = 'https://notebook.invalid';
const headingPrefix = 'nb-heading-';
const footnotePrefix = 'nb-ref-';
const tags = new Set(
  'a blockquote br code del em h1 h2 h3 h4 h5 h6 hr input li ol p pre section strong sup table tbody td th thead tr ul'.split(' ')
);

function decodePart(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

function localSource(children, filename, anchor, description) {
  const reference = document.createElement('span');
  reference.className = 'nb-local-source';
  reference.append(children);
  const meta = document.createElement('small');
  meta.className = 'nb-source-meta';
  const page = /^page=(\d+)$/i.exec(anchor)?.[1];
  meta.textContent = [description, filename, page && 'p. ' + page].filter(Boolean).join(' · ');
  reference.append(' ', meta);
  return reference;
}

function makeLink(raw, children, context) {
  const href = String(raw ?? '').trim();
  if (!href) return children;
  if (/^[A-Za-z]:[/\\]/.test(href)) {
    const [path, anchor = ''] = decodePart(href).split('#');
    return localSource(children, path.split(/[/\\]/).pop(), anchor, context.sourceLabel);
  }
  let url;
  try { url = new URL(href, context.base); } catch { return children; }

  const link = document.createElement('a');
  if (/^https?:\/\//i.test(href) && ['http:', 'https:'].includes(url.protocol)) {
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  } else if (url.origin === noteOrigin && !/^[A-Za-z][\w+.-]*:|^[/\\]{2}/.test(href)) {
    const path = decodePart(url.pathname.slice(1)).normalize('NFC');
    const target = context.byPath.get(path);
    const anchor = decodePart(url.hash.slice(1));
    if (!target) return localSource(children, path.split('/').pop(), anchor, context.sourceLabel);
    let route = '#notebook/' + encodeURIComponent(target.id);
    if (anchor) {
      const id = anchor.startsWith(headingPrefix) || anchor.startsWith(footnotePrefix)
        ? anchor : headingPrefix + (slug(anchor) || 'section');
      route += '/' + encodeURIComponent(id);
    }
    link.href = route;
  } else {
    return children;
  }
  link.append(children);
  return link;
}

function renderMath(tex, display, source) {
  const wrapper = document.createElement(display ? 'div' : 'span');
  wrapper.className = display ? 'nb-math-display' : 'nb-math-inline';
  wrapper.dataset.nbTex = source;
  try {
    katex.render(tex, wrapper, {displayMode:display, output:'htmlAndMathml', trust:false,
      maxSize:20, maxExpand:1000, strict:'ignore', throwOnError:true});
  } catch {
    wrapper.textContent = wrapper.dataset.nbTex;
    wrapper.classList.add('nb-math-literal');
    wrapper.title = '当前公式未能排版，已显示原文';
  }
  return wrapper;
}

function renderNode(node, context) {
  if (node.type === 'text') return document.createTextNode(node.value);
  // The Markdown math extension marks only parsed math; fenced and inline
  // code containing dollar signs continue through the ordinary code path.
  const singleParagraph = node.tagName === 'p' && node.children.length === 1;
  const mathCode = singleParagraph || node.tagName === 'pre' ? node.children[0] : node;
  if (mathCode?.tagName === 'code' && mathCode.properties.className?.some(
    name => name === 'math-display' || name === 'math-inline')) {
    const {start, end} = node.position;
    const source = context.markdown.slice(start.offset, end.offset);
    const display = node.tagName === 'pre' || (singleParagraph && source.startsWith('$$'));
    if (!display && /^\$\d/.test(source) && /\s\$$/.test(source) && /\d/.test(context.markdown[end.offset] || '')) {
      return document.createTextNode(source); // Prices such as "$5 to $10".
    }
    if (display || node.tagName === 'code') return renderMath(mathCode.children[0]?.value || '', display, source);
  }
  const children = document.createDocumentFragment();
  for (const child of node.children ?? []) children.append(renderNode(child, context));
  if (node.type !== 'element') return children;

  const tag = node.tagName;
  const props = node.properties;
  if (tag === 'a') {
    const link = makeLink(props.href, children, context);
    if (link.nodeType === Node.ELEMENT_NODE && String(props.id ?? '').startsWith(footnotePrefix)) {
      link.id = props.id;
    }
    return link;
  }
  if (tag === 'img') return document.createTextNode(props.alt || '');
  if (!tags.has(tag)) return children;
  const el = document.createElement(tag);
  el.append(children);
  if (/^h[1-6]$/.test(tag)) {
    const label = el.cloneNode(true);
    // Preserve existing anchors and avoid repeating visual and accessible math in the outline.
    for (const formula of label.querySelectorAll('[data-nb-tex]')) formula.replaceWith(formula.dataset.nbTex);
    const text = label.textContent.trim();
    el.id = headingPrefix + context.slugger.slug(slug(text) ? text : 'section');
    const display = document.createDocumentFragment();
    const copy = el.cloneNode(true);
    for (const link of copy.querySelectorAll('a')) link.replaceWith(...link.childNodes);
    for (const node of copy.querySelectorAll('[id]')) node.removeAttribute('id');
    display.append(...copy.childNodes);
    context.headings.push({ text, id: el.id, level: Number(tag[1]), label: display });
  } else if (tag === 'code' && props.className?.[0]?.startsWith('language-')) {
    el.className = props.className[0];
  } else if (tag === 'ol' && Number.isInteger(props.start)) {
    el.start = props.start;
  } else if ((tag === 'td' || tag === 'th') && ['left', 'center', 'right'].includes(props.align)) {
    el.style.textAlign = props.align;
  } else if (tag === 'input') {
    el.type = 'checkbox';
    el.disabled = true;
    el.checked = Boolean(props.checked);
  } else if (tag === 'li' && String(props.id ?? '').startsWith(footnotePrefix)) {
    el.id = props.id;
  }
  return el;
}

/** Render Markdown into DOM without executing embedded HTML or fetching embedded resources. */
export function renderNotebookMarkdown(doc, documents) {
  const basePath = doc.path.split('/').map(encodeURIComponent).join('/');
  const english = /^#\s+[A-Za-z]/.test(doc.markdown);
  const context = {
    markdown: doc.markdown,
    base: new URL('/' + basePath, noteOrigin),
    byPath: new Map(documents.map(note => [note.path.normalize('NFC'), note])),
    sourceLabel: english ? 'Local file' : '本机材料',
    headings: [],
    slugger: new GithubSlugger()
  };
  const tree = toHast(fromMarkdown(doc.markdown, markdownOptions), {
    clobberPrefix: footnotePrefix,
    footnoteLabel: english ? 'Footnotes' : '脚注'
  });
  const fragment = renderNode(tree, context);
  return { fragment, headings: context.headings };
}
