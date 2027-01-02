// 新增一堂課只需複製一組 { zh, en }。title 是課名，kind 是教材類型，href 可用站內相對路徑或 https 網址。
// 只有中文教材時可省略 en。三堂基礎教學在 index.html，未啟用 JavaScript 時也能使用。
window.zotmaxTutorials = [
  {
    zh: { title: '交一份文獻報告：從找論文到寫進 Word', kind: '五堂圖解課', href: 'lessons.html?lang=zh#papers' },
    en: { title: 'Hand in a literature report: from finding papers to Word', kind: 'Five lessons', href: 'lessons.html?lang=en#papers' }
  },
  {
    zh: { title: '用 Obsidian 讀筆記和寫草稿、每天自動找新文獻', kind: '有需要再看', href: 'lessons.html?lang=zh#obsidian' },
    en: { title: 'Read and write in Obsidian, get new papers daily', kind: 'When you need it', href: 'lessons.html?lang=en#obsidian' }
  }
];
