// coal Hub – Logbuch aus GitHub: Nach jedem Push meldet eine GitHub Action Repository und Commit-Bereich.
// Die Funktion glaubt der Meldung nicht, sondern holt die Commits selbst bei GitHub (öffentliche API) und
// schreibt pro Projekt und Tag genau einen Logbuch-Eintrag (source = 'github', ohne Minuten).
// Nur Repositories, die in einem Projekt als GitHub-Link eingetragen sind, werden angenommen.
// Optionales Secret GITHUB_TOKEN (nur Lesen) für private Repositories und mehr API-Anfragen.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const TZ = "Europe/Berlin";
const berlinDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
/** Beginn eines Berliner Tages als UTC-Zeitpunkt. */
function dayStartUtc(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const f = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const off = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - guess;
  return new Date(guess - off);
}

async function gh(path: string) {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "coal-hub" };
  const tok = Deno.env.get("GITHUB_TOKEN");
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const r = await fetch(`https://api.github.com${path}`, { headers });
  if (!r.ok) throw new Error(`GitHub ${r.status} für ${path}`);
  return r.json();
}
const firstLine = (s: string) => (s || "").split("\n")[0].trim();
/** Merge-Commits und reine Versions-/Cache-Zeilen sagen im Logbuch wenig. */
const useful = (m: string) => m && !/^Merge (pull request|branch)/i.test(m);

function summarize(msgs: string[]) {
  const n = msgs.length;
  let text = `${n} ${n === 1 ? "Commit" : "Commits"}: `;
  const parts: string[] = [];
  for (const m of msgs) {
    const short = m.length > 90 ? m.slice(0, 87).trimEnd() + "…" : m;
    if ((text + parts.join("; ") + "; " + short).length > 300) { parts.push("…"); break; }
    parts.push(short);
  }
  return text + parts.join("; ");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Nur POST" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ ok: false, error: "Ungültige Anfrage" }, 400); }
  const repo = String(body?.repo || "").toLowerCase();
  const after = String(body?.after || ""), branch = String(body?.branch || "main");
  if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(repo) || !/^[0-9a-f]{40}$/.test(after) || !/^[\w./-]{1,100}$/.test(branch)) return json({ ok: false, error: "Ungültige Angaben" }, 400);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: projects, error } = await admin.from("projects").select("id,user_id,name,links");
  if (error) return json({ ok: false, error: error.message }, 500);
  const linked = (projects || []).filter((p) => (p.links || []).some((l: any) => {
    const m = String(l?.url || "").toLowerCase().match(/github\.com\/([^/]+\/[^/#?]+)/);
    return m && m[1].replace(/\.git$/, "") === repo;
  }));
  if (!linked.length) return json({ ok: true, skipped: "Repository ist mit keinem Projekt verknüpft" });

  try {
    // Gemeldeten Commit bei GitHub prüfen und seine Tage bestimmen
    const head = await gh(`/repos/${repo}/commits/${after}`);
    const days = new Set<string>([berlinDay(head.commit.committer.date)]);
    const before = String(body?.before || "");
    if (/^[0-9a-f]{40}$/.test(before) && !/^0+$/.test(before)) {
      try {
        const cmp = await gh(`/repos/${repo}/compare/${before}...${after}`);
        for (const c of cmp.commits || []) days.add(berlinDay(c.commit.committer.date));
      } catch { /* Vergleich nicht möglich (z. B. Force-Push) – dann nur der Tag des neuesten Commits */ }
    }
    const written: string[] = [];
    for (const day of days) {
      const since = dayStartUtc(day), until = dayStartUtc(new Date(Date.parse(day + "T12:00:00Z") + 86400000).toISOString().slice(0, 10));
      const list = await gh(`/repos/${repo}/commits?sha=${encodeURIComponent(branch)}&since=${since.toISOString()}&until=${until.toISOString()}&per_page=100`);
      const msgs = (list as any[]).map((c) => firstLine(c.commit.message)).filter(useful).reverse(); // älteste zuerst
      if (!msgs.length) continue;
      const text = summarize(msgs);
      for (const p of linked) {
        const { data: ex } = await admin.from("project_logs").select("id,text").eq("project_id", p.id).eq("day", day).eq("source", "github").limit(1).maybeSingle();
        if (ex) { if (ex.text !== text) await admin.from("project_logs").update({ text }).eq("id", ex.id); }
        else await admin.from("project_logs").insert({ project_id: p.id, user_id: p.user_id, day, text, minutes: null, source: "github" });
        written.push(`${p.name} ${day}`);
      }
    }
    return json({ ok: true, written });
  } catch (err) {
    return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 502);
  }
});
