import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';
import katex from 'katex';
import { build } from '../../node_modules/esbuild/lib/main.js';

const base = path.dirname(fileURLToPath(import.meta.url));
const vault = process.env.LOGIC_VAULT || 'D:/Users/lenovo/Desktop/同济大学本科大二上课程/数字逻辑/数字逻辑知识库';
const out = path.join(base, 'dist');
const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const files = [];
async function walk(dir) {
  for (const f of await fs.readdir(dir, {withFileTypes:true})) {
    if (f.name.startsWith('.') || f.name === '模板') continue;
    const full = path.join(dir, f.name);
    if (f.isDirectory()) await walk(full);
    else if (f.name.endsWith('.md')) files.push(full);
  }
}
await walk(vault);
files.sort((a,b) => a.localeCompare(b,'zh-CN'));
const titles = files.map(f => path.basename(f, '.md'));
const ids = Object.fromEntries(titles.map((title,i) => [title, `note-${i}`]));
let headings = [];
marked.use({gfm:true, renderer: {
  html({text}) { return escape(text); },
  heading({tokens,depth}) { const text = this.parser.parseInline(tokens); const id = `section-${headings.length}`; headings.push({text:text.replace(/<[^>]+>/g,''),depth,id}); return `<h${depth} id="${id}">${text}</h${depth}>`; },
  code({text,lang}) { return lang === 'mermaid' ? `<div class="diagram-source" data-diagram="${escape(text)}"><span>正在绘制笔记示意图…</span></div>` : `<div class="code-block"><span>${escape(lang || 'text')}</span><pre><code>${escape(text)}</code></pre></div>`; },
  link({href,tokens}) { const label=this.parser.parseInline(tokens); if(href.startsWith('#')) return `<a href="${escape(href)}">${label}</a>`; if(!/^https?:\/\//i.test(href)) return `<span>${label}</span>`; return `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`; }
}, extensions:[
  {name:'mathBlock',level:'block',start:s=>s.indexOf('$$'),tokenizer(s){const m=/^\$\$\s*\n?([\s\S]+?)\$\$(?:\n|$)/.exec(s);if(m)return{type:'mathBlock',raw:m[0],text:m[1]};},renderer:t=>`<div class="math-block">${katex.renderToString(t.text,{displayMode:true,throwOnError:false,trust:false})}</div>`},
  {name:'mathInline',level:'inline',start:s=>s.indexOf('$'),tokenizer(s){const m=/^\$([^$\n]+?)\$/.exec(s);if(m)return{type:'mathInline',raw:m[0],text:m[1]};},renderer:t=>katex.renderToString(t.text,{throwOnError:false,trust:false})},
  {name:'wikilink',level:'inline',start:s=>s.indexOf('[['),tokenizer(s){const m=/^\[\[([^\]]+)\]\]/.exec(s);if(m)return{type:'wikilink',raw:m[0],text:m[1]};},renderer(t){const [target,label]=t.text.split('|');const title=target.split('#')[0];return ids[title]?`<a class="wiki-link" href="#note/${ids[title]}">${escape(label||title)}</a>`:`<span class="unavailable-link" title="此模板未包含在演示中">${escape(label||title)}</span>`;}}
]});
const summaries = {
 '逻辑函数':'从与、或、非出发，用一个二选一选择器串起表达式、电路与真值表。',
 '布尔代数':'用运算规则与德摩根定律，把看似复杂的表达式变得清晰。',
 '卡诺图法':'把相邻的 1 连在一起，观察变化的变量如何被消去。',
 '真值表法':'枚举每一种输入，用完整的对应关系验证逻辑。',
 '逻辑图法':'沿着信号走一遍，把表达式变成可以看见的电路。',
 '波形图法':'沿时间轴观察变化，理解传播延迟与毛刺。',
 'Verilog语言':'从逻辑表达式走向可综合代码，连接理论与 FPGA 实验。',
 '数字集成电路':'逻辑值背后的电压、驱动能力与真实器件。',
 '实验一：基本门与三态门':'从输入开关到高阻态，区分理论预期和实际板上观察。',
 '复习题与自测':'先独立思考，再展开答案，把知识连成自己的理解。',
 '资料与术语索引':'符号、工程文件与参考资料的集中入口。',
 '首页':'连接概念、表示方法和实验的数字逻辑学习地图。'
};
const notes=[];
for(const file of files){
 let raw=await fs.readFile(file,'utf8');const title=path.basename(file,'.md');
 const body=raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'').replace(/^# .+\r?\n/,'');
 headings=[];let html=marked.parse(body);
 html=html.replace(/<blockquote>\s*<p>\[!(\w+)\](-?)\s*([^\n<]*)(?:\n|<br>)?([\s\S]*?)<\/blockquote>/g,(_,type,fold,label,content)=>fold?`<details class="note-callout"><summary>${escape(label||'查看答案')}</summary><div><p>${content}</div></details>`:`<aside class="note-callout"><strong>${escape(label||'笔记提示')}</strong><div><p>${content}</div></aside>`);
 const rel=path.relative(vault,file).replaceAll('\\','/');
 const folder=rel.includes('/')?rel.split('/')[0]:'学习索引';
 const links=[...body.matchAll(/\[\[([^\]|#]+)(?:[^\]]*)\]\]/g)].map(m=>ids[m[1]]).filter(Boolean);
 notes.push({id:ids[title],title,folder,source:rel,summary:summaries[title]||'',html,headings,links:[...new Set(links)],minutes:Math.max(2,Math.ceil(body.length/650)),searchText:body.replace(/[`#$*\[\]]/g,''),raw});
}
await fs.mkdir(out,{recursive:true});
await fs.copyFile(path.join(base,'index.html'),path.join(out,'index.html'));
await fs.copyFile(path.join(base,'style.css'),path.join(out,'style.css'));
await fs.writeFile(path.join(out,'notes.json'),JSON.stringify(notes));
await fs.mkdir(path.join(out,'vendor'),{recursive:true});
await fs.copyFile(path.join(base,'node_modules/katex/dist/katex.min.css'),path.join(out,'vendor/katex.min.css'));
await fs.cp(path.join(base,'node_modules/katex/dist/fonts'),path.join(out,'vendor/fonts'),{recursive:true});
await build({entryPoints:[path.join(base,'app.js')],outdir:path.join(out,'assets'),bundle:true,format:'esm',splitting:true,minify:true,entryNames:'app',chunkNames:'[name]-[hash]',logLevel:'warning'});
console.log(`Built ${notes.length} real notes, ${notes.reduce((n,x)=>n+x.links.length,0)} note links. Demo: ${out}`);
