onBootstrap((e) => {
  e.next()

  const settings = e.app.settings()
  const managedLabels = [
    "*:auth",
    "POST /api/presenceqr/attendance/check-in",
  ]
  const managedRules = [
    {
      label: managedLabels[0],
      audience: "@guest",
      duration: 300,
      maxRequests: 10,
    },
    {
      label: managedLabels[1],
      audience: "@auth",
      duration: 60,
      maxRequests: 20,
    },
  ]

  settings.rateLimits.enabled = true
  settings.rateLimits.rules = managedRules.concat(
    settings.rateLimits.rules.filter((rule) => !managedLabels.includes(rule.label)),
  )
  e.app.save(settings)
})

onRecordCreateRequest((e) => {
  if (e.hasSuperuserAuth()) {
    return e.next()
  }

  if (e.record.collection().name == "users") {
    throw new ForbiddenError("La creation libre de compte est interdite.")
  }

  e.next()
}, "users")

onRecordAuthRequest((e) => {
  if (e.record.collection().name == "users" && !e.record.getBool("actif")) {
    throw new ForbiddenError("Ce compte est desactive.")
  }
  e.next()
}, "users")

onRecordUpdateRequest((e) => {
  if (e.hasSuperuserAuth()) {
    return e.next()
  }

  const auth = e.auth
  if (!auth) {
    throw new ForbiddenError("Authentification requise.")
  }

  if (auth.get("role") != "administrateur") {
    const original = e.record.original()
    e.record.set("role", original.get("role"))
    e.record.set("groupe", original.get("groupe"))
    e.record.set("actif", original.getBool("actif"))
  }

  e.next()
}, "users")

onRecordCreateRequest((e) => {
  if (e.hasSuperuserAuth() || e.auth?.get("role") == "enseignant") {
    e.record.set("heure_serveur", new Date().toISOString())
    return e.next()
  }

  if (e.auth?.get("role") == "etudiant") {
    e.record.set("heure_serveur", new Date().toISOString())
  }

  e.next()
}, "presences")

onRecordUpdateRequest((e) => {
  if (e.hasSuperuserAuth()) {
    return e.next()
  }

  const auth = e.auth
  if (!auth || auth.get("role") == "etudiant") {
    throw new ForbiddenError("Une presence ne peut etre modifiee par un etudiant.")
  }

  e.record.set("heure_serveur", e.record.original().get("heure_serveur"))
  e.next()
}, "presences")

routerAdd("POST", "/api/presenceqr/users/import", (e) => {
  if (!e.auth || e.auth.get("role") != "administrateur") {
    throw new ForbiddenError("Seul un administrateur peut importer des utilisateurs.")
  }

  const body = e.requestInfo().body || {}
  const rows = Array.isArray(body.rows) ? body.rows : []
  const deactivateMissing = body.deactivateMissing === true
  const usersCollection = $app.findCollectionByNameOrId("users")
  const groupsCollection = $app.findCollectionByNameOrId("groupes")
  const created = []
  const updated = []
  const rejected = []
  const allowedEmails = new Set()

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    const line = index + 2
    const name = String(row.name || row.nom || "").trim()
    const email = String(row.email || "").trim().toLowerCase()
    const groupName = String(row.groupe || "").trim()
    const role = String(row.role || "etudiant").trim().toLowerCase()

    if (!name) {
      rejected.push({ line, email, reason: "Nom manquant" })
      continue
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      rejected.push({ line, email, reason: "Adresse e-mail invalide" })
      continue
    }
    if (!groupName) {
      rejected.push({ line, email, reason: "Groupe manquant" })
      continue
    }
    if (!["etudiant", "enseignant", "administrateur"].includes(role)) {
      rejected.push({ line, email, reason: "Role invalide" })
      continue
    }
    if (allowedEmails.has(email)) {
      rejected.push({ line, email, reason: "Adresse e-mail en double dans le fichier" })
      continue
    }
    allowedEmails.add(email)

    let group
    try {
      group = $app.findFirstRecordByFilter(
        "groupes",
        "nom = {:nom}",
        { nom: groupName },
      )
    } catch (_) {
      group = new Record(groupsCollection)
      group.set("nom", groupName)
      $app.save(group)
    }

    let user
    try {
      user = $app.findAuthRecordByEmail("users", email)
    } catch (_) {
      const initialPassword = $security.randomString(12)
      user = new Record(usersCollection)
      user.set("email", email)
      user.setPassword(initialPassword)
      user.set("name", name)
      user.set("role", role)
      user.set("groupe", group.id)
      user.set("actif", true)
      user.set("must_change_password", true)
      $app.save(user)
      created.push({ email, name, role, groupe: groupName, initialPassword })
      continue
    }

    user.set("name", name)
    user.set("role", role)
    user.set("groupe", group.id)
    user.set("actif", true)
    $app.save(user)
    updated.push({ email, name, role, groupe: groupName })
  }

  let deactivated = 0
  if (deactivateMissing) {
    const users = $app.findRecordsByFilter(
      "users",
      "actif = true",
      "-created",
      1000,
      0,
    )
    for (const user of users) {
      if (!allowedEmails.has(user.email().toLowerCase())) {
        user.set("actif", false)
        $app.save(user)
        deactivated++
      }
    }
  }

  return e.json(200, { created, updated, rejected, deactivated })
}, $apis.requireAuth())

