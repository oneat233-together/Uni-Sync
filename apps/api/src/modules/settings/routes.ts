/**
 * modules/settings/routes.ts — Profile management, user settings
 * (payment methods, software needs, AI model), support feedback, and the
 * built-in UniSync Assistant (agentic usage guide).
 *
 * Postgres settings use the current API schema; process-local maps are used
 * only when the API is explicitly running without a database.
 */

import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { isIP } from "node:net";
import { z } from "zod";
import { audit } from "../../shared/store.js";
import { memStore, pgStore } from "../../shared/store.js";
import { encryptAiApiKey } from "../../services/ai-model-config.js";

interface PaymentMethod {
  id: string;
  kind: "momo" | "card";
  provider: string;
  detail: string; // masked phone tail or card last-4
  isDefault: boolean;
}

interface Ticket {
  id: string;
  category: "problem" | "suggestion" | "question";
  severity: "blocker" | "major" | "minor" | "suggestion";
  title: string;
  body: string;
  status: "received";
  createdAt: string;
  reporterId: string;
}

interface AiModelConfig {
  providerUrl: string;
  model: string;
  hasKey: boolean;
}

const methodsByUser = new Map<string, PaymentMethod[]>();
const softwareByUser = new Map<string, string[]>();
const aiByUser = new Map<string, { providerUrl: string; model: string; apiKey: string }>();
const tickets: Ticket[] = [];
export const lecturerProfiles = new Map<string, { gmail: string; department: string; courses: string[] }>();

// ── UniSync Assistant knowledge base ──────────────────────────────────────────
const GUIDE: Array<{ match: RegExp; answer: string }> = [
  {
    match: /group|workspace|create|join|project/i,
    answer:
      "Creating a workspace: open Workspace → New workspace. Step 1 picks Faculty → Department → Program. Step 2 selects software — Tier 0 universal tools open in-browser instantly; Tier 1 heavy tools either launch via a group member's Host Node (WebRTC/RDP) or fall back to free browser equivalents. Step 3 names the group and your topic; the AI Copilot proposes folders and milestones. Finish to get a Group ID like ATU-CPS-A1B2C3, then share it — teammates join via Workspace → Join group.",
  },
  {
    match: /pay|dues|treasury|momo|receipt|slip|payout|co-?sign/i,
    answer:
      "Treasury flow: leaders create a contribution goal (e.g. Binding & Materials, GHS 50/member + GHS 1 platform fee). Members hit “Pay via MoMo” — a UNI-SLIP reference is issued, and the state machine moves initiated → webhook_verified once the gateway confirms (signature-checked, duplicate-safe). Verified rows show a Receipt button that downloads the PDF slip. Payouts require a leader request plus one co-signer approval before funds move.",
  },
  {
    match: /radar|sms|alert|broadcast|course rep|deadline|quiz/i,
    answer:
      "Radar flow: Course Reps/Lecturers paste the raw WhatsApp announcement, hit Clean & preview — UniSync extracts Course, Event, Date/Time, Venue and Action into a ≤306-character, 2-segment SMS. Send broadcasts to the opted-in cohort; duplicates for the same course+event+datetime are blocked. Students opt in for GHS 5/semester from the Radar page.",
  },
  {
    match: /ride|commute|split|bolt|yango|seat|escrow|track|parent|map/i,
    answer:
      "Commute flow: the board shows open corridor rides on a live OpenStreetMap. Lock a seat after verifying student identity and enabling live location — GHS 1 escrow unlocks the temporary chat and generates a read-only parent tracking link (/commute/track/<rideId>). Import Bolt/Yango booking details to sync fare, driver and plate with the group; deep-links launch the app with the destination pre-filled.",
  },
  {
    match: /assignment|submission|feedback|grade|lecturer|gmail|academic/i,
    answer:
      "Academics flow: lecturers publish assignments (course, title, brief, due date). Students submit a Drive/repo link — Gmail notifies the lecturer when OAuth keys are configured (otherwise the notification is honestly queued). Lecturers post feedback with an optional grade; the student is notified the same way and the thread stays on the submission.",
  },
  {
    match: /profile|avatar|settings|payment method|software need|ai model|password|account/i,
    answer:
      "Profile & settings: Profile lets you edit name, phone, program, year, bio and upload an avatar image. Settings manages payment methods (MoMo/card), the software you need this semester (feeds your workspace defaults), your own AI model endpoint+key for the copilot, and notification toggles. Sign in with your student ID or phone and password. Phone verification is temporarily disabled, so phone-dependent features may remain unavailable.",
  },
  {
    match: /host|agent|rdp|tailscale|remote|autocad|matlab|solidworks|stream/i,
    answer:
      "Host nodes: install the Windows Host Agent (apps/host-agent). It scans installed software and reports it to your group, so heavy tools show “Launch via <member>'s Host Node”. Remote control streams the app over WebRTC with an exclusive write lock; for native-speed coding use the Tailscale RDP bridge (mstsc /v:<tailscale-ip>:3389) — control tokens expire after 60s idle and double-tapping Esc on the host revokes input.",
  },
];

