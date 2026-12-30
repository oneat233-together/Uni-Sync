/**
 * AI Copilot Service
 * Uses the OpenAI API (or any OpenAI-compatible endpoint) to:
 *   1. Recommend software for a given faculty + program + topic
 *   2. Suggest a folder structure and project milestones
 *   3. Generate a "while you were offline" catch-up summary
 *   4. Clean a raw WhatsApp message into a 160-char SMS
 *
 * Without OPENAI_API_KEY, falls back to deterministic rule-based responses.
 */

import { getAiConfigForUser } from "./ai-model-config.js";

async function chatCompletion(systemPrompt: string, userMessage: string, userId?: string): Promise<string> {
  const userConfig = userId ? await getAiConfigForUser(userId) : null;
  const apiKey = userConfig?.apiKey || process.env.OPENAI_API_KEY;
  if (!apiKey) return ""; // signal to use fallback
  const base = (userConfig?.providerUrl || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const endpoint = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;

  const res = await fetch(endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: userConfig?.model || process.env.OPENAI_MODEL || "gpt-4o-mini",
      max_tokens: 400,
      temperature: 0.4,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage },
      ],
    }),
  });

  if (!res.ok) return "";
  const data = await res.json() as { choices: Array<{ message: { content: string } }> };
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

// ── 1. Software recommendations ───────────────────────────────────────────────
const FACULTY_DEFAULTS: Record<string, string[]> = {
  Engineering: ["AutoCAD", "MATLAB", "Proteus", "Microsoft Project", "Draw.io"],
  "Built Environment": ["Revit", "SketchUp", "Primavera P6", "AutoCAD", "Bluebeam Revu"],
  "Applied Sciences & Health": ["VS Code", "Python", "Git/GitHub", "SPSS", "Draw.io"],
  "Applied Arts & Hospitality": ["Adobe Photoshop", "Canva", "Adobe InDesign", "Figma", "DaVinci Resolve"],
  "Business & Secretaryship": ["Microsoft Excel", "Power BI", "QuickBooks", "Trello", "Notion"],
};

export async function recommendSoftware(faculty: string, program: string, topic: string, userId?: string): Promise<string[]> {
  const aiResponse = await chatCompletion(
    `You are a university software advisor. Given faculty, program, and project topic, 
     return ONLY a JSON array of 5-8 software tool names relevant to the project. 
     Include only real software. No explanation, just the JSON array.`,
    `Faculty: ${faculty}\nProgram: ${program}\nProject topic: ${topic}`,
    userId
  );

  if (aiResponse) {
    try {
      const parsed = JSON.parse(aiResponse) as string[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through to default
    }
  }

  return FACULTY_DEFAULTS[faculty] ?? ["Microsoft Word", "Draw.io", "Google Docs", "Trello"];
}

// ── 2. Folder structure + milestones ─────────────────────────────────────────
export interface ProjectPlan {
  folders: string[];
  milestones: Array<{ week: string; title: string; deliverable: string }>;
}

export async function generateProjectPlan(faculty: string, program: string, topic: string, userId?: string): Promise<ProjectPlan> {
  const aiResponse = await chatCompletion(
    `You are a university project planning assistant. Return ONLY valid JSON with this shape:
     { "folders": ["Folder1","Folder2",...], "milestones": [{"week":"Week 1-2","title":"...","deliverable":"..."},...] }
     Keep it concise: 5-7 folders, 4 milestones.`,
    `Faculty: ${faculty}\nProgram: ${program}\nTopic: ${topic}`,
    userId
  );

  if (aiResponse) {
    try {
      const parsed = JSON.parse(aiResponse) as ProjectPlan;
      if (parsed.folders && parsed.milestones) return parsed;
    } catch {
      // fall through
    }
  }

  // Deterministic fallback
  return {
    folders: ["Literature/", "Data/", "Code/", "Reports/", "Presentations/", "Minutes/"],
    milestones: [
      { week: "Week 1–2", title: "Project Setup", deliverable: "Proposal document" },
      { week: "Week 3–6", title: "Research & Analysis", deliverable: "Literature review" },
      { week: "Week 7–10", title: "Implementation", deliverable: "Working prototype" },
      { week: "Week 11–12", title: "Report & Presentation", deliverable: "Final report + slides" },
    ],
  };
}

// ── 3. Offline catch-up summary ───────────────────────────────────────────────
export interface AuditEntry { action: string; actorId: string; details: Record<string, unknown>; createdAt: string; }

export async function generateCatchUpSummary(events: AuditEntry[], userId?: string): Promise<string> {
  if (events.length === 0) return "No activity while you were offline.";

  const aiResponse = await chatCompletion(
    `You are a university project assistant. Summarise these recent group activity events in 2-3 short, friendly sentences. 
     Be specific about what happened. Do not use bullet points.`,
    JSON.stringify(events.slice(0, 20)),
    userId
  );

  if (aiResponse) return aiResponse;

  // Deterministic fallback
  const counts: Record<string, number> = {};
  for (const e of events) {
    const key = e.action.split(".")[0];
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const parts = Object.entries(counts).map(([k, v]) => `${v} ${k} event${v > 1 ? "s" : ""}`);
  return `While you were offline: ${parts.join(", ")}.`;
}

// ── 4. WhatsApp → SMS cleaner ─────────────────────────────────────────────────
export async function cleanSmsMessage(rawWhatsApp: string, program: string, level: string, userId?: string): Promise<string> {
  const aiResponse = await chatCompletion(
    `You are a university course alert assistant. 
     Extract from the raw WhatsApp message: course code, event type (quiz/exam/lecture/submission), 
     date/time, venue, and action required. 
     Return a single SMS of MAXIMUM 160 characters. 
     Start with [UniSync]. No explanation.`,
    `Program: ${program} Level ${level}\n\nMessage:\n${rawWhatsApp}`,
    userId
  );

  if (aiResponse && aiResponse.length <= 306) return aiResponse.slice(0, 306);

  // Client-side regex fallback (also used in radar/page.tsx)
  const courseMatch = rawWhatsApp.match(/\b([A-Z]{2,4}\s?\d{3,4}[A-Z]?)/)?.[1] ?? "Course";
  const eventTypes = ["quiz", "test", "exam", "assignment", "submission", "lecture"];
  const eventType = eventTypes.find((t) => rawWhatsApp.toLowerCase().includes(t)) ?? "Alert";
  const venueMatch = rawWhatsApp.match(/(?:venue|at|room|hall|lab)[:\s]+([^\n,.]+)/i)?.[1]?.trim() ?? "Main Hall";
  return `[UniSync] ${courseMatch} ${eventType.charAt(0).toUpperCase() + eventType.slice(1)} at ${venueMatch}. Check details.`.slice(0, 160);
}