routerAdd("POST", "/api/presenceqr/users/{id}/reset-password", (e) => {
  if (!e.auth || e.auth.get("role") != "administrateur") {
    throw new ForbiddenError("Seul un administrateur peut reinitialiser un mot de passe.")
  }

  const user = $app.findRecordById("users", e.request.pathValue("id"))
  const initialPassword = $security.randomString(16)
  user.setPassword(initialPassword)
  user.set("must_change_password", true)
  $app.save(user)

  return e.json(200, {
    email: user.email(),
    initialPassword,
    mustChangePassword: true,
  })
}, $apis.requireAuth())

routerAdd("GET", "/api/presenceqr/users", (e) => {
  if (!e.auth || e.auth.get("role") != "administrateur") {
    throw new ForbiddenError("Seul un administrateur peut consulter les utilisateurs.")
  }

  const users = $app.findRecordsByFilter("users", "", "name", 1000, 0)
  return e.json(200, users.map((user) => ({
    id: user.id,
    name: user.get("name"),
    email: user.email(),
    role: user.get("role"),
    groupe: user.get("groupe"),
    actif: user.getBool("actif"),
  })))
}, $apis.requireAuth())

routerAdd("POST", "/api/presenceqr/seances", (e) => {
  if (!e.auth || e.auth.get("role") != "enseignant") {
    throw new ForbiddenError("Seul un enseignant peut creer une seance.")
  }

  const body = e.requestInfo().body || {}
  const moduleId = String(body.module || "")
  const groupId = String(body.groupe || "")
  const date = String(body.date || "")
  const start = String(body.heure_debut || "")
  const end = String(body.heure_fin || "")
  const grace = Number(body.delai_grace)
  const lateThreshold = Number(body.seuil_retard)

  if (!moduleId || !groupId || !date || !start || !end) {
    throw new BadRequestError("Module, groupe, date et horaires sont obligatoires.")
  }
  if (!Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) {
    throw new BadRequestError("La fin de seance doit etre apres son debut.")
  }
  if (!Number.isInteger(grace) || grace < 0 || grace > 120) {
    throw new BadRequestError("Le delai de grace doit etre compris entre 0 et 120 minutes.")
  }
  if (!Number.isInteger(lateThreshold) || lateThreshold < 0 || lateThreshold > 360) {
    throw new BadRequestError("Le seuil de retard doit etre compris entre 0 et 360 minutes.")
  }

  const module = $app.findRecordById("modules", moduleId)
  const group = $app.findRecordById("groupes", groupId)
  if (!module.getStringSlice("enseignants").includes(e.auth.id)) {
    throw new ForbiddenError("Vous n'etes pas rattache a ce module.")
  }

  let shortCode = ""
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = $security.randomString(6).toUpperCase()
    if ($app.countRecords("seances", $dbx.hashExp({ code_court: candidate })) == 0) {
      shortCode = candidate
      break
    }
  }
  if (!shortCode) {
    throw new InternalServerError("Impossible de generer un code de seance unique.")
  }

  const session = new Record($app.findCollectionByNameOrId("seances"))
  session.set("module", module.id)
  session.set("groupe", group.id)
  session.set("enseignant", e.auth.id)
  session.set("date", date)
  session.set("heure_debut", start)
  session.set("heure_fin", end)
  session.set("delai_grace", grace)
  session.set("seuil_retard", lateThreshold)
  session.set("statut", "brouillon")
  session.set("code_court", shortCode)
  session.set("qr_token", "")
  session.set("qr_expires_at", "")
  $app.save(session)

  return e.json(201, {
    id: session.id,
    module: module.id,
    moduleNom: module.get("nom"),
    groupe: group.id,
    groupeNom: group.get("nom"),
    date: session.get("date"),
    heure_debut: session.get("heure_debut"),
    heure_fin: session.get("heure_fin"),
    statut: session.get("statut"),
    code_court: shortCode,
  })
}, $apis.requireAuth())

