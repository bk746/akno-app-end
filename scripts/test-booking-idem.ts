/* Point 4 · la nouvelle tentative de réservation de la réceptionniste est idempotente :
   même créneau + même client => le RDV déjà créé est confirmé, pas « créneau pris ». Base simulée en mémoire. */
process.env.VITE_SUPABASE_URL = "http://127.0.0.1:9"
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake"

let ok = 0, ko = 0
const check = (name: string, cond: boolean, extra?: unknown) => { if (cond) { ok++; console.log("✓", name) } else { ko++; console.log("✘", name, extra ?? "") } }

type Row = Record<string, any>
const tables: Record<string, Row[]> = { artisans: [], appointments: [] }
let seq = 0
function fakeDb() {
  return {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = []
      let op: "select" | "insert" | "delete" | "update" = "select"
      let payload: Row | null = null
      let single = false
      const run = () => {
        const rows = tables[table] || (tables[table] = [])
        if (op === "insert") {
          const r = { id: "appt-" + (++seq), created_at: new Date().toISOString(), status: null, ...payload }
          rows.push(r)
          return { data: single ? { id: r.id } : [{ id: r.id }], error: null }
        }
        const hit = rows.filter(r => filters.every(f => f(r)))
        if (op === "delete") { tables[table] = rows.filter(r => !hit.includes(r)); return { data: null, error: null } }
        if (op === "update") { hit.forEach(r => Object.assign(r, payload)); return { data: null, error: null } }
        return { data: single ? (hit[0] ? { ...hit[0] } : null) : hit.map(r => ({ ...r })), error: null }
      }
      const q: any = {
        select() { return q },
        insert(p: Row) { op = "insert"; payload = p; return q },
        delete() { op = "delete"; return q },
        update(p: Row) { op = "update"; payload = p; return q },
        eq(c: string, v: any) { filters.push(r => r[c] === v); return q },
        gte(c: string, v: string) { filters.push(r => new Date(r[c]).getTime() >= new Date(v).getTime()); return q },
        lte(c: string, v: string) { filters.push(r => new Date(r[c]).getTime() <= new Date(v).getTime()); return q },
        gt(c: string, v: string) { filters.push(r => new Date(r[c]).getTime() > new Date(v).getTime()); return q },
        lt(c: string, v: string) { filters.push(r => new Date(r[c]).getTime() < new Date(v).getTime()); return q },
        limit() { return q },
        order() { return q },
        maybeSingle() { single = true; return q },
        single() { single = true; return q },
        then(res: any, rej: any) { return Promise.resolve().then(run).then(res, rej) },
      }
      return q
    },
  } as any
}

const { internalBook } = await import("../api/booking")

const A = "artisan-1"
const horaires = Object.fromEntries(["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"].map(d => [d, ["08:00", "19:00"]]))
// Prochain mardi dans au moins 3 jours
const day = new Date(Date.now() + 3 * 86400_000)
while (day.getUTCDay() !== 2) day.setUTCDate(day.getUTCDate() + 1)
const DATE = day.toISOString().slice(0, 10)
const reset = () => { tables.artisans = [{ id: A, horaires, reception_config: null }]; tables.appointments = [] }
const active = () => tables.appointments.filter(r => r.status !== "annule")
const book = (extra: Row) => internalBook(fakeDb(), A, { date: DATE, heure: "10:00", source: "reception", ...extra } as any) as Promise<Row>

// 1. Première réservation, puis nouvelle tentative identique (téléphone au format +33 vs 0)
reset()
let r1 = await book({ client: "Paul Martin", telephone: "0612345678" })
check("1re réservation créée", r1.ok === true && active().length === 1, r1)
let r2 = await book({ prenom: undefined, client: "Paul Martin", telephone: "+33612345678" })
check("nouvelle tentative même client/créneau : confirmée (pas « pris »)", r2.ok === true && r2.idempotent === true, r2)
check("nouvelle tentative : même RDV renvoyé", r2.appointment_id === r1.appointment_id, r2)
check("nouvelle tentative : aucun doublon en base", active().length === 1, active())
check("confirmation formulée comme un succès", /^Rendez-vous confirmé .* pour Paul Martin\.$/.test(String(r2.confirmation)), r2.confirmation)

// 2. Même créneau, autre client : toujours refusé « pris »
let r3 = await book({ client: "Julie Durand", telephone: "0698765432" })
check("même créneau, autre client : refusé « pris »", r3.ok === false && r3.reason === "taken", r3)
check("autre client : pas de RDV ajouté", active().length === 1, active())

// 3. Même client, nom sans téléphone (reconnaissance par le nom, accents ignorés)
reset()
r1 = await book({ client: "Léa Moreau" })
r2 = await book({ client: "lea moreau" })
check("même nom sans téléphone : confirmée", r1.ok && r2.ok === true && r2.idempotent === true && active().length === 1, r2)

// 4. « Client » générique sans téléphone : pas de rapprochement
reset()
r1 = await book({ client: "Client" })
r2 = await book({ client: "Client" })
check("« Client » générique : 2e demande refusée « pris » (pas de faux rapprochement)", r1.ok && r2.ok === false && r2.reason === "taken", r2)

// 5. Hors réception (agenda de l'app) : comportement inchangé
reset()
r1 = await book({ client: "Paul Martin", telephone: "0612345678", source: "akno" })
r2 = await book({ client: "Paul Martin", telephone: "0612345678", source: "akno" })
check("source app : 2e réservation toujours refusée « pris »", r1.ok && r2.ok === false && r2.reason === "taken", r2)

// 6. RDV annulé entre-temps : la nouvelle tentative recrée
reset()
r1 = await book({ client: "Paul Martin", telephone: "0612345678" })
tables.appointments[0].status = "annule"
r2 = await book({ client: "Paul Martin", telephone: "0612345678" })
check("RDV annulé : nouvelle réservation créée", r2.ok === true && !r2.idempotent && active().length === 1 && active()[0].id !== r1.appointment_id, r2)

console.log(ok + " OK, " + ko + " KO")
process.exit(ko ? 1 : 0)
