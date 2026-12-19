import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import PocketBase from 'pocketbase'
import { startPocketBase } from './pocketbase-fixture.js'

let fixture
let superuser
let admin
let teacher
let otherTeacher
let student
let otherStudent
let group
let otherGroup
let module
let otherModule
let session
let otherSession
let manualSession
let closedSession
let submissionSession
let upcomingSession
let seededPresence
let seededJustification

const password = 'Test-only-Password-93!'

async function createUser(email, role, groupId = '') {
  return superuser.collection('users').create({
    email,
    password,
    passwordConfirm: password,
    name: email.split('@')[0],
    role,
    groupe: groupId,
    actif: true,
    must_change_password: false,
  })
}

async function authenticate(email) {
  const client = new PocketBase(fixture.url)
  await client.collection('users').authWithPassword(email, password)
  return client
}

async function expectDenied(operation) {
  await assert.rejects(operation)
}

function sessionData(overrides = {}) {
  const now = Date.now()
  return {
    module: module.id,
    groupe: group.id,
    enseignant: teacher.authStore.model.id,
    date: new Date(now).toISOString(),
    heure_debut: new Date(now - 60_000).toISOString(),
    heure_fin: new Date(now + 3_600_000).toISOString(),
    delai_grace: 30,
    seuil_retard: 10,
    statut: 'ouverte',
    code_court: `C${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    qr_token: 'test-qr-token',
    qr_expires_at: new Date(now + 300_000).toISOString(),
    ...overrides,
  }
}

before(async () => {
  fixture = await startPocketBase()
  superuser = new PocketBase(fixture.url)
  await superuser.collection('_superusers').authWithPassword(
    fixture.superuserEmail,
    fixture.superuserPassword,
  )

  group = await superuser.collection('groupes').create({ nom: 'Groupe A' })
  otherGroup = await superuser.collection('groupes').create({ nom: 'Groupe B' })
  admin = await createUser('admin@app.local', 'administrateur')
  const teacherUser = await createUser('teacher@app.local', 'enseignant', group.id)
  const otherTeacherUser = await createUser('other-teacher@app.local', 'enseignant', otherGroup.id)
  const studentUser = await createUser('student@app.local', 'etudiant', group.id)
  const otherStudentUser = await createUser('other-student@app.local', 'etudiant', otherGroup.id)

  module = await superuser.collection('modules').create({
    nom: 'Module A',
    code: 'MOD-A',
    enseignants: [teacherUser.id],
  })
  otherModule = await superuser.collection('modules').create({
    nom: 'Module B',
    code: 'MOD-B',
    enseignants: [otherTeacherUser.id],
  })

  teacher = await authenticate(teacherUser.email)
  otherTeacher = await authenticate(otherTeacherUser.email)
  student = await authenticate(studentUser.email)
  otherStudent = await authenticate(otherStudentUser.email)
  const adminClient = new PocketBase(fixture.url)
  await adminClient.collection('users').authWithPassword(admin.email, password)
  admin = adminClient

  session = await superuser.collection('seances').create(sessionData())
  otherSession = await superuser.collection('seances').create(sessionData({
    module: otherModule.id,
    groupe: otherGroup.id,
    enseignant: otherTeacher.authStore.model.id,
    code_court: 'OTHER1',
  }))
  manualSession = await superuser.collection('seances').create(sessionData({
    code_court: 'MANUAL1',
    qr_token: '',
    qr_expires_at: '',
  }))
  const now = Date.now()
  closedSession = await superuser.collection('seances').create(sessionData({
    date: new Date(now - 7_200_000).toISOString(),
    heure_debut: new Date(now - 7_200_000).toISOString(),
    heure_fin: new Date(now - 3_600_000).toISOString(),
    delai_grace: 0,
    statut: 'cloturee',
    code_court: 'CLOSED1',
    qr_token: '',
    qr_expires_at: '',
  }))
  submissionSession = await superuser.collection('seances').create(sessionData({
    date: new Date(now - 7_200_000).toISOString(),
    heure_debut: new Date(now - 7_200_000).toISOString(),
    heure_fin: new Date(now - 3_600_000).toISOString(),
    delai_grace: 0,
    statut: 'cloturee',
    code_court: 'SUBMIT1',
    qr_token: '',
    qr_expires_at: '',
  }))
  upcomingSession = await superuser.collection('seances').create(sessionData({
    date: new Date(now + 3_600_000).toISOString(),
    heure_debut: new Date(now + 3_600_000).toISOString(),
    heure_fin: new Date(now + 7_200_000).toISOString(),
    statut: 'brouillon',
    code_court: 'UPCOMING',
    qr_token: '',
    qr_expires_at: '',
  }))
  seededPresence = await superuser.collection('presences').create({
    seance: session.id,
    etudiant: student.authStore.model.id,
    heure_serveur: new Date().toISOString(),
    statut: 'present',
    ajout_manuel: false,
  })
  seededJustification = await superuser.collection('justifications').create({
    seance: closedSession.id,
    etudiant: student.authStore.model.id,
    motif: 'Justificatif de test',
    statut: 'en_attente',
    commentaire: '',
  })
  await superuser.collection('audit_logs').create({
    auteur: teacher.authStore.model.id,
    action: 'seed_test',
    cible: seededPresence.id,
    avant: {},
    apres: {},
  })
})

after(async () => {
  if (fixture) await fixture.stop()
})

test('groupes and modules enforce list/read/create/update/delete rules', async (t) => {
  for (const [collection, sample, label] of [
    ['groupes', group, 'groupe'],
    ['modules', module, 'module'],
  ]) {
    await t.test(`${label}: list and read require an authenticated user`, async () => {
      assert.ok((await student.collection(collection).getFullList()).length > 0)
      assert.ok(await student.collection(collection).getOne(sample.id))
      assert.deepEqual(await new PocketBase(fixture.url).collection(collection).getFullList(), [])
      await expectDenied(() => new PocketBase(fixture.url).collection(collection).getOne(sample.id))
    })

    await t.test(`${label}: only an administrator can create, update, and delete`, async () => {
      const payload = collection === 'groupes'
        ? { nom: 'Groupe temporaire' }
        : { nom: 'Module temporaire', code: 'MOD-TEMP', enseignants: [] }
      const created = await admin.collection(collection).create(payload)
      await expectDenied(() => teacher.collection(collection).create({
        ...payload,
        nom: 'Creation refusee',
        ...(collection === 'modules' ? { code: 'MOD-DENIED' } : {}),
      }))
      await admin.collection(collection).update(created.id, {
        nom: `${payload.nom} modifie`,
      })
      await expectDenied(() => student.collection(collection).update(created.id, {
        nom: 'Modification refusee',
      }))
      await expectDenied(() => teacher.collection(collection).delete(created.id))
      await admin.collection(collection).delete(created.id)
    })
  }
})

test('users restrict discovery and account mutations', async (t) => {
  const studentId = student.authStore.model.id
  const otherStudentId = otherStudent.authStore.model.id

  await t.test('list/read return only self to a student and allow administrators', async () => {
    const listed = await student.collection('users').getFullList()
    assert.deepEqual(listed.map((record) => record.id), [studentId])
    assert.ok((await admin.collection('users').getFullList()).length >= 5)
    assert.ok(await student.collection('users').getOne(studentId))
    await expectDenied(() => student.collection('users').getOne(otherStudentId))
  })

  await t.test('creation is only available through the administrator import route', async () => {
    await expectDenied(() => admin.collection('users').create({
      email: 'direct-create@app.local',
      password,
      passwordConfirm: password,
      name: 'Direct creation',
      role: 'etudiant',
      groupe: group.id,
      actif: true,
      must_change_password: false,
    }))
    await expectDenied(() => teacher.send('/api/presenceqr/users/import', {
      method: 'POST',
      body: { rows: [] },
    }))
    const result = await admin.send('/api/presenceqr/users/import', {
      method: 'POST',
      body: {
        rows: [{
          name: 'Imported Student',
          email: 'imported@app.local',
          groupe: 'Groupe A',
          role: 'etudiant',
        }],
      },
    })
    assert.equal(result.created.length, 1)
  })

  await t.test('self-update cannot change role, group, or active status; administrator can delete', async () => {
    const changed = await student.collection('users').update(studentId, {
      name: 'Updated Student',
      role: 'administrateur',
      groupe: otherGroup.id,
      actif: false,
    })
    assert.equal(changed.role, 'etudiant')
    assert.equal(changed.groupe, group.id)
    assert.equal(changed.actif, true)
    await expectDenied(() => student.collection('users').update(otherStudentId, {
      name: 'Unauthorized',
    }))
    await expectDenied(() => student.collection('users').delete(otherStudentId))
    const listedUsers = await admin.collection('users').getFullList()
    const imported = listedUsers.find((record) => record.name === 'Imported Student')
    assert.ok(imported)
    await admin.collection('users').delete(imported.id)
  })
})

test('sessions are scoped to assigned teachers and groups', async (t) => {
  await t.test('list/read expose only sessions visible to the authenticated user', async () => {
    const teacherSessions = await teacher.collection('seances').getFullList()
    assert.ok(teacherSessions.some((record) => record.id === session.id))
    assert.ok(!teacherSessions.some((record) => record.id === otherSession.id))
    assert.ok(await student.collection('seances').getOne(session.id))
    await expectDenied(() => otherStudent.collection('seances').getOne(session.id))
  })

  await t.test('direct create/update are locked; only administrator can delete', async () => {
    await expectDenied(() => teacher.collection('seances').create(sessionData({
      code_court: 'CREATE1',
    })))
    await expectDenied(() => teacher.collection('seances').update(session.id, {
      delai_grace: 45,
    }))
    await expectDenied(() => admin.collection('seances').update(session.id, {
      delai_grace: 50,
    }))
    await expectDenied(() => teacher.collection('seances').delete(session.id))
    const temporary = await superuser.collection('seances').create(sessionData({
      code_court: 'DELETE1',
    }))
    await admin.collection('seances').delete(temporary.id)
  })

  await t.test('the creation route checks teacher-module assignment', async () => {
    const now = Date.now()
    const payload = {
      module: module.id,
      groupe: group.id,
      date: new Date(now).toISOString(),
      heure_debut: new Date(now + 60_000).toISOString(),
      heure_fin: new Date(now + 3_600_000).toISOString(),
      delai_grace: 10,
      seuil_retard: 5,
    }
    const created = await teacher.send('/api/presenceqr/seances', {
      method: 'POST',
      body: payload,
    })
    assert.ok(created.id)
    await expectDenied(() => otherTeacher.send('/api/presenceqr/seances', {
      method: 'POST',
      body: payload,
    }))
  })

  await t.test('module summaries provide justified attendance descriptors', async () => {
    const summary = await teacher.send(`/api/presenceqr/modules/${module.id}/summary`)
    const studentSummary = summary.etudiants.find((item) => item.id === student.authStore.model.id)
    assert.ok(studentSummary)
    assert.equal(typeof studentSummary.descripteurs_ia.taux_presence_recent.valeur, 'number')
    assert.ok(studentSummary.descripteurs_ia.taux_presence_recent.justification)
    assert.equal(typeof studentSummary.descripteurs_ia.absences_consecutives.valeur, 'number')
    assert.ok(studentSummary.descripteurs_ia.absences_consecutives.justification)
    assert.ok(studentSummary.descripteurs_ia.creneau_horaire.valeur.debut)
    assert.ok(studentSummary.descripteurs_ia.creneau_horaire.justification)
  })

  await t.test('QR renewal and closure are limited to the session owner', async () => {
    const qr = await teacher.send(`/api/presenceqr/seances/${session.id}/qr`, {
      method: 'POST',
    })
    assert.ok(qr.token)
    await expectDenied(() => otherTeacher.send(`/api/presenceqr/seances/${session.id}/qr`, {
      method: 'POST',
    }))
    const closed = await teacher.send(`/api/presenceqr/seances/${session.id}/close`, {
      method: 'POST',
    })
    assert.equal(closed.statut, 'cloturee')
    await expectDenied(() => teacher.send(`/api/presenceqr/seances/${otherSession.id}/close`, {
      method: 'POST',
    }))
  })

  await t.test('watchlist returns only the owner group and denies student/other-teacher access', async () => {
    const watchlist = await teacher.send(
      `/api/presenceqr/seances/${upcomingSession.id}/watchlist`,
    )
    assert.ok(watchlist.etudiants.some((item) => item.id === student.authStore.model.id))
    assert.ok(!watchlist.etudiants.some((item) => item.id === otherStudent.authStore.model.id))
    assert.equal(typeof watchlist.etudiants[0].features.recent_attendance_rate, 'number')
    await expectDenied(() => student.send(
      `/api/presenceqr/seances/${upcomingSession.id}/watchlist`,
    ))
    await expectDenied(() => otherTeacher.send(
      `/api/presenceqr/seances/${upcomingSession.id}/watchlist`,
    ))
    await expectDenied(() => teacher.send(
      `/api/presenceqr/seances/${closedSession.id}/watchlist`,
    ))
  })
})

test('presence reads are scoped and writes use audited server routes', async (t) => {
  await t.test('list/read expose only the student own presence or a teacher-owned session', async () => {
    assert.ok((await teacher.collection('presences').getFullList())
      .some((record) => record.id === seededPresence.id))
    assert.ok((await student.collection('presences').getFullList())
      .some((record) => record.id === seededPresence.id))
    assert.ok(!(await otherStudent.collection('presences').getFullList())
      .some((record) => record.id === seededPresence.id))
    await expectDenied(() => otherStudent.collection('presences').getOne(seededPresence.id))
  })

  await t.test('direct create/update/delete are locked; check-in and manual add/remove are authorized', async () => {
    const studentId = student.authStore.model.id
    const presencePayload = {
      seance: manualSession.id,
      etudiant: studentId,
      heure_serveur: new Date().toISOString(),
      statut: 'present',
      ajout_manuel: false,
    }
    await expectDenied(() => student.collection('presences').create(presencePayload))
    await expectDenied(() => admin.collection('presences').update(seededPresence.id, {
      statut: 'retard',
    }))
    await expectDenied(() => admin.collection('presences').delete(seededPresence.id))

    const manualPath = `/api/presenceqr/seances/${manualSession.id}/presences/manual`
    await expectDenied(() => otherTeacher.send(manualPath, {
      method: 'POST',
      body: { etudiant: studentId, action: 'ajouter' },
    }))
    const added = await teacher.send(manualPath, {
      method: 'POST',
      body: { etudiant: studentId, action: 'ajouter' },
    })
    assert.ok(added.id)
    const removed = await teacher.send(manualPath, {
      method: 'POST',
      body: { etudiant: studentId, action: 'retirer' },
    })
    assert.equal(removed.retiree, true)

    const checkIn = await student.send('/api/presenceqr/attendance/check-in', {
      method: 'POST',
      body: { code: manualSession.code_court },
    })
    assert.equal(checkIn.statut, 'present')
    await expectDenied(() => otherStudent.send('/api/presenceqr/attendance/check-in', {
      method: 'POST',
      body: { code: manualSession.code_court },
    }))
  })
})

test('justifications use owner-scoped reads and audited decision routes', async (t) => {
  await t.test('list/read expose a justification only to its student or session teacher', async () => {
    assert.ok((await student.collection('justifications').getFullList())
      .some((record) => record.id === seededJustification.id))
    assert.ok(await teacher.collection('justifications').getOne(seededJustification.id))
    await expectDenied(() => otherStudent.collection('justifications').getOne(seededJustification.id))
  })

  await t.test('direct CRUD is locked; student submission and owner decision are allowed', async () => {
    await expectDenied(() => student.collection('justifications').create({
      seance: submissionSession.id,
      etudiant: student.authStore.model.id,
      motif: 'Direct request must fail',
      statut: 'en_attente',
    }))
    const created = await student.send('/api/presenceqr/justifications', {
      method: 'POST',
      body: { seance: submissionSession.id, motif: 'Absence justifiee par test.' },
    })
    await expectDenied(() => otherStudent.send('/api/presenceqr/justifications', {
      method: 'POST',
      body: { seance: submissionSession.id, motif: 'Mauvais groupe.' },
    }))
    await expectDenied(() => otherTeacher.send(
      `/api/presenceqr/justifications/${created.id}/decision`,
      { method: 'POST', body: { statut: 'accepte', commentaire: 'Refuse.' } },
    ))
    const decision = await teacher.send(
      `/api/presenceqr/justifications/${created.id}/decision`,
      { method: 'POST', body: { statut: 'accepte', commentaire: 'Valide.' } },
    )
    assert.equal(decision.statut, 'accepte')
    await expectDenied(() => admin.collection('justifications').update(seededJustification.id, {
      statut: 'accepte',
    }))
    await expectDenied(() => admin.collection('justifications').delete(seededJustification.id))
  })
})

test('audit logs are administrator-readable and cannot be changed through collection CRUD', async (t) => {
  await t.test('list/read are administrator-only', async () => {
    const logs = await admin.collection('audit_logs').getFullList()
    assert.ok(logs.some((record) => record.cible === seededPresence.id))
    assert.deepEqual(await teacher.collection('audit_logs').getFullList(), [])
    await expectDenied(() => teacher.collection('audit_logs').getOne(logs[0].id))
  })

  await t.test('create/update/delete are denied even to an application administrator', async () => {
    const payload = {
      auteur: teacher.authStore.model.id,
      action: 'forbidden_direct_write',
      cible: 'test',
      avant: {},
      apres: {},
    }
    const logId = (await admin.collection('audit_logs').getFullList())[0].id
    await expectDenied(() => admin.collection('audit_logs').create(payload))
    await expectDenied(() => admin.collection('audit_logs').update(logId, { action: 'changed' }))
    await expectDenied(() => admin.collection('audit_logs').delete(logId))
    const logs = await admin.collection('audit_logs').getFullList()
    assert.ok(logs.some((record) => record.action === 'presence_ajoutee_manuellement'))
    assert.ok(logs.some((record) => record.action === 'justification_traitee'))
  })
})

test('PocketBase rate limits short-code attempts to 20/minute and login to 10/5 minutes', async (t) => {
  const rateFixture = await startPocketBase()
  try {
    const superClient = new PocketBase(rateFixture.url)
    await superClient.collection('_superusers').authWithPassword(
      rateFixture.superuserEmail,
      rateFixture.superuserPassword,
    )
    const groupRecord = await superClient.collection('groupes').create({ nom: 'Rate Group' })
    const user = await superClient.collection('users').create({
      email: 'rate-student@app.local',
      password,
      passwordConfirm: password,
      name: 'Rate Student',
      role: 'etudiant',
      groupe: groupRecord.id,
      actif: true,
      must_change_password: false,
    })
    const studentClient = new PocketBase(rateFixture.url)
    await studentClient.collection('users').authWithPassword(user.email, password)

    await t.test('the 21st authenticated check-in request is rejected', async () => {
      let limitedResponse
      for (let index = 0; index < 21; index++) {
        const response = await fetch(`${rateFixture.url}/api/presenceqr/attendance/check-in`, {
          method: 'POST',
          headers: {
            Authorization: studentClient.authStore.token,
            'Content-Type': 'application/json',
          },
          body: '{}',
        })
        if (response.status === 429) limitedResponse = response
        else assert.notEqual(response.status, 429, `request ${index + 1} was unexpectedly throttled`)
      }
      assert.ok(limitedResponse)
    })
  } finally {
    await rateFixture.stop()
  }

  const loginFixture = await startPocketBase()
  try {
    await t.test('the 11th guest login request is rejected', async () => {
      let limitedResponse
      for (let index = 0; index < 11; index++) {
        const response = await fetch(`${loginFixture.url}/api/collections/users/auth-with-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identity: 'missing@app.local', password: 'wrong-password' }),
        })
        if (response.status === 429) limitedResponse = response
        else assert.notEqual(response.status, 429, `request ${index + 1} was unexpectedly throttled`)
      }
      assert.ok(limitedResponse)
    })
  } finally {
    await loginFixture.stop()
  }
})