routerAdd("POST", "/api/presenceqr/seances/{id}/open", (e) => {
  if (!e.auth || e.auth.get("role") != "enseignant") {
    throw new ForbiddenError("Seul un enseignant peut piloter une seance.")
  }
  const session = $app.findRecordById("seances", e.request.pathValue("id"))
  if (session.get("enseignant") != e.auth.id) {
    throw new ForbiddenError("Cette seance ne vous appartient pas.")
  }
  if (session.get("statut") == "cloturee") {
    throw new BadRequestError("Cette seance est deja cloturee.")
  }
  if (Date.now() > Date.parse(session.getString("heure_fin")) + session.getInt("delai_grace") * 60 * 1000) {
    session.set("statut", "cloturee")
    $app.save(session)
    throw new BadRequestError("La plage de pointage de cette seance est terminee.")
  }
  session.set("statut", "ouverte")
  const ttlSeconds = 30
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString()
  const token = $security.randomString(32)
  session.set("qr_token", token)
  session.set("qr_expires_at", expiresAt)
  $app.save(session)
  return e.json(200, {
    id: session.id,
    statut: "ouverte",
    code_court: session.get("code_court"),
    token,
    expiresAt,
    ttlSeconds,
  })
}, $apis.requireAuth())

routerAdd("POST", "/api/presenceqr/seances/{id}/qr", (e) => {
  if (!e.auth || e.auth.get("role") != "enseignant") {
    throw new ForbiddenError("Seul un enseignant peut piloter une seance.")
  }
  const session = $app.findRecordById("seances", e.request.pathValue("id"))
  if (session.get("enseignant") != e.auth.id) {
    throw new ForbiddenError("Cette seance ne vous appartient pas.")
  }
  if (session.get("statut") != "ouverte") {
    throw new BadRequestError("Le QR code ne peut etre renouvele que pour une seance ouverte.")
  }
  if (Date.now() > Date.parse(session.getString("heure_fin")) + session.getInt("delai_grace") * 60 * 1000) {
    session.set("statut", "cloturee")
    session.set("qr_token", "")
    session.set("qr_expires_at", "")
    $app.save(session)
    throw new BadRequestError("La plage de pointage de cette seance est terminee.")
  }
  const ttlSeconds = 30
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString()
  const token = $security.randomString(32)
  session.set("qr_token", token)
  session.set("qr_expires_at", expiresAt)
  $app.save(session)
  return e.json(200, {
    id: session.id,
    statut: "ouverte",
    code_court: session.get("code_court"),
    token,
    expiresAt,
    ttlSeconds,
  })
}, $apis.requireAuth())

routerAdd("POST", "/api/presenceqr/seances/{id}/close", (e) => {
  if (!e.auth || e.auth.get("role") != "enseignant") {
    throw new ForbiddenError("Seul un enseignant peut piloter une seance.")
  }
  const session = $app.findRecordById("seances", e.request.pathValue("id"))
  if (session.get("enseignant") != e.auth.id) {
    throw new ForbiddenError("Cette seance ne vous appartient pas.")
  }
  session.set("statut", "cloturee")
  session.set("qr_token", "")
  session.set("qr_expires_at", "")
  $app.save(session)
  return e.json(200, { id: session.id, statut: "cloturee" })
}, $apis.requireAuth())

