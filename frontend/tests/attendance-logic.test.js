import assert from 'node:assert/strict'
import test from 'node:test'
import attendanceLogic from '../../backend/pb_hooks/attendance_logic.js'

const {
  isValidQrToken,
  attendanceStatus,
  calculateAttendanceRate,
  buildAttendanceDescriptors,
} = attendanceLogic

test('QR token is accepted before its expiry', () => {
  assert.equal(isValidQrToken('token-1', 'token-1', 10_000, 9_999), true)
})

test('QR token remains valid at its exact expiry timestamp', () => {
  assert.equal(isValidQrToken('token-1', 'token-1', 10_000, 10_000), true)
})

test('QR token rejects a different token', () => {
  assert.equal(isValidQrToken('wrong', 'token-1', 10_000, 1_000), false)
})

test('QR token rejects an expired or invalid expiry', () => {
  assert.equal(isValidQrToken('token-1', 'token-1', 10_000, 10_001), false)
  assert.equal(isValidQrToken('token-1', 'token-1', 'not-a-date', 1_000), false)
})

test('attendance is on time at the configured threshold', () => {
  assert.equal(attendanceStatus(10 * 60_000, 0, 10), 'present')
})

test('attendance is late after the configured threshold', () => {
  assert.equal(attendanceStatus(10 * 60_000 + 1, 0, 10), 'retard')
})

test('attendance rate is rounded and handles an empty denominator', () => {
  assert.equal(calculateAttendanceRate(2, 3), 67)
  assert.equal(calculateAttendanceRate(0, 0), 0)
})

test('recent attendance descriptor uses at most the last five sessions', () => {
  const sessions = [
    { attended: true },
    { attended: false },
    { attended: true },
    { attended: false },
    { attended: false },
    { attended: true },
  ]

  assert.equal(buildAttendanceDescriptors(sessions).taux_presence_recent.valeur, 40)
})

test('consecutive absence descriptor stops at the latest attended session', () => {
  const sessions = [
    { attended: false },
    { attended: false },
    { attended: true },
    { attended: false },
  ]

  assert.equal(buildAttendanceDescriptors(sessions).absences_consecutives.valeur, 2)
})

test('schedule descriptor reports the latest session time range with its rationale', () => {
  const schedule = { debut: '2026-12-19T08:00:00Z', fin: '2026-12-19T10:00:00Z' }
  const descriptors = buildAttendanceDescriptors([
    { attended: true, heure_debut: schedule.debut, heure_fin: schedule.fin },
  ])

  assert.deepEqual(descriptors.creneau_horaire.valeur, schedule)
  assert.ok(descriptors.creneau_horaire.justification)
})

test('descriptor calculation handles an empty history', () => {
  const descriptors = buildAttendanceDescriptors([])

  assert.equal(descriptors.taux_presence_recent.valeur, 0)
  assert.equal(descriptors.absences_consecutives.valeur, 0)
  assert.equal(descriptors.creneau_horaire.valeur, null)
})
