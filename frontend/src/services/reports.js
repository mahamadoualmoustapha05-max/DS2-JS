import notoSansUrl from '../assets/fonts/NotoSans-Regular.ttf?url'

async function createPdf() {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  const response = await fetch(notoSansUrl)
  if (!response.ok) throw new Error('Impossible de charger la police du rapport PDF.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  pdf.addFileToVFS('NotoSans-Regular.ttf', btoa(binary))
  pdf.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal')
  pdf.setFont('NotoSans', 'normal')
  return pdf
}

function addTitle(pdf, title, subtitle) {
  pdf.setFont('NotoSans', 'normal')
  pdf.setFontSize(18)
  pdf.text(title, 14, 18)
  pdf.setFont('NotoSans', 'normal')
  pdf.setFontSize(10)
  pdf.text(subtitle, 14, 25)
}

function addTable(pdf, columns, rows, yStart = 34) {
  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const usableWidth = pageWidth - 28
  const widths = columns.map((column) => usableWidth * column.weight)
  const rowHeight = 8
  let y = yStart

  function header() {
    pdf.setFillColor(22, 117, 189)
    pdf.rect(14, y, usableWidth, rowHeight, 'F')
    pdf.setTextColor(255, 255, 255)
    pdf.setFont('NotoSans', 'normal')
    pdf.setFontSize(9)
    let x = 16
    columns.forEach((column, index) => {
      pdf.text(column.label, x, y + 5.5)
      x += widths[index]
    })
    pdf.setTextColor(24, 48, 74)
    pdf.setFont('NotoSans', 'normal')
    y += rowHeight
  }

  header()
  pdf.setFontSize(8.5)
  rows.forEach((row) => {
    if (y + rowHeight > pageHeight - 14) {
      pdf.addPage()
      y = 16
      header()
    }
    let x = 16
    columns.forEach((column, index) => {
      const text = pdf.splitTextToSize(String(row[index] ?? ''), widths[index] - 4)
      pdf.text(text.slice(0, 2), x, y + 5)
      x += widths[index]
    })
    pdf.setDrawColor(225, 232, 240)
    pdf.line(14, y + rowHeight, pageWidth - 14, y + rowHeight)
    y += rowHeight
  })
}

function safeFilename(value) {
  return String(value || 'presence')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
}

function formatTime(value) {
  return value
    ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
    : ''
}

export async function exportSessionAttendancePdf(session, attendance) {
  const pdf = await createPdf()
  const moduleName = session.expand?.module?.nom || 'Module'
  const groupName = session.expand?.groupe?.nom || 'Groupe'
  addTitle(pdf, 'Feuille de présence', `${moduleName} · ${groupName} · ${formatTime(session.heure_debut)}`)

  const presenceByStudent = new Map(
    attendance.presences.map((presence) => [presence.etudiant, presence]),
  )
  const rows = attendance.etudiants.map((student) => {
    const presence = presenceByStudent.get(student.id)
    return [
      student.nom,
      presence ? (presence.statut === 'retard' ? 'En retard' : 'Présent') : 'Absent',
      presence ? formatTime(presence.heure_serveur) : '—',
      presence?.ajout_manuel ? 'Manuel' : '—',
    ]
  })
  addTable(pdf, [
    { label: 'Étudiant', weight: 0.39 },
    { label: 'Statut', weight: 0.2 },
    { label: 'Heure serveur', weight: 0.25 },
    { label: 'Saisie', weight: 0.16 },
  ], rows)
  pdf.save(`${safeFilename(moduleName)}-${safeFilename(groupName)}-presence.pdf`)
}

export async function exportModuleSummaryPdf(summary) {
  const pdf = await createPdf()
  addTitle(
    pdf,
    `Bilan du module ${summary.module.code}`,
    `${summary.module.nom} · ${summary.seances} séance(s) · ${summary.taux} % de présence · ${summary.retards} retard(s)`,
  )
  const rows = summary.etudiants.map((student) => [
    student.nom,
    student.groupe,
    student.seances,
    student.presences,
    student.retards,
    `${student.taux} %`,
  ])
  addTable(pdf, [
    { label: 'Étudiant', weight: 0.31 },
    { label: 'Groupe', weight: 0.19 },
    { label: 'Séances', weight: 0.14 },
    { label: 'Présences', weight: 0.14 },
    { label: 'Retards', weight: 0.11 },
    { label: 'Taux', weight: 0.11 },
  ], rows)
  pdf.save(`${safeFilename(summary.module.code)}-bilan-presences.pdf`)
}
