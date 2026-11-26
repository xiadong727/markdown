import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { EditorView } from '@codemirror/view'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import rehypeHighlight from 'rehype-highlight'
import {
  FileText, FolderOpen, Save, SaveAll, FilePlus2, RefreshCw, FileType,
  PenLine, Columns2, BookOpen, PanelLeft,
} from 'lucide-react'
import 'highlight.js/styles/github.css'

type ViewMode = 'edit' | 'split' | 'preview'

const WELCOME = `# 欢迎使用 墨记

一个简洁的本地 **Markdown** 编辑与阅读工具。

## 快速上手

- \`⌘O\` 打开文件 · \`⌘S\` 保存 · \`⇧⌘S\` 另存为 · \`⌘N\` 新建
- \`⌘1\` 仅编辑 · \`⌘2\` 分栏 · \`⌘3\` 仅预览

## 支持的语法

支持 GFM：表格、任务列表、删除线、代码高亮等。

| 功能 | 状态 |
| ---- | ---- |
| 实时预览 | ✅ |
| 代码高亮 | ✅ |

- [x] 打开 / 编辑 / 保存
- [ ] 开始写点什么吧…

\`\`\`js
console.log('Hello, 墨记!')
\`\`\`
`

function baseName(p: string | null) {
  if (!p) return '未命名'
  return p.split('/').pop() ?? p
}

