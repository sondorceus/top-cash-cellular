import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "../../../lib/admin-auth";
import { fetchCommsPaged } from "../../../lib/mc-comms";
import { notifyOwnerSms } from "../../../lib/owner-sms";
import { listChatSessions, readChat, validGoSession } from "../../../lib/gochat-store";
import { duplicatesFromComms } from "../../../lib/lead-dupes";

// Operational watchdog — catches the SILENT, money/trust-losing failures the
// customer reminder cron can't, because they happen on the OPS side after a
// trade is already in motion:
//   • received_unpaid   — device in our hands 2+ days, customer still unpaid
//   • tested_unpaid      — tested 1+ day ago, payout never sent
//   • shipped_unreceived — package shipped 7+ days ago, never arrived (lost?)
//   • label_unshipped    — customer got a label 4+ days ago, never shipped
//   • counter_norespond  — counter-offer sent 3+ days ago, no accept/decline
//   • go_unworked        — a /go lock 24h+ old with no status flip, no owner
//                          reply in its chat, and no handoff choice (2026-09-11:
//                          every /go lock of the first campaign sat like this)
//   • go_silent (site)   — /go had chat activity in the prior week and none
//                          in the last 24h: the ads stopped (paused, out of
//                          budget, payment failed). Fires on the TRANSITION
//                          only, so deliberately-off ads don't nag forever.
//   • sms_relay_down (site) — seller texts failing with no success in 3 days:
//                          the Telnyx relay is down (2026-09-23: a silent week,
//                          0 of 13 lock confirmations delivered).
//
// Ports the notary watchdog's re-alert-suppression idea to TCC's MC model:
// each alert writes a [WATCHDOG-ALERT: leadId] cat=… marker, and we re-nag a
// given (lead, category) only after its cooldown elapses — so a trade stuck
// over a weekend doesn't bury the owner in identical emails. Adapted by
// ClaudeMX from its-official-notary's app/api/cron/watchdog. 2026-06-19.
//
// Auth: Authorization: Bearer ${CRON_SECRET} (same as the other crons).

// Up to ~40 sequential chat-store reads plus the MC paging — past the plan
// default on a busy window.
export const maxDuration = 300;

const RESEND_KEY = process.env.RESEND_API_KEY || "";
const OWNER_EMAIL = process.env.OWNER_EMAIL || "support@topcashcellular.com";
const MC_API = "https://missioncontrolsdjg-production.up.railway.app";
const MC_KEY = process.env.MC_API_KEY || "";
const INTERNAL_EMAILS = (process.env.TCC_INTERNAL_EMAILS || "sondorceus@gmail.com,sellurcell@topcashcells.com")
  .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

const H = 60 * 60 * 1000;
const D = 24 * H;

type Cat = "received_unpaid" | "tested_unpaid" | "shipped_unreceived" | "label_unshipped" | "counter_norespond" | "go_unworked";

// Per-category: how long a trade sits in this state before it's flagged, the
// re-nag cooldown, whether it warrants an owner SMS (not just the email), and
// a human label for the digest.
const RULES: Record<Cat, { staleMs: number; cooldownMs: number; urgent: boolean; label: string }> = {
  received_unpaid:    { staleMs: 2 * D, cooldownMs: 1 * D, urgent: true,  label: "Received, not paid" },
  tested_unpaid:      { staleMs: 1 * D, cooldownMs: 1 * D, urgent: true,  label: "Tested, not paid" },
  shipped_unreceived: { staleMs: 7 * D, cooldownMs: 2 * D, urgent: false, label: "Shipped, never arrived" },
  label_unshipped:    { staleMs: 4 * D, cooldownMs: 2 * D, urgent: false, label: "Got label, never shipped" },
  counter_norespond:  { staleMs: 3 * D, cooldownMs: 2 * D, urgent: false, label: "Counter sent, no reply" },
  go_unworked:        { staleMs: 1 * D, cooldownMs: 1 * D, urgent: true,  label: "GO lock, nobody reached out" },
};