routerAdd("POST", "/api/presenceqr/attendance/check-in", (e) => {
  if (!e.auth || e.auth.get("role") != "etudiant" || !e.auth.getBool("actif")) {
    throw new ForbiddenError("Un compte etudiant actif est necessaire pour pointer.")
  }
  if (e.auth.getBool("must_change_password")) {
    throw new ForbiddenError("Changez votre mot de passe avant de pointer.")
  }

  const body = e.requestInfo().body || {}
  const sessionId = String(body.seance || "")
  const token = String(body.token || "")
  const shortCode = String(body.code || "").trim().toUpperCase()
  if ((!sessionId || !token) && !shortCode) {
    throw new BadRequestError("Scannez le QR code ou saisissez le code de secours.")
  }

  const session = sessionId
    ? $app.findRecordById("seances", sessionId)
    : $app.findFirstRecordByData("seances", "code_court", shortCode)

  if (session.get("statut") != "ouverte") {
    throw new BadRequestError("Cette seance est fermee et n'accepte plus de pointage.")
  }

  const now = Date.now()
  const startAt = Date.parse(session.getString("heure_debut"))
  const endAt = Date.parse(session.getString("heure_fin"))
  const graceMs = session.getInt("delai_grace") * 60 * 1000
  if (now < startAt) {
    throw new BadRequestError("Le pointage de cette seance n'est pas encore ouvert.")
  }
  if (now > endAt + graceMs) {
    session.set("statut", "cloturee")
    session.set("qr_token", "")
    session.set("qr_expires_at", "")
    $app.save(session)
    throw new BadRequestError("Le delai de grace est termine. La seance est cloturee.")
  }

  if (session.get("groupe") != e.auth.get("groupe")) {
    throw new ForbiddenError("Cette seance n'appartient pas a votre groupe.")
  }

  if (sessionId) {
    const expiresAt = Date.parse(session.getString("qr_expires_at"))
    const attendanceLogic = require(`${__hooks}/attendance_logic.js`)
    if (!attendanceLogic.isValidQrToken(token, session.getString("qr_token"), expiresAt, now)) {
      throw new BadRequestError("Ce QR code a expire. Scannez le code actuellement affiche.")
    }
  }

  if ($app.countRecords("presences", $dbx.hashExp({
    seance: session.id,
    etudiant: e.auth.id,
  })) > 0) {
    throw new BadRequestError("Votre presence est deja enregistree pour cette seance.")
  }

  const presence = new Record($app.findCollectionByNameOrId("presences"))
  presence.set("seance", session.id)
  presence.set("etudiant", e.auth.id)
  presence.set("heure_serveur", new Date(now).toISOString())
  const attendanceLogic = require(`${__hooks}/attendance_logic.js`)
  presence.set("statut", attendanceLogic.attendanceStatus(
    now,
    startAt,
    session.getInt("seuil_retard"),
  ))
  presence.set("ajout_manuel", false)
  try {
    $app.save(presence)
  } catch (err) {
    if ($app.countRecords("presences", $dbx.hashExp({
      seance: session.id,
      etudiant: e.auth.id,
    })) > 0) {
      throw new BadRequestError("Votre presence est deja enregistree pour cette seance.")
    }
    throw err
  }

  return e.json(201, {
    seance: session.id,
    heure_serveur: presence.get("heure_serveur"),
    statut: presence.get("statut"),
  })
}, $apis.requireAuth())

cronAdd("presenceqr_auto_close_sessions", "* * * * *", () => {
  const openSessions = $app.findRecordsByFilter(
    "seances",
    "statut = {:status}",
    "",
    1000,
    0,
    { status: "ouverte" },
  )
  const now = Date.now()
  for (const session of openSessions) {
    const endAt = Date.parse(session.getString("heure_fin"))
    const graceMs = session.getInt("delai_grace") * 60 * 1000
    if (now > endAt + graceMs) {
      session.set("statut", "cloturee")
      session.set("qr_token", "")
      session.set("qr_expires_at", "")
      $app.save(session)
    }
  }
})

routerAdd("GET", "/api/presenceqr/seances/{id}/attendance", (e) => {
  if (!e.auth || e.auth.get("role") != "enseignant") {
    throw new ForbiddenError("Seul un enseignant peut consulter cette feuille de presence.")
  }

  const session = $app.findRecordById("seances", e.request.pathValue("id"))
  if (session.get("enseignant") != e.auth.id) {
    throw new ForbiddenError("Cette seance ne vous appartient pas.")
  }

  const students = $app.findRecordsByFilter(
    "users",
    "groupe = {:groupe} && role = {:role} && actif = true",
    "name",
    1000,
    0,
    { groupe: session.get("groupe"), role: "etudiant" },
  )
  const presences = $app.findRecordsByFilter(
    "presences",
    "seance = {:seance}",
    "heure_serveur",
    1000,
    0,
    { seance: session.id },
  )
  const studentsById = {}
  for (const student of students) {
    studentsById[student.id] = student
  }

  return e.json(200, {
    seance: {
      id: session.id,
      module: session.get("module"),
      groupe: session.get("groupe"),
      statut: session.get("statut"),
      heure_debut: session.get("heure_debut"),
      seuil_retard: session.getInt("seuil_retard"),
    },
    effectif: students.length,
    presences: presences.map((presence) => {
      const student = studentsById[presence.get("etudiant")]
      return {
        id: presence.id,
        etudiant: presence.get("etudiant"),
        nom: student ? student.get("name") : "Compte indisponible",
        heure_serveur: presence.get("heure_serveur"),
        statut: presence.get("statut"),
        ajout_manuel: presence.getBool("ajout_manuel"),
      }
    }),
    etudiants: students.map((student) => ({
      id: student.id,
      nom: student.get("name"),
    })),
  })
}, $apis.requireAuth())

