const { marked } = require('marked')
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel,
  Table, TableRow, TableCell, WidthType, ExternalHyperlink,
  AlignmentType, BorderStyle,
} = require('docx')

const HEADINGS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
]

// 把 marked 的行内 token 转成 docx 的 TextRun / Hyperlink 数组
function inlineRuns(tokens, style = {}) {
  const runs = []
  for (const t of tokens || []) {
    switch (t.type) {
      case 'text':
        if (t.tokens && t.tokens.length) {
          runs.push(...inlineRuns(t.tokens, style))
        } else {
          runs.push(new TextRun({ text: t.text, ...style }))
        }
        break
      case 'strong':
        runs.push(...inlineRuns(t.tokens, { ...style, bold: true }))
        break
      case 'em':
        runs.push(...inlineRuns(t.tokens, { ...style, italics: true }))
        break
      case 'del':
        runs.push(...inlineRuns(t.tokens, { ...style, strike: true }))
        break
      case 'codespan':
        runs.push(new TextRun({ text: t.text, font: 'Courier New', ...style }))
        break
      case 'br':
        runs.push(new TextRun({ break: 1 }))
        break
      case 'link': {
        const child = inlineRuns(t.tokens, { ...style, style: 'Hyperlink' })
        runs.push(new ExternalHyperlink({ children: child.length ? child : [new TextRun(t.href)], link: t.href }))
        break
      }
      case 'image':
        runs.push(new TextRun({ text: `[图片: ${t.text || t.href}]`, italics: true, ...style }))
        break
      default:
        if (t.tokens) runs.push(...inlineRuns(t.tokens, style))
        else if (t.text != null) runs.push(new TextRun({ text: t.text, ...style }))
    }
  }
  return runs
}

function listParagraphs(token, depth = 0) {
  const out = []
  token.items.forEach((item, idx) => {
    const prefix = token.ordered ? `${(Number(token.start) || 1) + idx}. ` : '• '
    const firstTextTok = item.tokens.find((x) => x.type === 'text' || x.type === 'paragraph')
    const runs = firstTextTok ? inlineRuns(firstTextTok.tokens) : [new TextRun('')]
    out.push(new Paragraph({
      children: [new TextRun(prefix), ...runs],
      indent: { left: 360 + depth * 360 },
      spacing: { after: 60 },
    }))
    // 嵌套子列表
    item.tokens.filter((x) => x.type === 'list').forEach((sub) => {
      out.push(...listParagraphs(sub, depth + 1))
    })
  })
  return out
}

function tableBlock(token) {
  const borders = {
    top: { style: BorderStyle.SINGLE, size: 2, color: 'CCCCCC' },
    bottom: { style: BorderStyle.SINGLE, size: 2, color: 'CCCCCC' },
    left: { style: BorderStyle.SINGLE, size: 2, color: 'CCCCCC' },
    right: { style: BorderStyle.SINGLE, size: 2, color: 'CCCCCC' },
  }
  const mkCell = (cell, bold) => new TableCell({
    children: [new Paragraph({ children: inlineRuns(cell.tokens, bold ? { bold: true } : {}) })],
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
  })
  const headerRow = new TableRow({
    children: token.header.map((c) => mkCell(c, true)),
    tableHeader: true,
  })
  const bodyRows = token.rows.map((row) => new TableRow({ children: row.map((c) => mkCell(c, false)) }))
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders,
    rows: [headerRow, ...bodyRows],
  })
}

function blockToDocx(token) {
  switch (token.type) {
    case 'heading':
      return [new Paragraph({
        heading: HEADINGS[Math.min(token.depth, 6) - 1],
        children: inlineRuns(token.tokens),
        spacing: { before: 200, after: 100 },
      })]
    case 'paragraph':
      return [new Paragraph({ children: inlineRuns(token.tokens), spacing: { after: 120 } })]
    case 'blockquote': {
      return (token.tokens || []).flatMap((t) => {
        if (t.type === 'paragraph') {
          return [new Paragraph({
            children: inlineRuns(t.tokens, { italics: true, color: '666666' }),
            indent: { left: 360 },
            border: { left: { style: BorderStyle.SINGLE, size: 12, color: '4A6B57', space: 12 } },
            spacing: { after: 120 },
          })]
        }
        return blockToDocx(t)
      })
    }
    case 'list':
      return listParagraphs(token)
    case 'code':
      return token.text.split('\n').map((line) => new Paragraph({
        children: [new TextRun({ text: line || ' ', font: 'Courier New', size: 20 })],
        shading: { fill: 'F0F1EC' },
        spacing: { after: 0 },
      }))
    case 'table':
      return [tableBlock(token), new Paragraph({ text: '', spacing: { after: 120 } })]
    case 'hr':
      return [new Paragraph({
        text: '',
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CCCCCC' } },
        spacing: { before: 120, after: 120 },
      })]
    case 'space':
      return []
    default:
      if (token.tokens && inlineRuns(token.tokens).length) {
        return [new Paragraph({ children: inlineRuns(token.tokens) })]
      }
      if (token.text) return [new Paragraph({ text: token.text })]
      return []
  }
}

async function markdownToDocxBuffer(markdown) {
  const tokens = marked.lexer(markdown || '')
  const children = tokens.flatMap(blockToDocx)
  const doc = new Document({
    styles: {
      default: {
        document: { run: { font: 'PingFang SC', size: 24 } },
      },
    },
    sections: [{
      properties: {},
      children: children.length ? children : [new Paragraph({ text: '' })],
    }],
  })
  return Packer.toBuffer(doc)
}

module.exports = { markdownToDocxBuffer }
