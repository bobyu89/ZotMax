// 新增一堂課只需複製一組 { zh, en }。title 是課名，kind 是教材類型，href 可用站內相對路徑或 https 網址。
// 只有中文教材時可省略 en。三堂基礎教學在 index.html，未啟用 JavaScript 時也能使用。
window.zotmaxTutorials = [
  {
    zh: { title: '用 Obsidian 開啟研究筆記', kind: '延伸閱讀', href: 'https://github.com/bobyu89/ZotMax/blob/main/docs/guide/setup.md#用-obsidian' },
    en: { title: 'Read your notes in Obsidian', kind: 'Guide', href: 'https://github.com/bobyu89/ZotMax/blob/main/docs/guide/en/setup.md#use-obsidian' }
  }
];