routerAdd("POST", "/api/presenceqr/seances/{id}/presences/manual", (e) => {
  if (!e.auth || e.auth.get("role") != "enseignant") {
    throw new ForbiddenError("Seul un enseignant peut modifier une presence manuellement.")
  }

  const body = e.requestInfo().body || {}
  const studentId = String(body.etudiant || "")
  const action = String(body.action || "")
  const sessionId = e.request.pathValue("id")
  if (!studentId || !["ajouter", "retirer"].includes(action)) {
    throw new BadRequestError("Etudiant et action valide sont obligatoires.")
  }

  const session = $app.findRecordById("seances", sessionId)
  if (session.get("enseignant") != e.auth.id) {
    throw new ForbiddenError("Cette seance ne vous appartient pas.")
  }
  const student = $app.findRecordById("users", studentId)
  if (student.get("role") != "etudiant" || student.get("groupe") != session.get("groupe")) {
    throw new BadRequestError("Cet etudiant n'appartient pas au groupe de cette seance.")
  }

  if (action == "ajouter") {
    if (!student.getBool("actif")) {
      throw new BadRequestError("Un compte etudiant actif est necessaire pour ajouter une presence.")
    }
    if (session.get("statut") != "ouverte") {
      throw new BadRequestError("L'ajout manuel est reserve aux seances ouvertes.")
    }
    if (Date.now() < Date.parse(session.getString("heure_debut"))) {
      throw new BadRequestError("L'ajout manuel n'est pas possible avant le debut de la seance.")
    }
    const graceEnd = Date.parse(session.getString("heure_fin")) + session.getInt("delai_grace") * 60 * 1000
    if (Date.now() > graceEnd) {
      session.set("statut", "cloturee")
      session.set("qr_token", "")
      session.set("qr_expires_at", "")
      $app.save(session)
      throw new BadRequestError("Le delai de grace est termine. La seance est cloturee.")
    }
    if ($app.countRecords("presences", $dbx.hashExp({ seance: sessionId, etudiant: studentId })) > 0) {
      throw new BadRequestError("Cet etudiant est deja present.")
    }

    const now = Date.now()
    const attendanceLogic = require(`${__hooks}/attendance_logic.js`)
    const status = attendanceLogic.attendanceStatus(
      now,
      Date.parse(session.getString("heure_debut")),
      session.getInt("seuil_retard"),
    )
    let result
    $app.runInTransaction((txApp) => {
      const presence = new Record(txApp.findCollectionByNameOrId("presences"))
      presence.set("seance", sessionId)
      presence.set("etudiant", studentId)
      presence.set("heure_serveur", new Date(now).toISOString())
      presence.set("statut", status)
      presence.set("ajout_manuel", true)
      txApp.save(presence)

      const audit = new Record(txApp.findCollectionByNameOrId("audit_logs"))
      audit.set("auteur", e.auth.id)
      audit.set("action", "presence_ajoutee_manuellement")
      audit.set("cible", presence.id)
      audit.set("avant", {})
      audit.set("apres", {
        seance: sessionId,
        etudiant: studentId,
        statut: status,
        heure_serveur: new Date(now).toISOString(),
      })
      txApp.save(audit)
      result = { id: presence.id, etudiant: studentId, statut: status }
    })
    return e.json(201, result)
  }

  if ($app.countRecords("presences", $dbx.hashExp({ seance: sessionId, etudiant: studentId })) == 0) {
    throw new BadRequestError("Aucune presence n'est enregistree pour cet etudiant.")
  }

  let result
  $app.runInTransaction((txApp) => {
    const presence = txApp.findFirstRecordByFilter(
      "presences",
      "seance = {:seance} && etudiant = {:etudiant}",
      { seance: sessionId, etudiant: studentId },
    )
    const before = {
      seance: presence.get("seance"),
      etudiant: presence.get("etudiant"),
      statut: presence.get("statut"),
      heure_serveur: presence.get("heure_serveur"),
      ajout_manuel: presence.getBool("ajout_manuel"),
    }
    const presenceId = presence.id
    txApp.delete(presence)

    const audit = new Record(txApp.findCollectionByNameOrId("audit_logs"))
    audit.set("auteur", e.auth.id)
    audit.set("action", "presence_retiree_manuellement")
    audit.set("cible", presenceId)
    audit.set("avant", before)
    audit.set("apres", {})
    txApp.save(audit)
    result = { id: presenceId, etudiant: studentId, retiree: true }
  })
  return e.json(200, result)
}, $apis.requireAuth())

