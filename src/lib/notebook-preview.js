import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** Called at render/build time and only for the local website and the standalone preview APK. */
export async function loadNotebookPreview() {
  try {
    const json = await readFile(resolve('.cache/notebook-preview.json'), 'utf8');
    return JSON.parse(json);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return [{
    id: 'tree-traversal', course: '数据结构', path: '数据结构/二叉树遍历.md', date: null, taskId: 'trees',
    markdown: '# 二叉树的三种遍历\n\n以 A 为根，B 为左孩子，C 为右孩子。三种遍历都先处理左子树，再处理右子树，根结点的访问位置决定了次序。\n\n## 手算次序\n\n| 方法 | 顺序 | 结果 |\n| --- | --- | --- |\n| 先序 | 根、左、右 | A B C |\n| 中序 | 左、根、右 | B A C |\n| 后序 | 左、右、根 | B C A |\n\n## 自测\n\n给 B 加一个右孩子 D，重新写出三种次序。后序的最后一个结点应该仍然是 A。',
  }];
}