function assistantAnswer(q: string): string {
  const hit = GUIDE.find((g) => g.match.test(q));
  return (
    hit?.answer ??
    "I can guide you through Workspace groups & host nodes, Treasury MoMo and receipts, Radar SMS broadcasts, Commute ride safety and tracking, Academics submissions/feedback, and Profile/Settings. Ask about any flow — for example: “How does seat-lock escrow work?”"
  );
}

async function settingsPlugin(fastify: FastifyInstance): Promise<void> {
  // ── Profile ───────────────────────────────────────────────────────────────
  fastify.get("/profile", async (request, reply) => {
    await request.jwtVerify();
    const pg = pgStore();
    const user = pg ? await pg.findUserById(request.user.sub) : memStore()!.users.get(request.user.sub) ?? null;
    if (!user) return reply.status(404).send({ error: "User not found" });
    const profile = pg
      ? await pg.getUserProfile(request.user.sub)
      : (user as typeof user & Record<string, unknown>);
    const lecturerProfile = pg
      ? await pg.getLecturerProfile(request.user.sub)
      : lecturerProfiles.get(request.user.sub) ?? null;
    return { ...user, ...profile, lecturerProfile: lecturerProfile ?? null };
  });

  fastify.put("/profile", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({
      name: z.string().min(2).optional(),
      phone: z.string().optional(),
      bio: z.string().max(400).optional(),
      program: z.string().max(120).optional(),
      year: z.string().max(40).optional(),
      avatarUrl: z.string().max(2_500_000).optional(), // data URL cap ~2 MB image
    }).parse(request.body ?? {});

    const pg = pgStore();
    if (pg) {
      if (body.phone && body.phone !== (await pg.findUserById(request.user.sub))?.phone &&
          await pg.findUserByPhone(body.phone)) {
        return reply.status(409).send({ error: "Phone number is already registered" });
      }
      await pg.updateUserProfile(request.user.sub, body);
    }
    const u = memStore()?.users.get(request.user.sub);
    if (u) {
      if (body.name) u.name = body.name;
      if (body.phone) u.phone = body.phone;
      const ext = u as typeof u & Record<string, unknown>;
      for (const k of ["bio", "program", "year", "avatarUrl"] as const) {
        if (body[k] !== undefined) ext[k] = body[k];
      }
    }

    await audit({ actorId: request.user.sub, groupId: "system", action: "profile.updated", details: { fields: Object.keys(body) } });
    return { saved: true };
  });

  // ── Payment methods ───────────────────────────────────────────────────────
  fastify.get("/settings/payment-methods", async (request) => {
    await request.jwtVerify();
    const pg = pgStore();
    if (pg) return pg.getPaymentMethods(request.user.sub);
    return methodsByUser.get(request.user.sub) ?? [];
  });

  fastify.post("/settings/payment-methods", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({
      kind: z.enum(["momo", "card"]),
      provider: z.string().min(2),
      detail: z.string().min(3).max(24),
      isDefault: z.boolean().default(false),
    }).parse(request.body);

    const pg = pgStore();
    if (pg) return reply.code(201).send(await pg.createPaymentMethod(request.user.sub, body));

    const list = methodsByUser.get(request.user.sub) ?? [];
    if (body.isDefault) list.forEach((m) => (m.isDefault = false));
    const method: PaymentMethod = { id: crypto.randomUUID(), ...body };
    list.push(method);
    methodsByUser.set(request.user.sub, list);
    return reply.code(201).send(method);
  });

  fastify.delete("/settings/payment-methods/:id", async (request, reply) => {
    await request.jwtVerify();
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const pg = pgStore();
    if (pg) {
      const deleted = await pg.deletePaymentMethod(request.user.sub, id);
      if (!deleted) return reply.status(404).send({ error: "Payment method not found" });
      return { deleted: true };
    }
    const current = methodsByUser.get(request.user.sub) ?? [];
    const list = current.filter((m) => m.id !== id);
    if (list.length === current.length) return reply.status(404).send({ error: "Payment method not found" });
    methodsByUser.set(request.user.sub, list);
    return { deleted: true };
  });

  // ── Software needs ────────────────────────────────────────────────────────
  fastify.get("/settings/software", async (request) => {
    await request.jwtVerify();
    const pg = pgStore();
    if (pg) return { softwareNames: await pg.getSoftwareNeeds(request.user.sub) };
    return { softwareNames: softwareByUser.get(request.user.sub) ?? [] };
  });

  fastify.put("/settings/software", async (request) => {
    await request.jwtVerify();
    const body = z.object({ softwareNames: z.array(z.string().trim().min(1).max(100)).max(200) }).parse(request.body);
    const softwareNames = [...new Set(body.softwareNames)];
    const pg = pgStore();
    if (pg) {
      await pg.setSoftwareNeeds(request.user.sub, softwareNames);
      return { saved: true, count: softwareNames.length };
    }
    softwareByUser.set(request.user.sub, softwareNames);
    return { saved: true, count: softwareNames.length };
  });

  // ── AI model config ───────────────────────────────────────────────────────
  fastify.get("/settings/ai-model", async (request) => {
    await request.jwtVerify();
    const pg = pgStore();
    if (pg) {
      const config = await pg.getAiModelConfig(request.user.sub);
      return {
        providerUrl: config?.providerUrl ?? "",
        model: config?.model ?? "",
        hasKey: Boolean(config?.encryptedApiKey),
      };
    }
    const c = aiByUser.get(request.user.sub);
    const cfg: AiModelConfig = c
      ? { providerUrl: c.providerUrl, model: c.model, hasKey: Boolean(c.apiKey) }
      : { providerUrl: "", model: "", hasKey: false };
    return cfg;
  });

  fastify.put("/settings/ai-model", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({
      providerUrl: z.string().url().or(z.literal("")).refine((value) => {
        if (!value || process.env.NODE_ENV !== "production") return true;
        const parsed = new URL(value);
        return parsed.protocol === "https:" &&
          !parsed.username &&
          !parsed.password &&
          isIP(parsed.hostname) === 0 &&
          !parsed.hostname.toLowerCase().endsWith(".local") &&
          parsed.hostname.toLowerCase() !== "localhost";
      }, "Production AI endpoints must use HTTPS and a public hostname").default(""),
      model: z.string().max(80).default(""),
      apiKey: z.string().max(400).optional(),
    }).parse(request.body ?? {});
    const pg = pgStore();
    if (pg) {
      let encryptedApiKey: string | null | undefined;
      if (body.apiKey !== undefined) {
        if (body.apiKey && (!process.env.AI_CONFIG_ENCRYPTION_KEY || process.env.AI_CONFIG_ENCRYPTION_KEY.length < 32)) {
          return reply.status(503).send({ error: "Secure AI key storage is not configured" });
        }
        encryptedApiKey = body.apiKey ? encryptAiApiKey(body.apiKey) : null;
      }
      await pg.setAiModelConfig(request.user.sub, {
        providerUrl: body.providerUrl,
        model: body.model,
        encryptedApiKey,
        updateApiKey: body.apiKey !== undefined,
      });
      return { saved: true };
    }
    aiByUser.set(request.user.sub, {
      providerUrl: body.providerUrl,
      model: body.model,
      apiKey: body.apiKey ?? "",
    });
    return { saved: true };
  });

  // ── Feedback / problem reports ─────────────────────────────────────────────
  fastify.post("/feedback", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({
      category: z.enum(["problem", "suggestion", "question"]),
      severity: z.enum(["blocker", "major", "minor", "suggestion"]),
      title: z.string().min(4).max(120),
      body: z.string().min(5).max(2000),
    }).parse(request.body);

    const pg = pgStore();
    const ticket: Ticket = pg
      ? await pg.createFeedbackTicket({ ...body, reporterId: request.user.sub }) as Ticket
      : { id: crypto.randomUUID(), ...body, status: "received", createdAt: new Date().toISOString(), reporterId: request.user.sub };
    if (!pg) tickets.unshift(ticket);

    await audit({ actorId: request.user.sub, groupId: "system", action: "feedback.submitted", details: { ticketId: ticket.id, category: body.category, severity: body.severity } });
    return reply.code(201).send(ticket);
  });

  fastify.get("/feedback", async (request) => {
    await request.jwtVerify();
    const pg = pgStore();
    if (pg) return pg.getFeedbackTickets(request.user.sub, request.user.role === "admin");
    const mine = tickets.filter((t) => t.reporterId === request.user.sub);
    return request.user.role === "admin" ? tickets : mine;
  });

  // ── UniSync Assistant (public — works before sign-in) ─────────────────────
  fastify.post("/assistant/ask", async (request) => {
    const body = z.object({ question: z.string().min(2).max(500) }).parse(request.body ?? {});
    return {
      answer: assistantAnswer(body.question),
      suggestions: [
        "How do I create a project group?",
        "How does seat-lock escrow work?",
        "How do lecturers give assignment feedback?",
        "How do I add my own AI model?",
      ],
    };
  });
}

export default fp(settingsPlugin, { name: "module-settings", fastify: "5.x" });
