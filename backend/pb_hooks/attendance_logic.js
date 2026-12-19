function parseTimestamp(value) {
  if (typeof value === "number") return value
  return Date.parse(value)
}

function isValidQrToken(token, expectedToken, expiresAt, now) {
  const expiration = parseTimestamp(expiresAt)
  return Boolean(
    token
    && token === expectedToken
    && Number.isFinite(expiration)
    && now <= expiration,
  )
}

function attendanceStatus(now, startAt, lateThresholdMinutes) {
  return now > startAt + lateThresholdMinutes * 60 * 1000 ? "retard" : "present"
}

function calculateAttendanceRate(presentCount, totalCount) {
  return totalCount > 0 ? Math.round(presentCount * 100 / totalCount) : 0
}

function buildAttendanceDescriptors(sessions, upcomingSession) {
  const recentSessions = sessions.slice(0, 5)
  const recentAttendanceCount = recentSessions.filter((session) => session.attended).length
  let consecutiveAbsences = 0

  for (const session of sessions) {
    if (session.attended) break
    consecutiveAbsences++
  }

  const latestSession = upcomingSession || sessions[0]

  return {
    taux_presence_recent: {
      valeur: calculateAttendanceRate(recentAttendanceCount, recentSessions.length),
      justification: "Pourcentage de seances suivies parmi les cinq dernieres seances (ou moins si l'historique est plus court).",
    },
    absences_consecutives: {
      valeur: consecutiveAbsences,
      justification: "Nombre de seances les plus recentes manquees depuis la derniere presence.",
    },
    creneau_horaire: {
      valeur: latestSession
        ? { debut: latestSession.heure_debut, fin: latestSession.heure_fin }
        : null,
      justification: "Horaires planifies de la seance la plus recente de l'historique.",
    },
  }
}

module.exports = {
  isValidQrToken,
  attendanceStatus,
  calculateAttendanceRate,
  buildAttendanceDescriptors,
}