routerAdd("GET", "/api/presenceqr/modules/{id}/summary", (e) => {
  if (!e.auth || e.auth.get("role") != "enseignant") {
    throw new ForbiddenError("Seul un enseignant peut consulter un bilan de module.")
  }

  const module = $app.findRecordById("modules", e.request.pathValue("id"))
  if (!module.getStringSlice("enseignants").includes(e.auth.id)) {
    throw new ForbiddenError("Vous n'etes pas rattache a ce module.")
  }
  const sessions = $app.findRecordsByFilter(
    "seances",
    "module = {:module} && enseignant = {:enseignant} && statut != {:statut}",
    "-date",
    1000,
    0,
    { module: module.id, enseignant: e.auth.id, statut: "brouillon" },
  )
  const studentsById = {}
  const attendanceHistoryByStudent = {}
  let sessionCount = 0
  let totalSeats = 0
  let totalPresent = 0
  let totalLate = 0

  for (const session of sessions) {
    if (session.get("statut") == "brouillon") continue
    if (Date.now() < Date.parse(session.getString("heure_debut"))) continue
    sessionCount++
    const students = $app.findRecordsByFilter(
      "users",
      "groupe = {:groupe} && role = {:role} && actif = true",
      "name",
      1000,
      0,
      { groupe: session.get("groupe"), role: "etudiant" },
    )
    const presentRecords = $app.findRecordsByFilter(
      "presences",
      "seance = {:seance}",
      "",
      1000,
      0,
      { seance: session.id },
    )
    const presentByStudent = {}
    for (const presence of presentRecords) {
      presentByStudent[presence.get("etudiant")] = presence.get("statut")
    }
    for (const student of students) {
      if (!studentsById[student.id]) {
        studentsById[student.id] = {
          id: student.id,
          nom: student.get("name"),
          groupe: session.get("groupe"),
          seances: 0,
          presences: 0,
          retards: 0,
        }
        attendanceHistoryByStudent[student.id] = []
      }
      const stats = studentsById[student.id]
      stats.seances++
      attendanceHistoryByStudent[student.id].push({
        attended: Boolean(presentByStudent[student.id]),
        heure_debut: session.getString("heure_debut"),
        heure_fin: session.getString("heure_fin"),
      })
      totalSeats++
      if (presentByStudent[student.id]) {
        stats.presences++
        totalPresent++
        if (presentByStudent[student.id] == "retard") {
          stats.retards++
          totalLate++
        }
      }
    }
  }

  const groupNames = {}
  const attendanceLogic = require(`${__hooks}/attendance_logic.js`)
  const result = Object.values(studentsById).map((stats) => {
    if (!groupNames[stats.groupe]) {
      groupNames[stats.groupe] = $app.findRecordById("groupes", stats.groupe).get("nom")
    }
    return {
      ...stats,
      groupe: groupNames[stats.groupe],
      taux: attendanceLogic.calculateAttendanceRate(stats.presences, stats.seances),
      descripteurs_ia: attendanceLogic.buildAttendanceDescriptors(
        attendanceHistoryByStudent[stats.id],
      ),
    }
  })
  return e.json(200, {
    module: { id: module.id, nom: module.get("nom"), code: module.get("code") },
    seances: sessionCount,
    effectifTotal: totalSeats,
    presences: totalPresent,
    retards: totalLate,
    taux: attendanceLogic.calculateAttendanceRate(totalPresent, totalSeats),
    etudiants: result,
  })
}, $apis.requireAuth())