export default function App() {
  const [content, setContent] = useState(WELCOME)
  const [filePath, setFilePath] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [mode, setMode] = useState<ViewMode>('split')
  const [status, setStatus] = useState('')
  const [fileChanged, setFileChanged] = useState(false)
  const [progress, setProgress] = useState(0)
  const [outlineOpen, setOutlineOpen] = useState(true)

  const previewRef = useRef<HTMLElement>(null)

  const stateRef = useRef({ content, filePath, dirty })
  stateRef.current = { content, filePath, dirty }

  const bridge = window.moji

  const flashStatus = useCallback((msg: string) => {
    setStatus(msg)
    window.setTimeout(() => setStatus((s) => (s === msg ? '' : s)), 2500)
  }, [])

  const markDirty = useCallback((d: boolean) => {
    setDirty(d)
    bridge?.setDirty(d)
  }, [bridge])

  const loadFile = useCallback((fp: string, text: string) => {
    setContent(text)
    setFilePath(fp)
    markDirty(false)
    setFileChanged(false)
    bridge?.setRepresentedFile(fp)
    flashStatus(`已打开 ${baseName(fp)}`)
  }, [bridge, markDirty, flashStatus])

  const doSave = useCallback(async (saveAs = false) => {
    if (!bridge) return
    const { content: text, filePath: fp } = stateRef.current
    try {
      if (!saveAs && fp) {
        await bridge.saveFile({ filePath: fp, content: text })
        markDirty(false)
        flashStatus('已保存')
      } else {
        const res = await bridge.saveFileAs({
          content: text,
          suggestedName: fp ? baseName(fp) : '未命名.md',
        })
        if (!res.canceled && res.filePath) {
          setFilePath(res.filePath)
          bridge.setRepresentedFile(res.filePath)
          markDirty(false)
          flashStatus(`已保存到 ${baseName(res.filePath)}`)
        }
      }
    } catch (err) {
      flashStatus(`保存失败：${(err as Error).message}`)
    }
  }, [bridge, markDirty, flashStatus])

  const doExportDocx = useCallback(async () => {
    if (!bridge) return
    const { content: text, filePath: fp } = stateRef.current
    const base = fp ? baseName(fp).replace(/\.[^.]+$/, '') : '未命名'
    try {
      const res = await bridge.exportDocx({ content: text, suggestedName: `${base}.docx` })
      if (!res.canceled && res.filePath) flashStatus(`已导出 ${baseName(res.filePath)}`)
    } catch (err) {
      flashStatus(`导出失败：${(err as Error).message}`)
    }
  }, [bridge, flashStatus])

  const doNew = useCallback(async () => {
    if (stateRef.current.dirty && bridge) {
      const ok = await bridge.confirmDiscard()
      if (!ok) return
    }
    setContent('')
    setFilePath(null)
    markDirty(false)
    setFileChanged(false)
    bridge?.unwatch()
    flashStatus('新建文档')
  }, [bridge, markDirty, flashStatus])

  const doOpen = useCallback(() => bridge?.openDialog(), [bridge])

  const openPath = useCallback(async (fp: string) => {
    if (!bridge) return
    if (stateRef.current.dirty) {
      const ok = await bridge.confirmDiscard()
      if (!ok) return
    }
    try {
      const { content: text } = await bridge.readFile(fp)
      loadFile(fp, text)
    } catch (err) {
      flashStatus(`打开失败：${(err as Error).message}`)
    }
  }, [bridge, loadFile, flashStatus])

  const doReload = useCallback(async () => {
    if (!bridge) return
    const fp = stateRef.current.filePath
    if (!fp) {
      flashStatus('当前文档还没有保存到磁盘')
      return
    }
    if (stateRef.current.dirty) {
      const ok = await bridge.confirmDiscard()
      if (!ok) return
    }
    try {
      const { content: text } = await bridge.readFile(fp)
      setContent(text)
      markDirty(false)
      setFileChanged(false)
      flashStatus('已刷新到最新内容')
    } catch (err) {
      flashStatus(`刷新失败：${(err as Error).message}`)
    }
  }, [bridge, markDirty, flashStatus])

  useEffect(() => {
    if (!bridge) return
    const subs = [
      bridge.onMenu('file:opened', (payload) => {
        const { filePath: fp, content: text } = payload as { filePath: string; content: string }
        loadFile(fp, text)
      }),
      bridge.onMenu('menu:open-request', (fp) => openPath(fp as string)),
      bridge.onMenu('file:changed', () => setFileChanged(true)),
      bridge.onMenu('menu:new', doNew),
      bridge.onMenu('menu:reload', doReload),
      bridge.onMenu('menu:save', () => doSave(false)),
      bridge.onMenu('menu:save-as', () => doSave(true)),
      bridge.onMenu('menu:export-docx', doExportDocx),
      bridge.onMenu('menu:mode-edit', () => setMode('edit')),
      bridge.onMenu('menu:mode-split', () => setMode('split')),
      bridge.onMenu('menu:mode-preview', () => setMode('preview')),
    ]
    return () => subs.forEach((off) => off())
  }, [bridge, loadFile, openPath, doNew, doReload, doSave, doExportDocx])

  const onChange = useCallback((value: string) => {
    setContent(value)
    if (!stateRef.current.dirty) markDirty(true)
  }, [markDirty])

  const extensions = useMemo(() => [
    markdown({ base: markdownLanguage, codeLanguages: languages }),
    EditorView.lineWrapping,
  ], [])

  const reading = useMemo(() => {
    // 去掉 Markdown 标记，粗略统计正文字数
    const plain = content
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`[^`]*`/g, ' ')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[#>*_~`>|-]/g, ' ')
    const cjk = (plain.match(/[\u4e00-\u9fa5\u3040-\u30ff]/g) || []).length
    const words = (plain.match(/[A-Za-z0-9]+/g) || []).length
    const total = cjk + words
    // 中文约 400 字/分钟，英文词折算进来一起估
    const minutes = total ? Math.max(1, Math.round(total / 400)) : 0
    return { total, minutes }
  }, [content])

  const outline = useMemo(() => {
    const items: { depth: number; text: string; id: string }[] = []
    let inFence = false
    let n = 0
    for (const raw of content.split('\n')) {
      const line = raw.trimEnd()
      if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue }
      if (inFence) continue
      const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
      if (m) {
        const text = m[2]
          .replace(/<[^>]+>/g, '')
          .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
          .replace(/[*_`~]/g, '')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .trim()
        items.push({ depth: m[1].length, text, id: `h-${n}` })
        n++
      }
    }
    return items
  }, [content])

  const scrollToHeading = useCallback((index: number) => {
    const root = previewRef.current
    if (!root) return
    const heads = root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')
    const el = heads[index]
    if (!el) return
    const delta = el.getBoundingClientRect().top - root.getBoundingClientRect().top
    root.scrollTo({ top: root.scrollTop + delta - 8, behavior: 'smooth' })
  }, [])

  const updateProgress = useCallback(() => {
    const el = previewRef.current
    if (!el) return
    const max = el.scrollHeight - el.clientHeight
    if (max <= 0) { setProgress(content ? 100 : 0); return }
    setProgress(Math.round((el.scrollTop / max) * 100))
  }, [content])

  useEffect(() => {
    if (mode === 'edit') return
    const el = previewRef.current
    if (!el) return
    updateProgress()
    el.addEventListener('scroll', updateProgress, { passive: true })
    return () => el.removeEventListener('scroll', updateProgress)
  }, [mode, content, updateProgress])

  const showOutline = mode !== 'edit' && outlineOpen && outline.length > 0

  return (
    <div className="app">
      <header className="toolbar">
        <div className="toolbar-left">
          <span className="brand"><FileText size={16} /> 墨记</span>
          <span className="divider" />
          <button className="btn" onClick={doNew} title="新建 (⌘N)"><FilePlus2 size={15} /></button>
          <button className="btn" onClick={doOpen} title="打开 (⌘O)"><FolderOpen size={15} /></button>
          <button className="btn" onClick={doReload} disabled={!filePath} title="刷新：重新从磁盘读取 (⌘R)"><RefreshCw size={15} /></button>
          <button className="btn" onClick={() => doSave(false)} title="保存 (⌘S)"><Save size={15} /></button>
          <button className="btn" onClick={() => doSave(true)} title="另存为 (⇧⌘S)"><SaveAll size={15} /></button>
          <button className="btn" onClick={doExportDocx} title="导出为 Word (⇧⌘E)"><FileType size={15} /></button>
        </div>
        <div className="toolbar-title">
          {baseName(filePath)}{dirty ? ' •' : ''}
        </div>
        <div className="toolbar-right">
          <button
            className={`btn ${outlineOpen ? 'active' : ''}`}
            onClick={() => setOutlineOpen((v) => !v)}
            disabled={mode === 'edit'}
            title="大纲"
          ><PanelLeft size={15} /></button>
          <div className="mode-group">
            <button className={`btn ${mode === 'edit' ? 'active' : ''}`} onClick={() => setMode('edit')} title="仅编辑 (⌘1)"><PenLine size={15} /></button>
            <button className={`btn ${mode === 'split' ? 'active' : ''}`} onClick={() => setMode('split')} title="分栏 (⌘2)"><Columns2 size={15} /></button>
            <button className={`btn ${mode === 'preview' ? 'active' : ''}`} onClick={() => setMode('preview')} title="仅预览 (⌘3)"><BookOpen size={15} /></button>
          </div>
        </div>
      </header>

      {fileChanged && (
        <div className="change-banner">
          <span>⟳ 磁盘上的文件已更新{dirty ? '，但你有未保存的改动' : ''}</span>
          <span className="change-banner-actions">
            <button className="banner-btn primary" onClick={doReload}>刷新载入</button>
            <button className="banner-btn" onClick={() => setFileChanged(false)}>忽略</button>
          </span>
        </div>
      )}

      <main className={`workspace mode-${mode}`}>
        {showOutline && (
          <aside className="outline">
            <div className="outline-head">
              <span>大纲</span>
              <button className="outline-collapse" onClick={() => setOutlineOpen(false)} title="收起大纲">×</button>
            </div>
            <nav className="outline-list">
              {outline.map((h, i) => (
                <button
                  key={h.id}
                  className={`outline-item lv${h.depth}`}
                  onClick={() => scrollToHeading(i)}
                  title={h.text}
                >
                  {h.text}
                </button>
              ))}
            </nav>
          </aside>
        )}
        {mode !== 'preview' && (
          <section className="pane editor-pane">
            <CodeMirror
              value={content}
              onChange={onChange}
              extensions={extensions}
              basicSetup={{ foldGutter: false, highlightActiveLine: true }}
              placeholder="开始输入 Markdown…"
              autoFocus
            />
          </section>
        )}
        {mode !== 'edit' && (
          <section className="pane preview-pane" ref={previewRef}>
            <article className="markdown-body">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw, rehypeHighlight]}>
                {content}
              </ReactMarkdown>
            </article>
          </section>
        )}
      </main>

      <footer className="statusbar">
        <span>{filePath ?? '未保存到磁盘'}</span>
        <span className="statusbar-right">
          {status && <span className="status-flash">{status}</span>}
          <span>{reading.total} 字</span>
          <span>约 {reading.minutes} 分钟</span>
          {mode !== 'edit' && <span>进度 {progress}%</span>}
        </span>
      </footer>
    </div>
  )
}
