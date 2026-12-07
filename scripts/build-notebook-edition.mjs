// Build a private Worker entry for a release that includes approved course notes.
// Deploy with: wrangler deploy .cache/notebook-release.mjs --config wrangler.jsonc --keep-vars
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {validNotebookUpdate} from '../worker/notebook.js';

const source = await readFile('.cache/notebook-preview.json', 'utf8');
const documents = JSON.parse(source);
if (!documents.length || !validNotebookUpdate({revision:0, documents}) || Buffer.byteLength(source) > 1024 * 1024) {
  throw new Error('请检查要随正式版本导入的笔记格式和大小。');
}
await build({
  entryPoints:['worker/index.js'], outfile:'.cache/notebook-release.mjs',
  bundle:true, format:'esm', platform:'node', external:['cloudflare:*','node:*'],
  plugins:[{name:'private-notes', setup(builder) {
    builder.onLoad({filter:/notebook-edition\.json$/}, () => ({contents:source,loader:'json'}));
  }}],
});
console.log('已准备私有 Worker 笔记包，共 %d 篇。', documents.length);