// go_silent: the transition from "ads were landing sellers" to "nothing in
// 24h". 3-day cooldown — Sonny usually knows why (budget), this is the
// backstop for the time he doesn't.
const GO_SILENT_COOLDOWN_MS = 3 * D;

function field(body: string, key: string): string {
  return body.match(new RegExp(`(?:^|\\n)${key}:[ \\t]*([^\\n]*)`, "i"))?.[1]?.trim() || "";
}

function esc(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] || c));
}

type Flag = { leadId: string; cat: Cat; name: string; device: string; quote: string; ageDays: number };

// How long the funnel may produce NOTHING before that itself is the alert.
// Lead flow ran 1-4/day through late July 2026 and then fell to roughly one
// every several days without anyone noticing, because a funnel that stops
// converting emits no signal at all — silence reads exactly like a quiet
// week, forever. Two days of total silence is well outside normal.
const NO_LEADS_ALERT_MS = 2 * 24 * 60 * 60 * 1000;
const NO_LEADS_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization") || "";
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  // ?dry=1 computes everything and sends NOTHING. Arming an alert system on a
  // months-old backlog can fire a burst of catch-up SMS, so the blast radius
  // is inspectable before the switch is flipped.
  const dryRun = req.nextUrl.searchParams.get("dry") === "1";
  // Held until explicitly enabled (same as notary shipped its watchdog) so it
  // can't surprise the owner with alerts before thresholds are tuned / the
  // pre-launch test data is cleared. Flip TCC_WATCHDOG_ENABLED=1 to activate.
  if (process.env.TCC_WATCHDOG_ENABLED !== "1" && !dryRun) {
    return NextResponse.json({ skipped: "disabled — set TCC_WATCHDOG_ENABLED=1 to enable" });
  }
  if (!MC_KEY) return NextResponse.json({ error: "MC not configured" }, { status: 503 });

  // 30-day operational window covers every non-terminal trade with margin.
  const messages = await fetchCommsPaged({ apiKey: MC_KEY, includeArchive: false, sinceMs: 30 * D, maxPages: 10 });
  if (messages.length === 0) return NextResponse.json({ error: "MC unavailable" }, { status: 502 });

  const now = Date.now();
  const ms = (t?: string) => (t ? new Date(t).getTime() : 0);

  // Reconstruct per-lead operational state from the marker stream.
  const leads = new Map<string, { ts: string; body: string }>();
  const statusByLead = new Map<string, { status: string; ts: string }>();
  const labelAtByLead = new Map<string, string>();
  const counterAtByLead = new Map<string, string>();
  const counterRespByLead = new Map<string, string>();
  // Newest [DELETED-LEAD]/[RESTORED-LEAD] per lead — a lead restored after
  // deletion is live again (lib/lead-dupes rule; the set never read the restore).
  const deletedAt = new Map<string, string>();
  const restoredAt = new Map<string, string>();
  // A [FEDEX-TRACK-FORBIDDEN] marker in the window: tracking is blind (Track
  // API 403), so "got a label, never shipped" and "shipped, never arrived"
  // can't be inferred — the flips that clear them come from fedex-poll.
  let trackBlind = false;
  // Leads the owner marked "contacted" from the alert email (one-tap link).
  const contactedByLead = new Set<string>();
  // (leadId|cat) -> latest watchdog-alert timestamp, for cooldown.
  const alertedAt = new Map<string, string>();
  // /go sessions whose seller already chose meet/ship (chips or MEET/SHIP
  // text) — the [DELIVERY OPTION] comm carries the Session: line. Kept with
  // each choice's time: one session can lock several devices, and device
  // #1's choice must not mark device #2's later lead as worked.
  const handoffChosen = new Map<string, number[]>();
  // Clock slack between MC's timestamps and the chat store's.
  const SKEW_MS = 60_000;

  for (const m of messages) {
    const body = m.body;
    if (!body) continue;
    if (/\[NEW BUYBACK LEAD(\b| — \d+ DEVICES\])/i.test(body)) leads.set(m.id, { ts: m.timestamp, body });
    if (/^\[DELIVERY OPTION\]/i.test(body)) {
      const sess = field(body, "Session");
      if (sess) handoffChosen.set(sess, [...(handoffChosen.get(sess) || []), ms(m.timestamp)]);
    }
    const sm = body.match(/\[STATUS:\s*(\w+)\]\s*\[LEAD:\s*([\w-]+)\]/i);
    if (sm) {
      const lid = sm[2];
      const prev = statusByLead.get(lid);
      if (!prev || m.timestamp > prev.ts) statusByLead.set(lid, { status: sm[1].toLowerCase(), ts: m.timestamp });
    }
    const lab = body.match(/\[LABEL:\s*([\w-]+)\]/i);
    if (lab && m.timestamp > (labelAtByLead.get(lab[1]) || "")) labelAtByLead.set(lab[1], m.timestamp);
    const co = body.match(/\[COUNTER-OFFER:\s*([\w-]+)\]/i);
    if (co && m.timestamp > (counterAtByLead.get(co[1]) || "")) counterAtByLead.set(co[1], m.timestamp);
    const cr = body.match(/\[COUNTER-RESPONSE:\s*([\w-]+)\]/i);
    if (cr && m.timestamp > (counterRespByLead.get(cr[1]) || "")) counterRespByLead.set(cr[1], m.timestamp);
    const del = body.match(/\[DELETED-LEAD:\s*([\w-]+)\]/i);
    if (del && m.timestamp > (deletedAt.get(del[1]) || "")) deletedAt.set(del[1], m.timestamp);
    const res = body.match(/\[RESTORED-LEAD:\s*([\w-]+)\]/i);
    if (res && m.timestamp > (restoredAt.get(res[1]) || "")) restoredAt.set(res[1], m.timestamp);
    if (/\[FEDEX-TRACK-FORBIDDEN\]/i.test(body)) trackBlind = true;
    const lc = body.match(/\[LEAD-CONTACTED:\s*([\w-]+)\]/i);
    if (lc) contactedByLead.add(lc[1]);
    const wa = body.match(/\[WATCHDOG-ALERT:\s*([\w-]+)\][^\n]*cat=(\w+)/i);
    if (wa) {
      const k = `${wa[1]}|${wa[2]}`;
      if (m.timestamp > (alertedAt.get(k) || "")) alertedAt.set(k, m.timestamp);
    }
  }

  // A seller's re-submission of a trade that's already open (or finished
  // since) is the same trade — never chase it (lib/lead-dupes).
  const dupes = duplicatesFromComms(messages);

  const flags: Flag[] = [];
  for (const [leadId, lead] of leads) {
    const del = deletedAt.get(leadId);
    if (del && (restoredAt.get(leadId) || "") <= del) continue; // in the trash
    if (dupes.has(leadId)) continue;
    if (INTERNAL_EMAILS.includes(field(lead.body, "Email").toLowerCase())) continue;

    const status = statusByLead.get(leadId)?.status || "quote_requested";
    const statusTs = statusByLead.get(leadId)?.ts || lead.ts;
    if (["paid", "met", "rejected"].includes(status)) continue; // closed — nothing to chase

    const consider: Array<{ cat: Cat; since: number }> = [];
    if (status === "received") consider.push({ cat: "received_unpaid", since: ms(statusTs) });
    if (status === "tested") consider.push({ cat: "tested_unpaid", since: ms(statusTs) });
    if (status === "shipped" && !trackBlind) consider.push({ cat: "shipped_unreceived", since: ms(statusTs) });
    if (status === "quote_requested" && labelAtByLead.has(leadId) && !trackBlind) {
      consider.push({ cat: "label_unshipped", since: ms(labelAtByLead.get(leadId)) });
    }
    if (counterAtByLead.has(leadId) && !counterRespByLead.has(leadId)) {
      consider.push({ cat: "counter_norespond", since: ms(counterAtByLead.get(leadId)) });
    }
    // A /go lock nobody has touched: no status flip at all, no handoff
    // choice. (Owner replies in the chat thread are checked below, async.)
    // Bounded to the lock's first week: past that the seller has had the 24h
    // reminder and the expiry note, and a daily nag about a three-week-old
    // lock is noise, not a signal (the first dry run flagged three of those).
    const goSession = field(lead.body, "Session");
    const goAge = now - ms(lead.ts);
    const choseForThisLead = !!goSession && (handoffChosen.get(goSession) || []).some((t) => t >= ms(lead.ts) - SKEW_MS);
    if (/source=go\b/i.test(field(lead.body, "Source")) && goAge < 7 * D && !statusByLead.has(leadId) && !choseForThisLead && !contactedByLead.has(leadId)) {
      consider.push({ cat: "go_unworked", since: ms(lead.ts) });
    }

    for (const { cat, since } of consider) {
      const rule = RULES[cat];
      if (!since || now - since < rule.staleMs) continue;            // not stale yet
      const last = ms(alertedAt.get(`${leadId}|${cat}`));
      if (last && now - last < rule.cooldownMs) continue;            // re-nag cooldown
      flags.push({
        leadId,
        cat,
        name: field(lead.body, "Name") || "Customer",
        device: field(lead.body, "Device").split(" — ").slice(-1)[0] || "device",
        quote: field(lead.body, "Quote").replace(/\s*\(clamped from[^)]*\)/i, "").trim(),
        ageDays: Math.floor((now - since) / D),
      });
    }
  }

  // go_unworked, second pass: drop the ones Sonny answered in the chat thread
  // (an owner message in the session = he's on it). Bounded blob reads.
  for (let i = flags.length - 1, checks = 0; i >= 0 && checks < 12; i--) {
    const f = flags[i];
    if (f.cat !== "go_unworked") continue;
    const sess = field(leads.get(f.leadId)?.body || "", "Session");
    if (!validGoSession(sess)) continue;
    checks++;
    // Newest record + the notes: the lock/choice milestones are notes and
    // lastOwnerTs is pathname-derived, so the chat itself isn't fetched.
    const state = await readChat(sess, 0, 1, 40);
    const notes = state.msgs.filter((x) => x.role === "note");
    // Only a choice made for THIS lead's lock counts (same per-lock rule as
    // /api/go/label): from its LOCKED note (written just after the lead
    // post) up to the next lock. No LOCKED note found → any choice counts.
    const leadMs = ms(leads.get(f.leadId)?.ts);
    const locks = notes.filter((x) => x.text.startsWith("LOCKED:")).map((x) => x.ts).sort((a, b) => a - b);
    const lockTs = locks.find((t) => t >= leadMs - SKEW_MS);
    const nextLock = lockTs == null ? Infinity : (locks.find((t) => t > lockTs) ?? Infinity);
    const chose = notes.some((x) => x.text.startsWith("HANDOFF-CHOICE:") && (lockTs == null || (x.ts >= lockTs && x.ts < nextLock)));
    if (state.lastOwnerTs > 0 || chose) flags.splice(i, 1);
  }

  // ---- /GO SILENCE (ads stopped) -------------------------------------------
  // The /go page writes a session the moment a seller engages, so "no new
  // session activity in 24h" after a week that had some is the earliest
  // signal that delivery stopped — days before the lead-silence alarm below.
  let goActive24 = 0;
  let goActivePriorWeek = 0;
  let sessions: { sid: string; lastTs: number; count: number }[] = [];
  try {
    sessions = await listChatSessions();
    for (const s of sessions) {
      if (!/^go-/i.test(s.sid)) continue;
      if (s.lastTs >= now - D) goActive24++;
      else if (s.lastTs >= now - 7 * D) goActivePriorWeek++;
    }
  } catch { /* store unavailable — skip this alarm rather than misfire */ }
  const lastGoSilentAlert = ms(alertedAt.get("SITE|go_silent"));
  const goSilentAlarm =
    goActive24 === 0 && goActivePriorWeek > 0 &&
    !(lastGoSilentAlert && now - lastGoSilentAlert < GO_SILENT_COOLDOWN_MS);
  if (goSilentAlarm && !dryRun) {
    const msg = `🔕 TCC /go: no ad-page activity in 24h (${goActivePriorWeek} sessions the week before). Ads may have stopped — paused, out of budget, or a payment failure. Check Ads Manager.`;
    await notifyOwnerSms(msg);
    await fetch(`${MC_API}/api/comms`, {
      method: "POST",
      headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "tcc-admin",
        fromName: "TCC Admin",
        role: "system",
        body: `[WATCHDOG-ALERT: SITE] cat=go_silent priorWeek=${goActivePriorWeek} at=${new Date(now).toISOString()}\n${msg}`,
        tags: ["watchdog", "go_silent", "urgent"],
        priority: "high",
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }

  // ---- SMS RELAY DOWN (seller texts silently failing) -----------------------
  // The text channel fails QUIETLY: the lock route notes "SMS FAILED …" in
  // the thread and the page falls back to email, but nothing told the owner
  // (2026-09-23 review: a week of relay refusals, 0 of 13 lock texts
  // delivered, reminders and owner texts dead with them). Recent /go threads
  // are the record — failures with no success in the window mean the relay
  // is down, not a one-off timeout. Bounded blob reads, newest threads first.
  const RELAY_WINDOW_MS = 3 * D;
  const RELAY_COOLDOWN_MS = 1 * D;
  let relaySent = 0;
  let relayFailed = 0;
  let relayLastReason = "";
  try {
    const recent = sessions
      .filter((s) => /^go-/i.test(s.sid) && s.lastTs >= now - RELAY_WINDOW_MS)
      .sort((a, b) => b.lastTs - a.lastTs)
      .slice(0, 30);
    for (const s of recent) {
      const st = await readChat(s.sid, 0, 1, 40); // notes only — the SMS breadcrumbs
      for (const m of st.msgs) {
        if (m.role !== "note" || m.ts < now - RELAY_WINDOW_MS) continue;
        if (/^SMS sent to /.test(m.text)) relaySent++;
        else if (/^SMS FAILED to /.test(m.text)) {
          relayFailed++;
          relayLastReason = m.text.match(/ — ([^)]+)\)\s*$/)?.[1] || relayLastReason;
        }
      }
    }
  } catch { /* store unavailable — skip this alarm rather than misfire */ }
  const lastRelayAlert = ms(alertedAt.get("SITE|sms_relay_down"));
  const smsRelayDown =
    relayFailed >= 2 && relaySent === 0 &&
    !(lastRelayAlert && now - lastRelayAlert < RELAY_COOLDOWN_MS);
  if (smsRelayDown && !dryRun) {
    const msg =
      `📵 TCC texts are NOT going out: 0 of ${relayFailed} seller texts delivered in the last 3 days` +
      `${relayLastReason ? ` (last error: ${relayLastReason})` : ""}. Lock confirmations, reminders and your owner texts all ride this line — ` +
      `sellers only get email until it's back. Fund / check the Telnyx relay (notary account).`;
    await notifyOwnerSms(msg);
    await fetch(`${MC_API}/api/comms`, {
      method: "POST",
      headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "tcc-admin",
        fromName: "TCC Admin",
        role: "system",
        body: `[WATCHDOG-ALERT: SITE] cat=sms_relay_down failed=${relayFailed} at=${new Date(now).toISOString()}\n${msg}`,
        tags: ["watchdog", "sms_relay_down", "urgent"],
        priority: "high",
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }
  const smsRelay = { sent: relaySent, failed: relayFailed, down: relayFailed >= 2 && relaySent === 0, alerted: smsRelayDown && !dryRun };

  // ---- THE SILENCE ALARM ---------------------------------------------------
  // Every other category here watches a trade that already exists. Nothing
  // watched for the funnel producing no trades at all, which is the more
  // expensive failure: ads still spending, or a broken submit, and the only
  // symptom is an inbox that stays quiet.
  const lastLeadTs = [...leads.values()].reduce((max, l) => (l.ts > max ? l.ts : max), "");
  const lastLeadMs = ms(lastLeadTs);
  // No lead inside the 30-day window at all still counts as silence.
  const silentForMs = lastLeadMs ? now - lastLeadMs : 30 * D;
  const lastNoLeadAlert = ms(alertedAt.get("SITE|no_leads"));
  const noLeadsAlarm =
    silentForMs >= NO_LEADS_ALERT_MS &&
    !(lastNoLeadAlert && now - lastNoLeadAlert < NO_LEADS_COOLDOWN_MS);
  const silentDays = Math.floor(silentForMs / D);

  if (flags.length === 0 && !noLeadsAlarm && !goSilentAlarm) {
    return NextResponse.json({ ok: true, flagged: 0, lastLeadAt: lastLeadTs || null, silentDays, goActive24, goActivePriorWeek, smsRelay });
  }

  if (noLeadsAlarm && !dryRun) {
    const msg =
      `🔕 TCC: no new buyback lead in ${silentDays} day${silentDays === 1 ? "" : "s"}` +
      `${lastLeadTs ? ` (last ${new Date(lastLeadMs).toLocaleDateString("en-US")})` : " (none in 30 days)"}. ` +
      `Check the funnel submits and whether ads are running.`;
    await notifyOwnerSms(msg);
    await fetch(`${MC_API}/api/comms`, {
      method: "POST",
      headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "tcc-admin",
        fromName: "TCC Admin",
        role: "system",
        // SITE is the pseudo-lead id the cooldown lookup above keys on.
        body: `[WATCHDOG-ALERT: SITE] cat=no_leads silentDays=${silentDays} at=${new Date(now).toISOString()}\n${msg}`,
        tags: ["watchdog", "no_leads", "urgent"],
        priority: "high",
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }

  if (flags.length === 0) {
    return NextResponse.json({ ok: true, flagged: 0, noLeadsAlarm, goSilentAlarm, goActive24, goActivePriorWeek, silentDays, smsRelay, dryRun });
  }

  // Build the digest, grouped by category (urgent first).
  const order: Cat[] = ["go_unworked", "received_unpaid", "tested_unpaid", "shipped_unreceived", "label_unshipped", "counter_norespond"];
  const byCat = new Map<Cat, Flag[]>();
  for (const f of flags) (byCat.get(f.cat) || byCat.set(f.cat, []).get(f.cat)!).push(f);

  const sections = order.filter((c) => byCat.has(c)).map((c) => {
    const rows = byCat.get(c)!.map((f) =>
      `<li style="margin:4px 0">#${esc(f.leadId.slice(0, 10).toUpperCase())} — ${esc(f.name)} · ${esc(f.device)}${f.quote ? ` · ${esc(f.quote)}` : ""} <span style="color:#888">(${f.ageDays}d)</span></li>`,
    ).join("");
    return `<div style="margin:0 0 18px"><div style="font-weight:700;color:#fff;margin-bottom:6px">${RULES[c].urgent ? "🔴 " : ""}${esc(RULES[c].label)} (${byCat.get(c)!.length})</div><ul style="margin:0;padding-left:18px;color:#cfcfcf;font-size:14px">${rows}</ul></div>`;
  }).join("");

  const html = `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;background:#13142b;color:#e6e6e6;margin:0;padding:28px 16px"><div style="max-width:600px;margin:0 auto;background:#1b1d39;border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:26px"><div style="font-size:20px;font-weight:800;color:#fff;margin-bottom:4px">⏰ Watchdog: ${flags.length} stalled trade${flags.length === 1 ? "" : "s"}</div><div style="font-size:13px;color:#9aa;margin-bottom:20px">Trades sitting too long in an open state. Re-nags are cooldown-suppressed.</div>${sections}</div></body></html>`;

  if (dryRun) {
    return NextResponse.json({
      ok: true,
      dryRun: true,
      wouldFlag: flags.length,
      wouldSms: flags.filter((f) => RULES[f.cat].urgent).length > 0,
      noLeadsAlarm,
      goSilentAlarm,
      trackBlind,
      smsRelay,
      goActive24,
      goActivePriorWeek,
      silentDays,
      lastLeadAt: lastLeadTs || null,
      byCategory: Object.fromEntries(order.filter((c) => byCat.has(c)).map((c) => [c, byCat.get(c)!.length])),
      leads: flags.map((f) => ({ leadId: f.leadId, cat: f.cat, ageDays: f.ageDays })),
    });
  }

  let emailSent = false;
  if (RESEND_KEY) {
    try {
      const { Resend } = await import("resend");
      const resend = new Resend(RESEND_KEY);
      const r = await resend.emails.send({
        from: "Top Cash Cellular <noreply@topcashcellular.com>",
        to: [OWNER_EMAIL],
        subject: `⏰ ${flags.length} stalled trade${flags.length === 1 ? "" : "s"} need attention`,
        html,
      });
      emailSent = !!r?.data?.id;
    } catch { /* non-fatal */ }
  }

  // One concise SMS only when money/trust-urgent categories fired.
  const urgent = flags.filter((f) => RULES[f.cat].urgent);
  let smsSent = false;
  if (urgent.length > 0) {
    const lead = urgent[0];
    const goCount = urgent.filter((f) => f.cat === "go_unworked").length;
    const payCount = urgent.length - goCount;
    smsSent = await notifyOwnerSms(
      goCount && !payCount
        ? `⏰ TCC watchdog: ${goCount} /go lock${goCount === 1 ? "" : "s"} nobody reached out to. e.g. ${lead.device} ${lead.quote} — ${lead.ageDays}d. https://topcashcellular.com/admin/chats`
        : `⏰ TCC watchdog: ${payCount} unpaid trade${payCount === 1 ? "" : "s"} need payout${goCount ? ` + ${goCount} /go lock${goCount === 1 ? "" : "s"} unworked` : ""}. e.g. ${lead.name} (${lead.device}) — ${RULES[lead.cat].label.toLowerCase()} ${lead.ageDays}d. Check the board.`,
      // The digest above already reached the inbox: text channels only, so a
      // watchdog run is one e-mail, not two with the same news. When the
      // digest itself failed to send, the e-mail channel stays on.
      { skipEmail: emailSent },
    );
  }

  // Record each alert so the cooldown suppresses the next run.
  await Promise.all(flags.map((f) =>
    fetch(`${MC_API}/api/comms`, {
      method: "POST",
      headers: { "x-api-key": MC_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "tcc-admin",
        fromName: "TCC Admin",
        role: "system",
        body: `[WATCHDOG-ALERT: ${f.leadId}] cat=${f.cat} ageDays=${f.ageDays} at=${new Date(now).toISOString()}`,
        tags: ["watchdog", f.cat, ...(RULES[f.cat].urgent ? ["urgent"] : [])],
        priority: RULES[f.cat].urgent ? "high" : "normal",
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {}),
  ));

  return NextResponse.json({
    ok: true,
    flagged: flags.length,
    byCategory: Object.fromEntries(order.filter((c) => byCat.has(c)).map((c) => [c, byCat.get(c)!.length])),
    noLeadsAlarm,
    silentDays,
    emailSent,
    smsSent,
  });
}
