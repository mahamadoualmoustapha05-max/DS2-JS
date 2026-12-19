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
