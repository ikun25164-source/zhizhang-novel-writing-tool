import { strToU8, zipSync } from 'fflate'
import type { ChapterContent, ChapterMeta, ProjectMeta, Volume } from '../types'

/**
 * 把当前作品打成一个最小但合规的 EPUB 3：
 * - mimetype 必须是压缩包里的第一个文件，且不压缩；
 * - 正文按分卷 / 章节顺序，只导出真正写了字的章节；
 * - 目录按卷分组，未分卷的章节归到最后一组；
 * - 不写入章纲、事件、人物等设定，电子书读者只看故事。
 */

interface EpubInput {
  meta: ProjectMeta
  volumes: Volume[]
  chapters: ChapterMeta[]
  contents: Record<string, ChapterContent>
}

export interface EpubResult {
  blob: Blob
  chapters: number
  words: number
}

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
}

const esc = (value: string | number | null | undefined) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => XML_ESCAPES[char] || char)

const paragraphs = (text: string) =>
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${esc(line)}</p>`)
    .join('\n')

const xhtml = (title: string, body: string) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN" lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <link rel="stylesheet" type="text/css" href="style.css" />
</head>
<body>
${body}
</body>
</html>
`

const STYLE = `@charset "UTF-8";
html, body { margin: 0; padding: 0; }
body {
  font-family: "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", serif;
  line-height: 1.85;
  color: #1d1b18;
  padding: 0 6%;
}
h1 { font-size: 1.55em; line-height: 1.45; text-align: center; margin: 1.8em 0 1.4em; }
p { text-indent: 2em; margin: 0 0 0.7em; text-align: justify; }
.titlepage-body { display: block; padding-top: 22%; text-align: center; }
.book-title { font-size: 2em; letter-spacing: 0.08em; margin-bottom: 0.6em; }
.book-author { text-indent: 0; color: #5f5a52; font-size: 1.05em; margin-bottom: 2em; }
.book-desc { text-indent: 0; color: #4b4740; font-size: 0.95em; text-align: left; margin: 2em auto 0; max-width: 30em; }
.chapter-title { page-break-before: always; }
.empty-note { text-indent: 0; color: #8a847a; text-align: center; margin-top: 2em; }
`

export function buildEpub({ meta, volumes, chapters, contents }: EpubInput): EpubResult {
  const volumeMap = new Map(volumes.map((volume) => [volume.id, volume]))
  const sortedChapters = [...chapters].sort((a, b) => {
    const va = volumeMap.get(a.volumeId)?.order ?? Number.MAX_SAFE_INTEGER
    const vb = volumeMap.get(b.volumeId)?.order ?? Number.MAX_SAFE_INTEGER
    return va - vb || (a.order || 0) - (b.order || 0)
  })
  const written = sortedChapters.filter((chapter) => (contents[chapter.id]?.plainText || '').trim())
  if (!written.length) throw new Error('还没有可导出的正文')

  const words = written.reduce((sum, chapter) => {
    const content = contents[chapter.id]
    return sum + (content?.wordCount || content?.plainText.replace(/\s/g, '').length || 0)
  }, 0)

  const groups: Array<{ volume: Volume | null; chapters: ChapterMeta[] }> = []
  const sortedVolumes = [...volumes].sort((a, b) => (a.order || 0) - (b.order || 0))
  for (const volume of sortedVolumes) {
    const list = written.filter((chapter) => chapter.volumeId === volume.id)
    if (list.length) groups.push({ volume, chapters: list })
  }
  const orphans = written.filter((chapter) => !volumeMap.has(chapter.volumeId))
  if (orphans.length) groups.push({ volume: null, chapters: orphans })

  let chapterIndex = 0
  const chapterFiles: Array<{ id: string; href: string; title: string; body: string; chapter: ChapterMeta }> = []
  for (const group of groups) {
    for (const chapter of group.chapters) {
      chapterIndex += 1
      const content = contents[chapter.id]
      const body = paragraphs(content?.plainText || '')
      chapterFiles.push({
        id: `ch${chapterIndex}`,
        href: `text/ch-${chapterIndex}.xhtml`,
        title: chapter.title || '未命名章节',
        chapter,
        body: `<section class="chapter">\n<h1 class="chapter-title">${esc(chapter.title || '未命名章节')}</h1>\n${
          body || '<p class="empty-note">（本章暂无正文）</p>'
        }\n</section>`,
      })
    }
  }

  const navItems = groups
    .map((group) => {
      const items = chapterFiles
        .filter((file) => group.chapters.some((chapter) => chapter.id === file.chapter.id))
        .map((file) => `<li><a href="${file.href}">${esc(file.title)}</a></li>`)
        .join('\n')
      const label = group.volume?.title || '未分卷章节'
      return `<li><span>${esc(label)}</span>\n<ol>\n${items}\n</ol>\n</li>`
    })
    .join('\n')

  const nav = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN" lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>目录</title>
  <link rel="stylesheet" type="text/css" href="style.css" />
</head>
<body>
<nav epub:type="toc" id="toc">
  <h1>目录</h1>
  <ol>
${navItems}
  </ol>
</nav>
</body>
</html>
`

  const titlePage = xhtml(
    meta.title,
    `<section class="titlepage-body">
  <h1 class="book-title">${esc(meta.title)}</h1>
  <p class="book-author">${esc(meta.author || '佚名')} 著</p>
  ${meta.description ? `<p class="book-desc">${esc(meta.description)}</p>` : ''}
</section>`,
  )

  const manifest = chapterFiles
    .map((file) => `    <item id="${file.id}" href="${file.href}" media-type="application/xhtml+xml" />`)
    .join('\n')
  const spine = chapterFiles.map((file) => `    <itemref idref="${file.id}" />`).join('\n')
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-CN">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:zhizhang:${esc(meta.id)}</dc:identifier>
    <dc:title>${esc(meta.title)}</dc:title>
    <dc:language>zh-CN</dc:language>
    <dc:creator>${esc(meta.author || '佚名')}</dc:creator>
    ${meta.description ? `<dc:description>${esc(meta.description)}</dc:description>` : ''}
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    <item id="titlepage" href="titlepage.xhtml" media-type="application/xhtml+xml" />
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="css" href="style.css" media-type="text/css" />
${manifest}
  </manifest>
  <spine>
    <itemref idref="titlepage" />
${spine}
  </spine>
</package>
`

  const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>
`

  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
  }
  files['META-INF/container.xml'] = strToU8(container)
  files['OEBPS/content.opf'] = strToU8(opf)
  files['OEBPS/nav.xhtml'] = strToU8(nav)
  files['OEBPS/titlepage.xhtml'] = strToU8(titlePage)
  files['OEBPS/style.css'] = strToU8(STYLE)
  for (const file of chapterFiles) {
    files[`OEBPS/${file.href}`] = strToU8(xhtml(file.title, file.body))
  }

  const bytes = zipSync(files, { level: 6 })
  return {
    blob: new Blob([bytes], { type: 'application/epub+zip' }),
    chapters: chapterFiles.length,
    words,
  }
}