routerAdd("GET", "/api/presenceqr/seances/{id}/watchlist", (e) => {
  if (!e.auth || e.auth.get("role") != "enseignant") {
    throw new ForbiddenError("Seul un enseignant peut consulter la liste a surveiller.")
  }

  const session = $app.findRecordById("seances", e.request.pathValue("id"))
  if (session.get("enseignant") != e.auth.id) {
    throw new ForbiddenError("Cette seance ne vous appartient pas.")
  }
  if (session.get("statut") == "cloturee" || Date.now() >= Date.parse(session.getString("heure_debut"))) {
    throw new BadRequestError("La liste a surveiller est disponible avant le debut de la seance.")
  }

  const previousSessions = $app.findRecordsByFilter(
    "seances",
    "module = {:module} && groupe = {:groupe} && statut != {:brouillon} && heure_fin < {:start}",
    "-heure_debut",
    1000,
    0,
    {
      module: session.get("module"),
      groupe: session.get("groupe"),
      brouillon: "brouillon",
      start: session.getString("heure_debut"),
    },
  )
  const presenceBySession = {}
  for (const previousSession of previousSessions) {
    const records = $app.findRecordsByFilter(
      "presences",
      "seance = {:seance}",
      "",
      1000,
      0,
      { seance: previousSession.id },
    )
    presenceBySession[previousSession.id] = {}
    for (const presence of records) {
      presenceBySession[previousSession.id][presence.get("etudiant")] = true
    }
  }

  const students = $app.findRecordsByFilter(
    "users",
    "groupe = {:groupe} && role = {:role} && actif = true",
    "name",
    1000,
    0,
    { groupe: session.get("groupe"), role: "etudiant" },
  )
  const logic = require(`${__hooks}/attendance_logic.js`)
  const startAt = new Date(session.getString("heure_debut"))
  const startHour = startAt.getUTCHours() + startAt.getUTCMinutes() / 60
  const endAt = new Date(session.getString("heure_fin"))
  const sessionSlot = {
    heure_debut: session.getString("heure_debut"),
    heure_fin: session.getString("heure_fin"),
  }

  return e.json(200, {
    seance: session.id,
    etudiants: students.map((student) => {
      const history = previousSessions.map((previousSession) => ({
        attended: Boolean(presenceBySession[previousSession.id][student.id]),
        heure_debut: previousSession.getString("heure_debut"),
        heure_fin: previousSession.getString("heure_fin"),
      }))
      const descriptors = logic.buildAttendanceDescriptors(history, sessionSlot)
      return {
        id: student.id,
        nom: student.get("name"),
        descripteurs: descriptors,
        features: {
          recent_attendance_rate: descriptors.taux_presence_recent.valeur / 100,
          consecutive_absences: Math.min(descriptors.absences_consecutives.valeur, 5) / 5,
          session_start_hour: startHour / 23,
        },
        creneau_fin_utc: endAt.toISOString(),
      }
    }),
  })
}, $apis.requireAuth())

routerAdd("GET", "/api/presenceqr/justifications/eligible", (e) => {
  if (!e.auth || e.auth.get("role") != "etudiant" || !e.auth.getBool("actif")) {
    throw new ForbiddenError("Un compte etudiant actif est necessaire.")
  }
  const sessions = $app.findRecordsByFilter(
    "seances",
    "groupe = {:groupe}",
    "-date",
    1000,
    0,
    { groupe: e.auth.get("groupe") },
  )
  const eligible = []
  for (const session of sessions) {
    const endAt = Date.parse(session.getString("heure_fin"))
    const graceEnd = endAt + session.getInt("delai_grace") * 60 * 1000
    if (session.get("statut") == "brouillon") continue
    if (Date.now() <= graceEnd) continue
    if ($app.countRecords("presences", $dbx.hashExp({ seance: session.id, etudiant: e.auth.id })) > 0) continue
    if ($app.countRecords("justifications", $dbx.hashExp({ seance: session.id, etudiant: e.auth.id })) > 0) continue
    const module = $app.findRecordById("modules", session.get("module"))
    const group = $app.findRecordById("groupes", session.get("groupe"))
    eligible.push({
      seance: session.id,
      module: module.get("nom"),
      groupe: group.get("nom"),
      heure_debut: session.get("heure_debut"),
      heure_fin: session.get("heure_fin"),
    })
  }
  return e.json(200, eligible)
}, $apis.requireAuth())

routerAdd("POST", "/api/presenceqr/justifications", (e) => {
  if (!e.auth || e.auth.get("role") != "etudiant" || !e.auth.getBool("actif")) {
    throw new ForbiddenError("Un compte etudiant actif est necessaire.")
  }
  const body = e.requestInfo().body || {}
  const sessionId = String(body.seance || "")
  const reason = String(body.motif || "").trim()
  if (!sessionId || !reason || reason.length > 2000) {
    throw new BadRequestError("Seance et motif (2 000 caracteres maximum) sont obligatoires.")
  }
  const session = $app.findRecordById("seances", sessionId)
  if (session.get("groupe") != e.auth.get("groupe")) {
    throw new ForbiddenError("Cette seance n'appartient pas a votre groupe.")
  }
  if (session.get("statut") == "brouillon") {
    throw new BadRequestError("Une justification est impossible pour une seance qui n'a pas ete ouverte.")
  }
  const graceEnd = Date.parse(session.getString("heure_fin")) + session.getInt("delai_grace") * 60 * 1000
  if (Date.now() <= graceEnd) {
    throw new BadRequestError("Une justification est possible apres la fin du delai de grace.")
  }
  if ($app.countRecords("presences", $dbx.hashExp({ seance: sessionId, etudiant: e.auth.id })) > 0) {
    throw new BadRequestError("Une presence existe deja pour cette seance.")
  }
  if ($app.countRecords("justifications", $dbx.hashExp({ seance: sessionId, etudiant: e.auth.id })) > 0) {
    throw new BadRequestError("Une justification a deja ete envoyee pour cette seance.")
  }

  const justification = new Record($app.findCollectionByNameOrId("justifications"))
  justification.set("seance", sessionId)
  justification.set("etudiant", e.auth.id)
  justification.set("motif", reason)
  justification.set("statut", "en_attente")
  justification.set("commentaire", "")
  $app.save(justification)
  return e.json(201, { id: justification.id, statut: justification.get("statut") })
}, $apis.requireAuth())

routerAdd("GET", "/api/presenceqr/student/justifications", (e) => {
  if (!e.auth || e.auth.get("role") != "etudiant" || !e.auth.getBool("actif")) {
    throw new ForbiddenError("Un compte etudiant actif est necessaire.")
  }
  const sessions = $app.findRecordsByFilter(
    "seances",
    "groupe = {:groupe}",
    "-date",
    1000,
    0,
    { groupe: e.auth.get("groupe") },
  )
  const result = []
  for (const session of sessions) {
    const records = $app.findRecordsByFilter(
      "justifications",
      "seance = {:seance}",
      "",
      100,
      0,
      { seance: session.id },
    )
    for (const record of records) {
      if (record.get("etudiant") != e.auth.id) continue
      const module = $app.findRecordById("modules", session.get("module"))
      result.push({
        id: record.id,
        seance: session.id,
        module: module.get("nom"),
        heure_debut: session.get("heure_debut"),
        statut: record.get("statut"),
        commentaire: record.get("commentaire"),
      })
    }
  }
  return e.json(200, result)
}, $apis.requireAuth())

routerAdd("GET", "/api/presenceqr/teacher/justifications", (e) => {
  if (!e.auth || e.auth.get("role") != "enseignant") {
    throw new ForbiddenError("Seul un enseignant peut consulter les justifications.")
  }

  const ownedSessions = $app.findRecordsByFilter(
    "seances",
    "enseignant = {:enseignant}",
    "",
    1000,
    0,
    { enseignant: e.auth.id },
  )
  const pending = []
  for (const session of ownedSessions) {
    const records = $app.findRecordsByFilter(
      "justifications",
      "seance = {:seance}",
      "",
      500,
      0,
      { seance: session.id },
    )
    const module = $app.findRecordById("modules", session.get("module"))
    for (const record of records) {
      if (record.get("statut") != "en_attente") continue
      const student = $app.findRecordById("users", record.get("etudiant"))
      pending.push({
        id: record.id,
        seance: session.id,
        etudiant: record.get("etudiant"),
        nom: student.get("name"),
        module: module.get("nom"),
        heure_debut: session.get("heure_debut"),
        motif: record.get("motif"),
      })
    }
  }
  return e.json(200, pending)
}, $apis.requireAuth())

routerAdd("POST", "/api/presenceqr/justifications/{id}/decision", (e) => {
  if (!e.auth || e.auth.get("role") != "enseignant") {
    throw new ForbiddenError("Seul un enseignant peut traiter une justification.")
  }
  const body = e.requestInfo().body || {}
  const status = String(body.statut || "")
  const comment = String(body.commentaire || "").trim()
  if (!["accepte", "refuse"].includes(status) || comment.length > 2000) {
    throw new BadRequestError("Decision invalide ou commentaire trop long.")
  }

  const recordId = e.request.pathValue("id")
  const record = $app.findRecordById("justifications", recordId)
  const session = $app.findRecordById("seances", record.get("seance"))
  if (session.get("enseignant") != e.auth.id) {
    throw new ForbiddenError("Cette seance ne vous appartient pas.")
  }
  if (record.get("statut") != "en_attente") {
    throw new BadRequestError("Cette justification a deja ete traitee.")
  }

  let result
  $app.runInTransaction((txApp) => {
    const justification = txApp.findRecordById("justifications", recordId)
    const before = {
      statut: justification.get("statut"),
      commentaire: justification.get("commentaire"),
    }
    justification.set("statut", status)
    justification.set("commentaire", comment)
    txApp.save(justification)

    const audit = new Record(txApp.findCollectionByNameOrId("audit_logs"))
    audit.set("auteur", e.auth.id)
    audit.set("action", "justification_traitee")
    audit.set("cible", justification.id)
    audit.set("avant", before)
    audit.set("apres", { statut: status, commentaire: comment })
    txApp.save(audit)
    result = { id: justification.id, statut: status, commentaire: comment }
  })
  return e.json(200, result)
}, $apis.requireAuth())
